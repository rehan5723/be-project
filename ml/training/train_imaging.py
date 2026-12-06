"""
training/train_imaging.py
─────────────────────────
Phase 3: Train EfficientNet-B0 for chest X-ray classification.
         Labels: Normal (0) vs Pneumonia (1)

FAST demo mode uses feature extraction:
  1. Frozen EfficientNet backbone extracts 1280-d features from all images ONCE.
  2. A small MLP head trains on cached features for many epochs cheaply.
  3. Final model = backbone + trained head, saved as a single .pth file.
  => Demo trains in ~2-4 minutes on CPU instead of 20+ minutes.

Modes
-----
  --mode demo    Synthetic lung-like images (no dataset needed). Default.
  --mode kaggle  Real Kaggle Chest X-Ray dataset (requires download).
                   kaggle datasets download -d paultimothymooney/chest-xray-pneumonia
                   Unzip to training/data/chest_xray/

Run (from ml/ folder)
-----
  venv\\Scripts\\python -u training\\train_imaging.py --mode demo
  venv\\Scripts\\python -u training\\train_imaging.py --mode kaggle
"""

import sys, os, argparse, json, time, random
from pathlib import Path

# Force unbuffered output so logs appear in real time
os.environ["PYTHONIOENCODING"] = "utf-8"
os.environ["PYTHONUNBUFFERED"] = "1"
sys.stdout.reconfigure(line_buffering=True)

ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(ROOT))

import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim
from torch.utils.data import Dataset, DataLoader, TensorDataset, random_split
from torchvision import transforms
from torchvision.models import efficientnet_b0, EfficientNet_B0_Weights
from PIL import Image, ImageFilter, ImageDraw
from sklearn.metrics import classification_report, confusion_matrix

SAVE_PATH    = ROOT / "saved_models" / "xray_efficientnet.pth"
META_PATH    = ROOT / "saved_models" / "xray_efficientnet_meta.json"
KAGGLE_ROOT  = ROOT / "training" / "data" / "chest_xray" / "chest_xray"
RANDOM_STATE = 42

torch.manual_seed(RANDOM_STATE)
random.seed(RANDOM_STATE)
np.random.seed(RANDOM_STATE)

LABELS = ["Normal", "Pneumonia"]

# ── CLI ───────────────────────────────────────────────────────────────────────
parser = argparse.ArgumentParser()
parser.add_argument("--mode",    choices=["kaggle", "demo"], default="demo")
parser.add_argument("--epochs",  type=int, default=20)
parser.add_argument("--batch",   type=int, default=64)
parser.add_argument("--lr",      type=float, default=1e-3)
args = parser.parse_args()

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
print(f"Phase 3 - X-ray EfficientNet-B0 (Feature Extraction Mode)", flush=True)
print(f"  Mode   : {args.mode}", flush=True)
print(f"  Device : {DEVICE}", flush=True)
print(f"  Epochs : {args.epochs}  (on cached features — very fast!)", flush=True)
print(flush=True)

# ── Transforms ────────────────────────────────────────────────────────────────
IMAGENET_MEAN = [0.485, 0.456, 0.406]
IMAGENET_STD  = [0.229, 0.224, 0.225]

base_tf = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize(IMAGENET_MEAN, IMAGENET_STD),
])

# ── Synthetic demo dataset ────────────────────────────────────────────────────

def make_synthetic_xray(label: int, seed: int, size: int = 224) -> Image.Image:
    rng = random.Random(seed)
    np_rng = np.random.RandomState(seed)

    base = np_rng.randint(60, 90, (size, size), dtype=np.uint8)
    for y in range(0, size, rng.randint(18, 28)):
        t = rng.randint(2, 5)
        base[y:y+t, :] = np.clip(base[y:y+t, :].astype(int) + rng.randint(10, 25), 0, 255)

    for cx in [size // 3, 2 * size // 3]:
        cy = size // 2
        for y in range(size):
            for x in range(size):
                d = ((x - cx) / (size * 0.22)) ** 2 + ((y - cy) / (size * 0.35)) ** 2
                if d < 1:
                    base[y, x] = min(int(base[y, x]) + int(50 * (1 - d)), 200)

    img = Image.fromarray(base, mode="L").convert("RGB")

    if label == 1:
        draw = ImageDraw.Draw(img)
        for _ in range(rng.randint(2, 5)):
            bx = rng.randint(size // 6, 5 * size // 6)
            by = rng.randint(size // 4, 3 * size // 4)
            br = rng.randint(12, 35)
            op = rng.randint(200, 255)
            draw.ellipse([bx - br, by - br, bx + br, by + br], fill=(op, op, op))
        img = img.filter(ImageFilter.GaussianBlur(radius=2))
    return img


class SyntheticXRayDataset(Dataset):
    def __init__(self, n_normal=300, n_pneumonia=300, transform=None):
        self.samples = [(0, i) for i in range(n_normal)] + [(1, i) for i in range(n_pneumonia)]
        random.shuffle(self.samples)
        self.transform = transform

    def __len__(self): return len(self.samples)

    def __getitem__(self, idx):
        label, seed = self.samples[idx]
        img = make_synthetic_xray(label, seed)
        if self.transform: img = self.transform(img)
        return img, label


class KaggleXRayDataset(Dataset):
    def __init__(self, root: Path, split: str, transform=None):
        self.transform = transform
        self.samples = []
        split_dir = root / split
        if not split_dir.exists():
            raise FileNotFoundError(f"Not found: {split_dir}\nDownload Kaggle dataset first.")
        for label_name, label_idx in [("NORMAL", 0), ("PNEUMONIA", 1)]:
            cls_dir = split_dir / label_name
            if cls_dir.exists():
                for p in list(cls_dir.glob("*.jpeg")) + list(cls_dir.glob("*.jpg")) + list(cls_dir.glob("*.png")):
                    self.samples.append((p, label_idx))
        random.shuffle(self.samples)
        n0 = sum(1 for _, l in self.samples if l == 0)
        n1 = sum(1 for _, l in self.samples if l == 1)
        print(f"  [{split}] Normal={n0}  Pneumonia={n1}", flush=True)

    def __len__(self): return len(self.samples)

    def __getitem__(self, idx):
        p, label = self.samples[idx]
        img = Image.open(p).convert("RGB")
        if self.transform: img = self.transform(img)
        return img, label


# ── Load full dataset ─────────────────────────────────────────────────────────
print("Loading dataset...", flush=True)

if args.mode == "demo":
    full_ds = SyntheticXRayDataset(n_normal=300, n_pneumonia=300, transform=base_tf)
    n_val  = int(0.15 * len(full_ds))
    n_test = int(0.10 * len(full_ds))
    n_train = len(full_ds) - n_val - n_test
    train_ds, val_ds, test_ds = random_split(
        full_ds, [n_train, n_val, n_test],
        generator=torch.Generator().manual_seed(RANDOM_STATE)
    )
    print(f"  Demo: train={len(train_ds)}  val={len(val_ds)}  test={len(test_ds)}", flush=True)
else:
    train_ds = KaggleXRayDataset(KAGGLE_ROOT, "train", base_tf)
    val_ds   = KaggleXRayDataset(KAGGLE_ROOT, "val",   base_tf)
    test_ds  = KaggleXRayDataset(KAGGLE_ROOT, "test",  base_tf)

train_ldr = DataLoader(train_ds, batch_size=32, shuffle=False, num_workers=0)
val_ldr   = DataLoader(val_ds,   batch_size=32, shuffle=False, num_workers=0)
test_ldr  = DataLoader(test_ds,  batch_size=32, shuffle=False, num_workers=0)

# ── Build backbone (frozen) ───────────────────────────────────────────────────
print("\nBuilding EfficientNet-B0 backbone (ImageNet pre-trained)...", flush=True)
full_model = efficientnet_b0(weights=EfficientNet_B0_Weights.DEFAULT)
backbone = full_model.features   # 1280-dim feature extractor
backbone.eval()
backbone = backbone.to(DEVICE)
for p in backbone.parameters():
    p.requires_grad = False

# ── Extract features ONCE (the key speedup) ───────────────────────────────────
def extract_features(loader, desc=""):
    feats, labels_all = [], []
    total = len(loader)
    for i, (imgs, labs) in enumerate(loader):
        imgs = imgs.to(DEVICE)
        with torch.no_grad():
            f = backbone(imgs)                   # (B, 1280, 7, 7)
            f = f.mean(dim=[2, 3])              # global avg pool → (B, 1280)
        feats.append(f.cpu())
        labels_all.append(labs)
        if (i + 1) % 5 == 0 or (i + 1) == total:
            print(f"  {desc} [{i+1}/{total}]", flush=True)
    return torch.cat(feats), torch.cat(labels_all)

print("\nExtracting features (backbone runs ONCE per split)...", flush=True)
X_train, y_train = extract_features(train_ldr, "train")
X_val,   y_val   = extract_features(val_ldr,   "val  ")
X_test,  y_test  = extract_features(test_ldr,  "test ")
print(f"\n  Feature shape: {X_train.shape}  (cached in memory)", flush=True)

# ── Build & train classifier head on cached features ──────────────────────────
IN_DIM = X_train.shape[1]  # 1280
head = nn.Sequential(
    nn.Dropout(0.3),
    nn.Linear(IN_DIM, 2),
).to(DEVICE)

# Compute class weights to handle Normal(1341) vs Pneumonia(3875) imbalance
_counts = torch.bincount(y_train)
_class_weights = (1.0 / _counts.float())
_class_weights = (_class_weights / _class_weights.sum() * len(_counts)).to(DEVICE)
print(f"  Class weights: Normal={_class_weights[0]:.3f}  Pneumonia={_class_weights[1]:.3f}", flush=True)

criterion = nn.CrossEntropyLoss(weight=_class_weights)
optimizer = optim.Adam(head.parameters(), lr=args.lr, weight_decay=1e-4)
scheduler = optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=args.epochs)

feat_train = TensorDataset(X_train, y_train)
feat_val   = TensorDataset(X_val,   y_val)
feat_train_ldr = DataLoader(feat_train, batch_size=args.batch, shuffle=True)
feat_val_ldr   = DataLoader(feat_val,   batch_size=args.batch, shuffle=False)

best_val_acc = 0.0
history = []

print(f"\nTraining classifier head for {args.epochs} epochs (fast!)...", flush=True)
print("-" * 60, flush=True)

for epoch in range(1, args.epochs + 1):
    t0 = time.time()
    head.train()
    tr_loss, tr_correct, tr_total = 0.0, 0, 0
    for xb, yb in feat_train_ldr:
        xb, yb = xb.to(DEVICE), yb.to(DEVICE)
        optimizer.zero_grad()
        out  = head(xb)
        loss = criterion(out, yb)
        loss.backward()
        optimizer.step()
        tr_loss    += loss.item() * xb.size(0)
        tr_correct += (out.argmax(1) == yb).sum().item()
        tr_total   += xb.size(0)

    scheduler.step()

    head.eval()
    v_correct, v_total = 0, 0
    with torch.no_grad():
        for xb, yb in feat_val_ldr:
            xb, yb = xb.to(DEVICE), yb.to(DEVICE)
            v_correct += (head(xb).argmax(1) == yb).sum().item()
            v_total   += xb.size(0)

    t_acc = tr_correct / tr_total
    v_acc = v_correct  / v_total
    elapsed = time.time() - t0

    print(f"Epoch {epoch:02d}/{args.epochs}  "
          f"train_acc={t_acc:.4f}  val_acc={v_acc:.4f}  ({elapsed:.2f}s)", flush=True)
    history.append({"epoch": epoch, "train_acc": t_acc, "val_acc": v_acc})

    if v_acc > best_val_acc:
        best_val_acc = v_acc
        # Assemble full model and save
        in_features = full_model.classifier[1].in_features
        full_model.classifier = nn.Sequential(
            nn.Dropout(p=0.3, inplace=True),
            nn.Linear(in_features, 2),
        )
        # Copy trained head weights into full model's classifier
        full_model.classifier[1].weight.data = head[1].weight.data.clone()
        full_model.classifier[1].bias.data   = head[1].bias.data.clone()
        torch.save(full_model.state_dict(), SAVE_PATH)
        print(f"  ** Best model saved (val_acc={v_acc:.4f}) **", flush=True)

print("-" * 60, flush=True)

# ── Test evaluation ───────────────────────────────────────────────────────────
print("\nTest evaluation...", flush=True)
head.eval()
all_preds, all_labels = [], []
with torch.no_grad():
    for xb, yb in DataLoader(TensorDataset(X_test, y_test), batch_size=64):
        xb = xb.to(DEVICE)
        preds = head(xb).argmax(1).cpu().tolist()
        all_preds.extend(preds)
        all_labels.extend(yb.tolist())

test_acc = sum(p == l for p, l in zip(all_preds, all_labels)) / len(all_labels)
cm = confusion_matrix(all_labels, all_preds)

print("\n=== TEST RESULTS ===", flush=True)
print(f"  Accuracy : {test_acc:.4f}  |  Best val_acc : {best_val_acc:.4f}", flush=True)
print(f"  TN={cm[0,0]}  FP={cm[0,1]}  FN={cm[1,0]}  TP={cm[1,1]}", flush=True)
print(flush=True)
print(classification_report(all_labels, all_preds, target_names=LABELS), flush=True)

# ── Save metadata ─────────────────────────────────────────────────────────────
meta = {
    "model": "EfficientNet-B0 (feature extraction)", "mode": args.mode,
    "labels": LABELS, "epochs": args.epochs,
    "best_val_acc": round(best_val_acc, 4),
    "test_accuracy": round(test_acc, 4), "history": history,
}
META_PATH.parent.mkdir(parents=True, exist_ok=True)
with open(META_PATH, "w") as f:
    json.dump(meta, f, indent=2)

print(f"Model -> {SAVE_PATH}", flush=True)
print(f"Meta  -> {META_PATH}", flush=True)
print("\nPhase 3 DONE! Restart Flask to load the imaging model.", flush=True)
