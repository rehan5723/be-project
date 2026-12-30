# -*- coding: utf-8 -*-
"""
training/train_report_real.py
─────────────────────────────
Isolated training & evaluation pipeline for the Blood Report Classifier using
real, anonymized clinical laboratory data from CDC NHANES (2017-2018 cycle).

Provenance & License:
  - Source: CDC / NCHS National Health and Nutrition Examination Survey (2017-2018)
  - Files : CBC_J.XPT, BIOPRO_J.XPT, GHB_J.XPT (lab inputs)
            DIQ_J.XPT, MCQ_J.XPT, KIQ_U_J.XPT, BPQ_J.XPT (clinician-diagnosed labels)
  - License: Public Domain (U.S. Government / CDC NCHS)

Outputs (isolated in saved_models/candidates/ — does NOT overwrite production):
  - saved_models/candidates/report_classifier_real.pkl
  - saved_models/candidates/report_classifier_real_meta.json
"""

import json
import os
import sys
from pathlib import Path

os.environ["PYTHONIOENCODING"] = "utf-8"

ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(ROOT))

import joblib
import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier, VotingClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import (
    accuracy_score,
    brier_score_loss,
    classification_report,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

RANDOM_STATE = 42
NHANES_DIR = ROOT / "training" / "data" / "nhanes"
BASELINE_PATH = ROOT / "saved_models" / "report_classifier.pkl"
CANDIDATE_DIR = ROOT / "saved_models" / "candidates"
CANDIDATE_MODEL_PATH = CANDIDATE_DIR / "report_classifier_real.pkl"
CANDIDATE_META_PATH = CANDIDATE_DIR / "report_classifier_real_meta.json"

# Must match MODEL_FEATURES in training/report_experiment.py (25 features)
MODEL_FEATURES = [
    "hemoglobin", "rbc", "wbc", "platelets", "glucose", "creatinine", "urea",
    "sodium", "potassium", "cholesterol", "triglycerides", "hba1c", "mcv",
    "mchc", "mch", "neutrophils", "lymphocytes", "monocytes", "eosinophils",
    "basophils", "alt", "ast", "bilirubin", "uric_acid", "tsh",
]

# Verified mapping from CDC NHANES 2017-2018 variables -> MODEL_FEATURES
NHANES_FEATURE_MAP = {
    "hemoglobin": "LBXHGB",      # g/dL
    "rbc": "LBXRBCSI",           # million cells/uL
    "wbc": "LBXWBCSI",           # 1000 cells/uL
    "platelets": "LBXPLTSI",     # 1000 cells/uL
    "glucose": "LBXSGL",         # mg/dL (serum glucose)
    "creatinine": "LBXSCR",      # mg/dL
    "urea": "LBXSBU",            # mg/dL (BUN)
    "sodium": "LBXSNASI",        # mmol/L
    "potassium": "LBXSKSI",      # mmol/L
    "cholesterol": "LBXSCH",     # mg/dL
    "triglycerides": "LBXSTR",   # mg/dL
    "hba1c": "LBXGH",            # %
    "mcv": "LBXMCVSI",           # fL
    "mchc": "LBXMC",             # g/dL
    "mch": "LBXMCHSI",           # pg
    "neutrophils": "LBXNEPCT",   # %
    "lymphocytes": "LBXLYPCT",   # %
    "monocytes": "LBXMOPCT",     # %
    "eosinophils": "LBXEOPCT",   # %
    "basophils": "LBXBAPCT",     # %
    "alt": "LBXSATSI",           # U/L
    "ast": "LBXSASSI",           # U/L
    "bilirubin": "LBXSTB",       # mg/dL
    "uric_acid": "LBXSUA",       # mg/dL
    # "tsh" is not present in NHANES 2017-2018 (kept as NaN, never fabricated)
}


def load_nhanes_dataset() -> tuple[pd.DataFrame, pd.Series, pd.Series, dict]:
    """Load and merge real NHANES 2017-2018 lab + questionnaire files by SEQN."""
    cbc = pd.read_sas(NHANES_DIR / "CBC_J.XPT", format="xport")
    bio = pd.read_sas(NHANES_DIR / "BIOPRO_J.XPT", format="xport")
    ghb = pd.read_sas(NHANES_DIR / "GHB_J.XPT", format="xport")
    diq = pd.read_sas(NHANES_DIR / "DIQ_J.XPT", format="xport")[["SEQN", "DIQ010"]]
    mcq = pd.read_sas(NHANES_DIR / "MCQ_J.XPT", format="xport")[["SEQN", "MCQ053", "MCQ160L"]]
    kiq = pd.read_sas(NHANES_DIR / "KIQ_U_J.XPT", format="xport")[["SEQN", "KIQ022"]]
    bpq = pd.read_sas(NHANES_DIR / "BPQ_J.XPT", format="xport")[["SEQN", "BPQ080"]]

    merged = bio.merge(cbc, on="SEQN", how="inner").merge(ghb, on="SEQN", how="inner")
    merged = (
        merged.merge(diq, on="SEQN", how="left")
        .merge(mcq, on="SEQN", how="left")
        .merge(kiq, on="SEQN", how="left")
        .merge(bpq, on="SEQN", how="left")
    )
    merged = merged.drop_duplicates(subset=["SEQN"]).reset_index(drop=True)

    # Build 25-column feature matrix preserving NaN for missing measurements
    X = pd.DataFrame(index=merged.index)
    missing_report = {}
    for feat in MODEL_FEATURES:
        nhanes_col = NHANES_FEATURE_MAP.get(feat)
        if nhanes_col and nhanes_col in merged.columns:
            X[feat] = pd.to_numeric(merged[nhanes_col], errors="coerce")
        else:
            X[feat] = np.nan
        missing_report[feat] = round(float(X[feat].isna().mean() * 100), 2)

    # Independent clinician-diagnosed abnormality label (1 = any of 5 diagnosed conditions)
    y = (
        (merged["DIQ010"] == 1)
        | (merged["KIQ022"] == 1)
        | (merged["MCQ160L"] == 1)
        | (merged["MCQ053"] == 1)
        | (merged["BPQ080"] == 1)
    ).astype(int)

    # Drop rows where all lab inputs are NaN (if any)
    valid_mask = X.notna().sum(axis=1) >= 3
    X = X.loc[valid_mask].reset_index(drop=True)
    y = y.loc[valid_mask].reset_index(drop=True)
    seqn = merged.loc[valid_mask, "SEQN"].reset_index(drop=True)

    return X, y, seqn, missing_report


def evaluate_model(name: str, model, X_eval: np.ndarray, y_eval: np.ndarray) -> dict:
    """Compute classification and calibration metrics on an evaluation split."""
    y_pred = model.predict(X_eval)
    y_proba = model.predict_proba(X_eval)[:, 1]
    cm = confusion_matrix(y_eval, y_pred)
    return {
        "name": name,
        "accuracy": round(float(accuracy_score(y_eval, y_pred)), 4),
        "precision": round(float(precision_score(y_eval, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_eval, y_pred, zero_division=0)), 4),
        "f1": round(float(f1_score(y_eval, y_pred, zero_division=0)), 4),
        "roc_auc": round(float(roc_auc_score(y_eval, y_proba)), 4),
        "brier_score": round(float(brier_score_loss(y_eval, y_proba)), 4),
        "confusion_matrix": {
            "tn": int(cm[0, 0]), "fp": int(cm[0, 1]),
            "fn": int(cm[1, 0]), "tp": int(cm[1, 1]),
        },
    }


def main():
    print("Loading CDC NHANES 2017-2018 clinical dataset...")
    X_df, y_s, seqn_s, missing_report = load_nhanes_dataset()
    print(f"  Patients (unique SEQN): {len(X_df)} | Abnormal: {int(y_s.sum())} ({y_s.mean():.1%})")

    # Patient-level 70 / 15 / 15 stratified split (1 row = 1 unique SEQN)
    X_train_df, X_temp_df, y_train, y_temp, seqn_train, seqn_temp = train_test_split(
        X_df, y_s, seqn_s, test_size=0.30, stratify=y_s, random_state=RANDOM_STATE
    )
    X_val_df, X_test_df, y_val, y_test, seqn_val, seqn_test = train_test_split(
        X_temp_df, y_temp, seqn_temp, test_size=0.50, stratify=y_temp, random_state=RANDOM_STATE
    )
    assert set(seqn_train).isdisjoint(set(seqn_val))
    assert set(seqn_train).isdisjoint(set(seqn_test))
    assert set(seqn_val).isdisjoint(set(seqn_test))

    X_train, X_val, X_test = X_train_df.to_numpy(), X_val_df.to_numpy(), X_test_df.to_numpy()
    y_train_arr, y_val_arr, y_test_arr = y_train.to_numpy(), y_val.to_numpy(), y_test.to_numpy()
    print(f"  Splits -> train={len(X_train)}, val={len(X_val)}, test={len(X_test)}")

    # 1. Evaluate existing synthetic baseline on the real test set
    #    (Impute with training-fold median first because baseline pipeline has no SimpleImputer)
    results = []
    if BASELINE_PATH.exists():
        baseline_model = joblib.load(BASELINE_PATH)
        tmp_imp = SimpleImputer(strategy="median", keep_empty_features=True)
        tmp_imp.fit(X_train)
        X_test_imp = tmp_imp.transform(X_test)
        res_base = evaluate_model("Baseline (Synthetic RF+GB)", baseline_model, X_test_imp, y_test_arr)
        results.append(res_base)
        print("\n[Baseline on Real NHANES Test]", res_base)

    # 2. Candidate models (imputer + scaler fit strictly inside Pipeline on train fold)
    rf = RandomForestClassifier(
        n_estimators=300, max_depth=10, min_samples_leaf=8,
        class_weight="balanced", random_state=RANDOM_STATE, n_jobs=-1,
    )
    gb = GradientBoostingClassifier(
        n_estimators=200, max_depth=4, learning_rate=0.05,
        subsample=0.8, random_state=RANDOM_STATE,
    )
    ensemble = VotingClassifier(estimators=[("rf", rf), ("gb", gb)], voting="soft", n_jobs=-1)

    candidates = {
        "RandomForest (Real)": Pipeline([
            ("imputer", SimpleImputer(strategy="median", keep_empty_features=True)),
            ("scaler", StandardScaler()),
            ("model", rf),
        ]),
        "GradientBoosting (Real)": Pipeline([
            ("imputer", SimpleImputer(strategy="median", keep_empty_features=True)),
            ("scaler", StandardScaler()),
            ("model", gb),
        ]),
        "Calibrated Ensemble (RF+GB, Real)": Pipeline([
            ("imputer", SimpleImputer(strategy="median", keep_empty_features=True)),
            ("scaler", StandardScaler()),
            ("model", CalibratedClassifierCV(ensemble, cv=3, method="isotonic")),
        ]),
    }

    val_scores = {}
    for name, pipe in candidates.items():
        pipe.fit(X_train, y_train_arr)
        val_res = evaluate_model(name, pipe, X_val, y_val_arr)
        test_res = evaluate_model(name, pipe, X_test, y_test_arr)
        val_scores[name] = val_res
        results.append(test_res)
        print(f"\n[{name}] Val ROC-AUC={val_res['roc_auc']} | Test={test_res}")

    # Select best candidate by validation ROC-AUC
    best_name = max(val_scores, key=lambda k: val_scores[k]["roc_auc"])
    best_pipe = candidates[best_name]

    CANDIDATE_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(best_pipe, CANDIDATE_MODEL_PATH)

    meta = {
        "model_type": best_name,
        "dataset": "CDC NHANES 2017-2018 (CBC_J, BIOPRO_J, GHB_J + DIQ_J, MCQ_J, KIQ_U_J, BPQ_J)",
        "license": "Public Domain (U.S. Government / CDC NCHS)",
        "n_features": len(MODEL_FEATURES),
        "feature_names": MODEL_FEATURES,
        "missingness_pct": missing_report,
        "splits": {"train": len(X_train), "val": len(X_val), "test": len(X_test)},
        "test_comparison": results,
        "selected_candidate": best_name,
        "classes": ["normal", "abnormal"],
        "random_state": RANDOM_STATE,
    }
    with open(CANDIDATE_META_PATH, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)

    print(f"\nSaved candidate model -> {CANDIDATE_MODEL_PATH}")
    print(f"Saved candidate meta  -> {CANDIDATE_META_PATH}")
    print("\nTest Set Classification Report (Selected Candidate):")
    print(classification_report(y_test_arr, best_pipe.predict(X_test), target_names=["Normal", "Abnormal"]))


if __name__ == "__main__":
    main()
