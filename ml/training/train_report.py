# -*- coding: utf-8 -*-
import os
os.environ["PYTHONIOENCODING"] = "utf-8"
"""
training/train_report.py
────────────────────────
Phase 2: Train a Random Forest classifier to detect abnormal blood-test
parameters from a CBC / metabolic panel.

Strategy:
  - Generate synthetic lab data using realistic reference ranges
  - Add Gaussian noise to simulate real-world variation
  - Train a Random Forest + calibrate probabilities with CalibratedClassifier
  - Evaluate on a held-out test split
  - Save the final model to saved_models/report_classifier.pkl

Run:
    cd d:\\SwasthaSetu\\ml
    venv\\Scripts\\python training\\train_report.py
"""

import sys
import os
import json
from pathlib import Path

# ── Make sure project root is on path ────────────────────────────────────────
ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(ROOT))

import numpy as np
from sklearn.ensemble import RandomForestClassifier, GradientBoostingClassifier, VotingClassifier
from sklearn.calibration import CalibratedClassifierCV
from sklearn.model_selection import train_test_split, StratifiedKFold, cross_val_score
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import Pipeline
from sklearn.metrics import (
    classification_report, roc_auc_score, confusion_matrix, accuracy_score
)
import joblib

from utils.preprocessing import REFERENCE_RANGES

# ── Config ────────────────────────────────────────────────────────────────────
RANDOM_STATE    = 42
N_SAMPLES       = 8000      # total synthetic samples
ABNORMAL_RATIO  = 0.40      # 40% abnormal cases
SAVE_PATH       = ROOT / "saved_models" / "report_classifier.pkl"
METADATA_PATH   = ROOT / "saved_models" / "report_classifier_meta.json"

np.random.seed(RANDOM_STATE)

FEATURES = list(REFERENCE_RANGES.keys())
N_FEATURES = len(FEATURES)

print(f"Training Report Classifier")
print(f"  Features   : {N_FEATURES} lab parameters")
print(f"  Samples    : {N_SAMPLES} ({int(N_SAMPLES*(1-ABNORMAL_RATIO))} normal, {int(N_SAMPLES*ABNORMAL_RATIO)} abnormal)")
print(f"  Output     : {SAVE_PATH}")
print()


# ── 1. Synthetic data generation ──────────────────────────────────────────────

def sample_normal_value(ref_min: float, ref_max: float) -> float:
    """Sample a value that is within the normal range (Gaussian centred on midpoint)."""
    mid = (ref_min + ref_max) / 2
    std = (ref_max - ref_min) / 5   # ±2σ fits within range most of the time
    value = np.random.normal(mid, std)
    # Clip to slightly outside range to allow borderline normals
    value = np.clip(value, ref_min * 0.90, ref_max * 1.10)
    return float(value)


def sample_abnormal_value(ref_min: float, ref_max: float, direction: str) -> float:
    """Sample a value clearly outside the normal range."""
    span = ref_max - ref_min
    if direction == "high":
        # 20-80% above the upper limit
        multiplier = np.random.uniform(0.20, 0.80)
        value = ref_max + span * multiplier
    else:
        # 20-80% below the lower limit
        multiplier = np.random.uniform(0.20, 0.80)
        value = ref_min - span * multiplier
        value = max(value, 0.0)   # lab values can't be negative
    return float(value)


def generate_dataset(n_samples: int, abnormal_ratio: float):
    """
    Generate synthetic lab report dataset.

    Returns:
        X: (n_samples, n_features) float array
        y: (n_samples,) int array  — 0=normal, 1=abnormal
    """
    n_abnormal = int(n_samples * abnormal_ratio)
    n_normal   = n_samples - n_abnormal

    X_rows, y_rows = [], []

    # ── Normal samples ────────────────────────────────────────────────────────
    for _ in range(n_normal):
        row = [
            sample_normal_value(ref_min, ref_max)
            for ref_min, ref_max in REFERENCE_RANGES.values()
        ]
        X_rows.append(row)
        y_rows.append(0)

    # ── Abnormal samples ──────────────────────────────────────────────────────
    for _ in range(n_abnormal):
        row = [
            sample_normal_value(ref_min, ref_max)
            for ref_min, ref_max in REFERENCE_RANGES.values()
        ]

        # Randomly make 1–4 features abnormal
        n_abnormal_features = np.random.randint(1, 5)
        abnormal_indices = np.random.choice(N_FEATURES, size=n_abnormal_features, replace=False)

        for idx in abnormal_indices:
            feature = FEATURES[idx]
            ref_min, ref_max = REFERENCE_RANGES[feature]
            direction = np.random.choice(["high", "low"])
            row[idx] = sample_abnormal_value(ref_min, ref_max, direction)

        X_rows.append(row)
        y_rows.append(1)

    X = np.array(X_rows, dtype=np.float32)
    y = np.array(y_rows, dtype=np.int32)

    # Shuffle
    perm = np.random.permutation(len(X))
    return X[perm], y[perm]


print("Generating synthetic training data...")
X, y = generate_dataset(N_SAMPLES, ABNORMAL_RATIO)
print(f"  Generated {len(X)} samples  (normal={sum(y==0)}, abnormal={sum(y==1)})")

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.20, stratify=y, random_state=RANDOM_STATE
)
print(f"  Train: {len(X_train)}  |  Test: {len(X_test)}")
print()


# ── 2. Model definition ───────────────────────────────────────────────────────

rf = RandomForestClassifier(
    n_estimators=200,
    max_depth=12,
    min_samples_leaf=4,
    class_weight="balanced",
    random_state=RANDOM_STATE,
    n_jobs=-1,
)

gb = GradientBoostingClassifier(
    n_estimators=150,
    max_depth=5,
    learning_rate=0.08,
    subsample=0.8,
    random_state=RANDOM_STATE,
)

# Ensemble: soft voting combines RF + GB probabilities
ensemble = VotingClassifier(
    estimators=[("rf", rf), ("gb", gb)],
    voting="soft",
    n_jobs=-1,
)

# Pipeline: scale → ensemble → calibrate probabilities
pipeline = Pipeline([
    ("scaler", StandardScaler()),
    ("model",  CalibratedClassifierCV(ensemble, cv=3, method="isotonic")),
])


# ── 3. Cross-validation ───────────────────────────────────────────────────────

print("Running 5-fold cross-validation...")
cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
cv_scores = cross_val_score(pipeline, X_train, y_train, cv=cv, scoring="roc_auc", n_jobs=-1)
print(f"  CV ROC-AUC: {cv_scores.mean():.4f} ± {cv_scores.std():.4f}")
print()


# ── 4. Final training ─────────────────────────────────────────────────────────

print("Training final model on full training set...")
pipeline.fit(X_train, y_train)
print("  Done.")
print()


# ── 5. Evaluation ─────────────────────────────────────────────────────────────

y_pred  = pipeline.predict(X_test)
y_proba = pipeline.predict_proba(X_test)[:, 1]

acc     = accuracy_score(y_test, y_pred)
roc_auc = roc_auc_score(y_test, y_proba)
cm      = confusion_matrix(y_test, y_pred)

print("=" * 50)
print("TEST SET RESULTS")
print("=" * 50)
print(f"  Accuracy  : {acc:.4f}")
print(f"  ROC-AUC   : {roc_auc:.4f}")
print()
print("Confusion Matrix:")
print(f"  TN={cm[0,0]}  FP={cm[0,1]}")
print(f"  FN={cm[1,0]}  TP={cm[1,1]}")
print()
print("Classification Report:")
print(classification_report(y_test, y_pred, target_names=["Normal", "Abnormal"]))
print("=" * 50)
print()


# ── 6. Save model ─────────────────────────────────────────────────────────────

SAVE_PATH.parent.mkdir(parents=True, exist_ok=True)
joblib.dump(pipeline, SAVE_PATH)
print(f"Model saved -> {SAVE_PATH}")

# Save metadata alongside the model
metadata = {
    "model_type":     "VotingClassifier(RF+GB) + CalibratedClassifierCV",
    "n_features":     N_FEATURES,
    "feature_names":  FEATURES,
    "n_training":     int(len(X_train)),
    "cv_roc_auc":     float(cv_scores.mean()),
    "test_accuracy":  float(acc),
    "test_roc_auc":   float(roc_auc),
    "classes":        ["normal", "abnormal"],
    "random_state":   RANDOM_STATE,
}
with open(METADATA_PATH, "w") as f:
    json.dump(metadata, f, indent=2)
print(f"Metadata saved -> {METADATA_PATH}")
print()
print("Phase 2 training complete! DONE")
print("Restart Flask and /health will show report: 'ready'")
