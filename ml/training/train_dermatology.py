"""
training/train_dermatology.py
──────────────────────────────
Phase 4: Train ResNet-50 for dermatology skin condition classification.
         7 classes (ISIC 2018 Task 3 standard).

FAST demo mode uses feature extraction:
  1. Frozen ResNet-50 backbone extracts 2048-d features from all images ONCE.
  2. A lightweight classifier head trains on cached features cheaply in seconds.
  3. Final model = full ResNet-50 with trained fc head, saved as a single .pth file.
  => Demo trains in ~2 minutes on CPU instead of 30+ minutes.

Classes:
  0 - Melanoma
  1 - Melanocytic Nevus
  2 - Basal Cell Carcinoma
  3 - Actinic Keratosis
  4 - Benign Keratosis
  5 - Dermatofibroma
  6 - Vascular Lesion

Run:
  venv\\Scripts\\python -u training\\train_dermatology.py --mode demo
  venv\\Scripts\\python -u training\\train_dermatology.py --mode isic
"""

import sys, os, argparse, json, time, random
from pathlib import Path

os.environ["PYTHONIOENCODING"] = "utf-8"
os.environ["PYTHONUNBUFFERED"] = "1"
sys.stdout.reconfigure(line_buffering=True)

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(ROOT))

import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim
from torch.utils.data import Dataset, DataLoader, TensorDataset, random_split
from torchvision import transforms
from torchvision.models import resnet50, ResNet50_Weights
from PIL import Image, ImageFilter, ImageDraw
import colorsys
from sklearn.metrics import classification_report, confusion_matrix

SAVE_PATH    = ROOT / "saved_models" / "derm_resnet.pth"
META_PATH    = ROOT / "saved_models" / "derm_resnet_meta.json"
CURVE_PATH   = ROOT / "saved_models" / "derm_resnet_curves.png"
CM_PATH      = ROOT / "saved_models" / "derm_resnet_confusion_matrix.png"
ISIC_ROOT    = ROOT / "training" / "data" / "isic2018"
RANDOM_STATE = 42

# HAM10000 dx code → label index mapping (matches LABELS list order)
_DX_TO_IDX = {
    "mel":   0,  # Melanoma
    "nv":    1,  # Melanocytic Nevus
    "bcc":   2,  # Basal Cell Carcinoma
    "akiec": 3,  # Actinic Keratosis
    "bkl":   4,  # Benign Keratosis
    "df":    5,  # Dermatofibroma
    "vasc":  6,  # Vascular Lesion
}

torch.manual_seed(RANDOM_STATE)
random.seed(RANDOM_STATE)
np.random.seed(RANDOM_STATE)

LABELS = [
    "Melanoma",
    "Melanocytic Nevus",
    "Basal Cell Carcinoma",
    "Actinic Keratosis",
    "Benign Keratosis",
    "Dermatofibroma",
    "Vascular Lesion",
]
N_CLASSES = len(LABELS)

# ── CLI ───────────────────────────────────────────────────────────────────────
parser = argparse.ArgumentParser()
parser.add_argument("--mode",    choices=["isic", "demo"], default="demo")
parser.add_argument("--epochs",  type=int, default=15)
parser.add_argument("--batch",   type=int, default=32)
parser.add_argument("--lr",      type=float, default=1e-3)
args = parser.parse_args()

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
print("Phase 4 - Dermatology ResNet-50 (Feature Extraction Mode)", flush=True)
print(f"  Mode    : {args.mode}", flush=True)
print(f"  Device  : {DEVICE}", flush=True)
print(f"  Epochs  : {args.epochs} (on cached features)", flush=True)
print(f"  Classes : {N_CLASSES}", flush=True)
print(flush=True)

# ── Transforms ────────────────────────────────────────────────────────────────
IMAGENET_MEAN = [0.485, 0.456, 0.406]
IMAGENET_STD  = [0.229, 0.224, 0.225]

base_tf = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize(IMAGENET_MEAN, IMAGENET_STD),
])

# ── Synthetic skin-patch generator ────────────────────────────────────────────
_CLASS_CONFIGS = {
    0: {"base_hue": 0.02, "dark": True,  "irregular": True,  "name": "Melanoma"},
    1: {"base_hue": 0.05, "dark": False, "irregular": False, "name": "Melanocytic Nevus"},
    2: {"base_hue": 0.08, "dark": False, "irregular": True,  "name": "Basal Cell Carcinoma"},
    3: {"base_hue": 0.03, "dark": False, "irregular": True,  "name": "Actinic Keratosis"},
    4: {"base_hue": 0.06, "dark": False, "irregular": False, "name": "Benign Keratosis"},
    5: {"base_hue": 0.04, "dark": True,  "irregular": False, "name": "Dermatofibroma"},
    6: {"base_hue": 0.95, "dark": True,  "irregular": False, "name": "Vascular Lesion"},
}

def make_synthetic_skin(label: int, size: int = 224) -> Image.Image:
    cfg = _CLASS_CONFIGS[label]
    skin_r = random.randint(200, 240)
    skin_g = random.randint(160, 195)
    skin_b = random.randint(130, 160)
    bg = np.full((size, size, 3), [skin_r, skin_g, skin_b], dtype=np.uint8)
    noise = np.random.randint(-10, 10, (size, size, 3))
    bg = np.clip(bg.astype(int) + noise, 0, 255).astype(np.uint8)
    img = Image.fromarray(bg, "RGB")

    draw = ImageDraw.Draw(img)
    cx, cy = size // 2 + random.randint(-15, 15), size // 2 + random.randint(-15, 15)
    r = random.randint(30, 60)

    h  = cfg["base_hue"] + random.uniform(-0.01, 0.01)
    s  = random.uniform(0.35, 0.65)
    v  = random.uniform(0.25, 0.55) if cfg["dark"] else random.uniform(0.55, 0.85)
    rgb_float = colorsys.hsv_to_rgb(h, s, v)
    lesion_color = tuple(int(c * 255) for c in rgb_float)

    if cfg["irregular"]:
        n_pts = random.randint(8, 14)
        pts = []
        for i in range(n_pts):
            angle = 2 * 3.14159 * i / n_pts
            rr = r * random.uniform(0.6, 1.3)
            pts.append((cx + rr * np.cos(angle), cy + rr * np.sin(angle)))
        draw.polygon(pts, fill=lesion_color)
    else:
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=lesion_color)

    if label == 6:
        for _ in range(random.randint(3, 8)):
            x0 = random.randint(cx - r, cx + r)
            y0 = random.randint(cy - r, cy + r)
            draw.line([(x0, y0), (x0 + random.randint(-15, 15), y0 + random.randint(-15, 15))],
                      fill=(200, 50, 50), width=1)

    img = img.filter(ImageFilter.GaussianBlur(radius=1))
    return img

class SyntheticSkinDataset(Dataset):
    def __init__(self, n_per_class: int = 60, transform=None):
        self.samples = [(label, i) for label in range(N_CLASSES) for i in range(n_per_class)]
        random.shuffle(self.samples)
        self.transform = transform

    def __len__(self):
        return len(self.samples)

    def __getitem__(self, idx):
        label, seed = self.samples[idx]
        random.seed(seed * 17 + label * 113)
        img = make_synthetic_skin(label)
        if self.transform:
            img = self.transform(img)
        return img, label

class ISICDataset(Dataset):
    """
    HAM10000 dataset loader.
    Reads HAM10000_metadata.csv (dx column) and searches for images
    across HAM10000_images_part_1/ and HAM10000_images_part_2/.
    """
    def __init__(self, root: Path, transform=None):
        import pandas as pd
        csv_path  = root / "HAM10000_metadata.csv"
        part1_dir = root / "HAM10000_images_part_1"
        part2_dir = root / "HAM10000_images_part_2"
        if not csv_path.exists():
            raise FileNotFoundError(f"CSV not found: {csv_path}")

        df = pd.read_csv(csv_path)
        self.samples = []
        skipped = 0
        for _, row in df.iterrows():
            img_id = row["image_id"]
            label  = _DX_TO_IDX.get(row["dx"])
            if label is None:
                skipped += 1
                continue
            # Search both part folders
            img_path = part1_dir / f"{img_id}.jpg"
            if not img_path.exists():
                img_path = part2_dir / f"{img_id}.jpg"
            if img_path.exists():
                self.samples.append((img_path, label))
            else:
                skipped += 1

        # Per-class counts
        from collections import Counter
        counts = Counter(lbl for _, lbl in self.samples)
        print(f"  HAM10000 loaded: {len(self.samples)} images  (skipped {skipped})")
        for idx, name in enumerate(LABELS):
            print(f"    {name}: {counts.get(idx, 0)}")
        self.transform = transform

    def __len__(self): return len(self.samples)
    def __getitem__(self, idx):
        img_path, label = self.samples[idx]
        img = Image.open(img_path).convert("RGB")
        if self.transform: img = self.transform(img)
        return img, label

# ── Load data ─────────────────────────────────────────────────────────────────
print("Loading dataset...", flush=True)

if args.mode == "demo":
    full_ds = SyntheticSkinDataset(n_per_class=60, transform=base_tf)
    n_val   = int(0.15 * len(full_ds))
    n_test  = int(0.15 * len(full_ds))
    n_train = len(full_ds) - n_val - n_test
    train_ds, val_ds, test_ds = random_split(
        full_ds, [n_train, n_val, n_test],
        generator=torch.Generator().manual_seed(RANDOM_STATE)
    )
    print(f"  Demo: train={len(train_ds)}  val={len(val_ds)}  test={len(test_ds)}", flush=True)
else:
    full_isic = ISICDataset(ISIC_ROOT, transform=base_tf)
    n_val   = int(0.15 * len(full_isic))
    n_test  = int(0.15 * len(full_isic))
    n_train = len(full_isic) - n_val - n_test
    train_ds, val_ds, test_ds = random_split(
        full_isic, [n_train, n_val, n_test],
        generator=torch.Generator().manual_seed(RANDOM_STATE)
    )
    print(f"  ISIC: train={len(train_ds)}  val={len(val_ds)}  test={len(test_ds)}", flush=True)

train_ldr = DataLoader(train_ds, batch_size=args.batch, shuffle=False)
val_ldr   = DataLoader(val_ds,   batch_size=args.batch, shuffle=False)
test_ldr  = DataLoader(test_ds,  batch_size=args.batch, shuffle=False)

# ── Feature extraction with ResNet-50 backbone ────────────────────────────────
print("\nBuilding ResNet-50 backbone (ImageNet pre-trained)...", flush=True)
full_model = resnet50(weights=ResNet50_Weights.DEFAULT)
backbone_feat = nn.Sequential(*list(full_model.children())[:-1]).to(DEVICE)
backbone_feat.eval()

def extract_features(loader, desc: str):
    feats, labels_all = [], []
    total = len(loader)
    with torch.no_grad():
        for i, (imgs, labs) in enumerate(loader):
            imgs = imgs.to(DEVICE)
            f = backbone_feat(imgs).squeeze(-1).squeeze(-1) # (B, 2048)
            feats.append(f.cpu())
            labels_all.append(labs)
            if (i + 1) % 4 == 0 or (i + 1) == total:
                print(f"  {desc} [{i+1}/{total}]", flush=True)
    return torch.cat(feats), torch.cat(labels_all)

print("\nExtracting features (backbone runs ONCE per split)...", flush=True)
X_train, y_train = extract_features(train_ldr, "train")
X_val,   y_val   = extract_features(val_ldr,   "val  ")
X_test,  y_test  = extract_features(test_ldr,  "test ")
print(f"\n  Feature shape: {X_train.shape}  (cached in memory)", flush=True)

# ── Train classifier head ─────────────────────────────────────────────────────
IN_DIM = X_train.shape[1]  # 2048
head = nn.Sequential(
    nn.Dropout(0.4),
    nn.Linear(IN_DIM, N_CLASSES),
).to(DEVICE)

# Compute inverse-frequency class weights to fix severe imbalance
# (Nevus=6705 vs Dermatofibroma=115 → 58x difference!)
_counts = torch.bincount(y_train, minlength=N_CLASSES).float()
_class_weights = (1.0 / (_counts + 1e-6))
_class_weights = (_class_weights / _class_weights.sum() * N_CLASSES).to(DEVICE)
print("\n  Class weights (higher = minority, penalised more if missed):", flush=True)
for i, (name, w) in enumerate(zip(LABELS, _class_weights.tolist())):
    print(f"    {name:<25} count={int(_counts[i])}  weight={w:.3f}", flush=True)

criterion = nn.CrossEntropyLoss(weight=_class_weights)
optimizer = optim.Adam(head.parameters(), lr=args.lr, weight_decay=1e-4)
scheduler = optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=args.epochs)

feat_train = TensorDataset(X_train, y_train)
feat_val   = TensorDataset(X_val,   y_val)
feat_train_ldr = DataLoader(feat_train, batch_size=args.batch, shuffle=True)
feat_val_ldr   = DataLoader(feat_val,   batch_size=args.batch, shuffle=False)

best_val_acc = 0.0
history = []

print(f"\nTraining classifier head for {args.epochs} epochs...", flush=True)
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
    v_loss, v_correct, v_total = 0.0, 0, 0
    with torch.no_grad():
        for xb, yb in feat_val_ldr:
            xb, yb = xb.to(DEVICE), yb.to(DEVICE)
            out = head(xb)
            loss = criterion(out, yb)
            v_loss += loss.item() * xb.size(0)
            v_correct += (out.argmax(1) == yb).sum().item()
            v_total   += xb.size(0)

    tr_loss = tr_loss / tr_total
    v_loss = v_loss / v_total
    t_acc = tr_correct / tr_total
    v_acc = v_correct  / v_total
    elapsed = time.time() - t0

    print(f"Epoch {epoch:02d}/{args.epochs}  "
          f"train_loss={tr_loss:.4f}  val_loss={v_loss:.4f}  "
          f"train_acc={t_acc:.4f}  val_acc={v_acc:.4f}  ({elapsed:.2f}s)", flush=True)
    history.append({
        "epoch": epoch,
        "train_loss": tr_loss,
        "val_loss": v_loss,
        "train_acc": t_acc,
        "val_acc": v_acc,
    })

    if v_acc > best_val_acc:
        best_val_acc = v_acc
        # Assemble full model matching models/architectures.py
        full_model.fc = nn.Sequential(
            nn.Dropout(p=0.4),
            nn.Linear(IN_DIM, N_CLASSES),
        )
        full_model.fc[1].weight.data = head[1].weight.data.clone()
        full_model.fc[1].bias.data   = head[1].bias.data.clone()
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
print(classification_report(all_labels, all_preds, target_names=LABELS, zero_division=0), flush=True)


def save_training_curves(history_rows, out_path: Path):
    epochs = [row["epoch"] for row in history_rows]
    train_loss = [row["train_loss"] for row in history_rows]
    val_loss = [row["val_loss"] for row in history_rows]
    train_acc = [row["train_acc"] for row in history_rows]
    val_acc = [row["val_acc"] for row in history_rows]

    fig, axes = plt.subplots(1, 2, figsize=(12, 4.5), dpi=160)

    axes[0].plot(epochs, train_loss, marker="o", label="Train loss")
    axes[0].plot(epochs, val_loss, marker="o", label="Val loss")
    axes[0].set_title("Training and Validation Loss")
    axes[0].set_xlabel("Epoch")
    axes[0].set_ylabel("Loss")
    axes[0].grid(True, alpha=0.3)
    axes[0].legend()

    axes[1].plot(epochs, train_acc, marker="o", label="Train acc")
    axes[1].plot(epochs, val_acc, marker="o", label="Val acc")
    axes[1].set_title("Training and Validation Accuracy")
    axes[1].set_xlabel("Epoch")
    axes[1].set_ylabel("Accuracy")
    axes[1].set_ylim(0.0, 1.0)
    axes[1].grid(True, alpha=0.3)
    axes[1].legend()

    fig.suptitle("Dermatology Training Curves", fontsize=13)
    fig.tight_layout()
    fig.savefig(out_path, bbox_inches="tight")
    plt.close(fig)


def save_confusion_matrix_plot(matrix, labels, out_path: Path):
    fig, ax = plt.subplots(figsize=(7.5, 6.5), dpi=160)
    im = ax.imshow(matrix, cmap="Blues")
    ax.set_title("Dermatology Confusion Matrix")
    ax.set_xlabel("Predicted label")
    ax.set_ylabel("True label")
    ax.set_xticks(range(len(labels)))
    ax.set_yticks(range(len(labels)))
    ax.set_xticklabels(labels, rotation=45, ha="right")
    ax.set_yticklabels(labels)

    thresh = matrix.max() / 2 if matrix.size else 0
    for i in range(matrix.shape[0]):
        for j in range(matrix.shape[1]):
            ax.text(
                j,
                i,
                f"{matrix[i, j]}",
                ha="center",
                va="center",
                color="white" if matrix[i, j] > thresh else "black",
                fontsize=9,
            )

    fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
    fig.tight_layout()
    fig.savefig(out_path, bbox_inches="tight")
    plt.close(fig)

# ── Save metadata ─────────────────────────────────────────────────────────────
save_training_curves(history, CURVE_PATH)
save_confusion_matrix_plot(cm, LABELS, CM_PATH)

meta = {
    "model": "ResNet-50 (feature extraction)", "mode": args.mode,
    "labels": LABELS, "epochs": args.epochs,
    "best_val_acc": round(best_val_acc, 4),
    "test_accuracy": round(test_acc, 4), "history": history,
    "artifacts": {
        "training_curves": str(CURVE_PATH),
        "confusion_matrix": str(CM_PATH),
    },
}
META_PATH.parent.mkdir(parents=True, exist_ok=True)
with open(META_PATH, "w") as f:
    json.dump(meta, f, indent=2)

print(f"Model -> {SAVE_PATH}", flush=True)
print(f"Meta  -> {META_PATH}", flush=True)
print(f"Curves -> {CURVE_PATH}", flush=True)
print(f"Confusion matrix -> {CM_PATH}", flush=True)
print("\nPhase 4 DONE! Dermatology model trained and saved.", flush=True)
