"""Run once with ml/venv/Scripts/python.exe -B ml/training/train_mri.py [--output NEW_DIR]."""
import argparse
import csv
import hashlib
import json
import os
from pathlib import Path

for key in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS"):
    os.environ[key] = "4"

import torch
from torch import nn
from torch.utils.data import DataLoader, TensorDataset
import torchvision
from torchvision.models import efficientnet_b0
from torchvision.transforms.functional import pil_to_tensor
from PIL import Image

ROOT = Path("D:/SwasthaSetu-data/mri/brisc2025/v6/prepared")
OUT = Path(__file__).resolve().parents[1] / "saved_models/candidates/mri_brisc_v6"
BATCH, SEED, LIMIT, PATIENCE = 8, 42, 25, 5
CFG = json.loads((ROOT/"preprocessing.json").read_text())
CLASSES = CFG["classes"]
HASHES = json.loads((ROOT/"summary.json").read_text())["manifests"]


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def save(path, data):
    path.write_text(json.dumps(data, indent=2, allow_nan=False)+"\n", encoding="utf8")


class Images:
    def __init__(self, split):
        path = ROOT/(split+".csv")
        assert digest(path) == HASHES[split]
        with path.open(encoding="utf8", newline="") as f:
            self.rows = list(csv.DictReader(f))
        assert all(r["split"] == split for r in self.rows)
        self.mean = torch.tensor(CFG["loader"]["mean"])[:, None, None]
        self.std = torch.tensor(CFG["loader"]["std"])[:, None, None]

    def __len__(self):
        return len(self.rows)

    def __getitem__(self, index):
        row = self.rows[index]
        with Image.open(ROOT/row["path"]) as im:
            assert im.mode == "L" and im.size == (224, 224) and im.format == "PNG"
            assert hashlib.sha256(im.tobytes()).hexdigest() == row["input_sha256"]
            x = pil_to_tensor(im).float().div_(255).repeat(3, 1, 1)
        return (x-self.mean)/self.std, CLASSES.index(row["label"])


@torch.no_grad()
def cache(model, split):
    model.eval()
    data = Images(split)
    features, labels = [], []
    for i, (x, y) in enumerate(DataLoader(data, batch_size=BATCH, num_workers=0)):
        features.append(model.avgpool(model.features(x)).flatten(1))
        labels.append(y)
        if i % 40 == 0:
            print(split, i*BATCH+len(y), "/", len(data), flush=True)
    return torch.cat(features), torch.cat(labels), data.rows


@torch.no_grad()
def predict(head, features):
    head.eval()
    return torch.cat([head(x).argmax(1) for x in features.split(BATCH)])


def metrics(y, pred):
    cm = torch.bincount(4*y+pred, minlength=16).view(4, 4)
    tp = cm.diag().double()
    actual, predicted = cm.sum(1), cm.sum(0)
    recall = tp/actual
    specificity = (len(y)-actual-predicted+tp)/(len(y)-actual)
    each = dict(precision=tp/predicted.clamp_min(1), recall=recall,
                specificity=specificity, f1=2*tp/(actual+predicted), support=actual)
    return dict(accuracy=tp.sum().item()/len(y), balanced_accuracy=recall.mean().item(),
                macro_f1=each["f1"].mean().item(), confusion_matrix=cm.tolist(),
                per_class={c: {k: v[i].item() for k,v in each.items()} for i,c in enumerate(CLASSES)},
                tumour_to_no_tumour=int(cm[:3, 3].sum()), tumour_total=int(actual[:3].sum()))


def subgroups(rows, y, pred):
    result = {}
    for i, r in enumerate(rows):
        for key in ("512_square" if r["width"] == r["height"] == "512" else "other_size",
                    "square" if r["width"] == r["height"] else "padded",
                    "bright_edge" if int(r["bright_edge_pixels"]) >= 10 else "other_edge"):
            result.setdefault(key, []).append(i)
    return {k: dict(n=len(idx), accuracy=float((y[idx]==pred[idx]).double().mean()),
                    support=torch.bincount(y[idx], minlength=4).tolist(),
                    correct=torch.bincount(y[idx][y[idx]==pred[idx]], minlength=4).tolist())
            for k,idx in result.items()}


def run(out):
    torch.set_num_threads(4)
    torch.set_num_interop_threads(1)
    torch.manual_seed(SEED)
    assert CLASSES == ["glioma", "meningioma", "pituitary", "noTumour"]
    assert CFG["version"] == 6 and CFG["size"] == [224, 224]
    weights = Path(torch.hub.get_dir())/"checkpoints/efficientnet_b0_rwightman-7f5810bc.pth"
    sha = digest(weights)
    assert sha.startswith("7f5810bc")
    model = efficientnet_b0(weights=None)
    model.load_state_dict(torch.load(weights, map_location="cpu", weights_only=True))
    model.requires_grad_(False)
    model.classifier = nn.Sequential(nn.Dropout(0.2), nn.Linear(1280, 4))
    head = model.classifier
    out.mkdir(parents=True, exist_ok=False)
    x, y, _ = cache(model, "train")
    vx, vy, _ = cache(model, "validation")
    w = len(y)/(4*torch.bincount(y).float())
    loss = nn.CrossEntropyLoss(weight=w)
    opt = torch.optim.AdamW(head.parameters(), lr=0.001, weight_decay=0.01)
    loader = DataLoader(TensorDataset(x, y), batch_size=BATCH, shuffle=True, num_workers=0)
    best, history = -1, []
    checkpoint = out/"mri_efficientnet.pth"
    for epoch in range(1, LIMIT+1):
        head.train()
        for xb, yb in loader:
            opt.zero_grad(set_to_none=True)
            loss(head(xb), yb).backward()
            opt.step()
        val = metrics(vy, predict(head, vx))
        score = val["macro_f1"]
        history.append(score)
        print(epoch, "validation macro F1", score, flush=True)
        if score > best:
            best, best_epoch, validation = score, epoch, val
            torch.save(model.state_dict(), checkpoint)
        if epoch-best_epoch >= PATIENCE:
            break
    meta = dict(architecture="torchvision.models.efficientnet_b0", classifier="Dropout(0.2), Linear(1280,4)",
                classes=CLASSES, preprocessing=CFG, dataset=CFG["dataset"], dataset_version=CFG["version"],
                manifest_sha256=HASHES, checkpoint_sha256=digest(checkpoint), weights=weights.name,
                pretrained_sha256=sha, torch=torch.__version__, torchvision=torchvision.__version__,
                training=dict(frozen_backbone=True, feature_cache="RAM", batch_size=BATCH, workers=0,
                              cpu_threads=4, seed=SEED, optimizer="AdamW", lr=0.001, weight_decay=0.01,
                              loss="CrossEntropyLoss", class_weights=w.tolist(), max_epochs=LIMIT,
                              patience=PATIENCE, epochs=epoch, selection="validation macro F1",
                              best_epoch=best_epoch, validation_macro_f1=best),
                limitations="Image-level research only. No patient IDs or clinical validation.")
    save(out/"mri_efficientnet_meta.json", meta)
    print("Selected epoch", best_epoch, "starting final evaluation", flush=True)
    model.load_state_dict(torch.load(checkpoint, map_location="cpu", weights_only=True))
    tx, ty, rows = cache(model, "test")
    pred = predict(head, tx)
    result = metrics(ty, pred)
    result["subgroups"] = subgroups(rows, ty, pred)
    save(out/"evaluation.json", dict(classes=CLASSES, validation_macro_f1_history=history,
                                     validation=validation, test=result))
    with (out/"confusion_matrix.csv").open("w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["actual/predicted", *CLASSES])
        for name, row in zip(CLASSES, result["confusion_matrix"]):
            writer.writerow([name, *row])
    print(json.dumps(result))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUT)
    run(parser.parse_args().output)

