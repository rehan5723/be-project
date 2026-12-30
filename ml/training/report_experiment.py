"""Offline research only. The Flask application never imports this module."""
import json
import logging
import re
from typing import Optional

from config import Config
from models.registry import get_report_model
from utils.lab_values import MEASUREMENT, unit_scale
from utils.preprocessing import _ALIAS_MAP

logger = logging.getLogger(__name__)
_cfg = Config()

# Canonical 25 features matching saved_models/report_classifier.pkl.
MODEL_FEATURES = [
    "hemoglobin", "rbc", "wbc", "platelets", "glucose", "creatinine", "urea",
    "sodium", "potassium", "cholesterol", "triglycerides", "hba1c", "mcv",
    "mchc", "mch", "neutrophils", "lymphocytes", "monocytes", "eosinophils",
    "basophils", "alt", "ast", "bilirubin", "uric_acid", "tsh",
]
MODEL_FEATURES_WITH_TRAINING_DATA = tuple(MODEL_FEATURES)
MIN_MODEL_FEATURES = len(MODEL_FEATURES)
# The training generator uses REFERENCE_RANGES in its documented units.
# Only accept equivalent scales here. Printed-range conversions are independent.
MODEL_UNITS = {
    "hemoglobin": {"g/dl"},
    "rbc": {"m/ul", "million/ul", "10^6/ul", "10^12/l"},
    "wbc": {"k/ul", "thousand/ul", "10^3/ul", "10^9/l"},
    "platelets": {"k/ul", "thousand/ul", "10^3/ul", "10^9/l"},
    "glucose": {"mg/dl"},
    "creatinine": {"mg/dl"},
    "urea": {"mg/dl"},
    "sodium": {"mmol/l", "meq/l"},
    "potassium": {"mmol/l", "meq/l"},
    "cholesterol": {"mg/dl"},
    "triglycerides": {"mg/dl"},
    "hba1c": {"%"},
    "mcv": {"fl"},
    "mchc": {"g/dl"},
    "mch": {"pg"},
    "neutrophils": {"%"},
    "lymphocytes": {"%"},
    "monocytes": {"%"},
    "eosinophils": {"%"},
    "basophils": {"%"},
    "alt": {"u/l"},
    "ast": {"u/l"},
    "bilirubin": {"mg/dl"},
    "uric_acid": {"mg/dl"},
    "tsh": {"uiu/ml", "miu/l"},
}

def _predict_model(parameters: list, model) -> Optional[dict]:
    """Return a model estimate when inputs meet the trained coverage requirements."""
    prediction, _ = _predict_model_with_status(parameters, model)
    return prediction


PREDICTION_REASONS = {
    "model_not_ready": "The report classifier file is missing.",
    "model_load_failed": "The report classifier could not be loaded.",
    "metadata_unavailable": "Training metadata could not be read.",
    "model_mismatch": "The classifier, preprocessing or feature order differs from training metadata.",
    "insufficient_data": "The classifier requires all 25 measurements. Missing values are never filled in.",
    "ambiguous_measurement": "A required result is a limit, conflicting, or otherwise uncertain.",
    "invalid_measurement": "A required result is not a valid finite measurement.",
    "incompatible_unit": "A required measurement lacks a compatible training unit or scale.",
    "prediction_failed": "The classifier could not compute an estimate.",
    "invalid_output": "The classifier did not return valid class probabilities.",
    "range_conflict": "The experimental estimate disagrees with the printed ranges. See individual results.",
}


def _matches_training_contract(model, metadata):
    from sklearn.preprocessing import StandardScaler

    steps = getattr(model, "named_steps", {})
    scaler = steps.get("scaler")
    return (
        isinstance(metadata, dict)
        and metadata.get("feature_names") == MODEL_FEATURES
        and metadata.get("n_features") == len(MODEL_FEATURES) == model.n_features_in_
        and metadata.get("classes") == ["normal", "abnormal"]
        and list(model.classes_) == [0, 1]
        and list(getattr(model, "feature_names_in_", MODEL_FEATURES)) == MODEL_FEATURES
        and list(steps) == ["scaler", "model"]
        and isinstance(scaler, StandardScaler) and scaler.with_mean and scaler.with_std
        and scaler.n_samples_seen_ == metadata.get("n_training") == 6400
    )


def _measurement_issue(row, feature):
    import numpy as np

    # A missing printed range alone does not make an exact measurement uncertain.
    fields = set(row.get("uncertainFields") or [])
    original = row.get("originalExtraction") or {}
    scale = unit_scale(feature, row.get("unit"))
    if not scale or scale[0] not in MODEL_UNITS[feature]:
        return "incompatible_unit"
    if (row.get("measurementUnverified") or fields - {"refMin", "refMax"}
            or (row.get("isUncertain") and not fields)):
        return "ambiguous_measurement"
    value = row.get("value")
    if (isinstance(value, bool) or not isinstance(value, (int, float))
            or not 0 <= value <= float(np.finfo(np.float32).max)
            or 0 < value < float(np.finfo(np.float32).smallest_subnormal)
            or ("%" in MODEL_UNITS[feature] and value > 100)):
        return "invalid_measurement"
    for source in (row, original):
        if (source.get("valueOperator", "=") != "=" or source.get("measurementConflict")
                or source.get("ambiguousDecimal") or source.get("associationConflict")):
            return "ambiguous_measurement"
        if "rawValue" in source:
            raw = MEASUREMENT.fullmatch(str(source["rawValue"]).strip())
            if not raw or raw["op"] or float(raw["num"].replace(",", "")) != value:
                return "ambiguous_measurement"
    return None


def _predict_model_with_status(parameters: list, model) -> tuple[Optional[dict], str]:
    """Only the saved pipeline scales the input. Never fill or clip a missing result."""
    import numpy as np
    from joblib import parallel_backend

    if model is None:
        return None, "model_load_failed" if _cfg.model_ready("report") else "model_not_ready"

    values = {}
    compared = set()
    for row in parameters:
        # Avoid substring aliases such as random glucose, HDL cholesterol or BUN.
        name = re.sub(r"[\s_.,:*]+", " ", str(row.get("name", ""))).strip().lower()
        feature = _ALIAS_MAP.get(name)
        if feature not in MODEL_UNITS or name in {"bun", "blood urea nitrogen"}:
            continue
        issue = _measurement_issue(row, feature)
        if issue:
            return None, issue
        if feature in values and values[feature] != row["value"]:
            return None, "ambiguous_measurement"
        values[feature] = row["value"]
        if row.get("status") == "normal":
            compared.add(feature)

    if len(values) != len(MODEL_FEATURES):
        return None, "insufficient_data"

    try:
        path = _cfg.REPORT_MODEL_PATH.with_name(_cfg.REPORT_MODEL_PATH.stem + "_meta.json")
        metadata = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None, "metadata_unavailable"
    try:
        if not _matches_training_contract(model, metadata):
            return None, "model_mismatch"
        vector = np.asarray([[values[name] for name in MODEL_FEATURES]], dtype=np.float32)
        with parallel_backend("threading", n_jobs=1):
            probabilities = np.asarray(model.predict_proba(vector), dtype=float)
    except Exception:
        logger.exception("[report] Aggregate prediction failed; retaining individual interpretations")
        return None, "prediction_failed"
    if (probabilities.shape != (1, 2) or not np.isfinite(probabilities).all()
            or (probabilities < 0).any() or (probabilities > 1).any()
            or not np.isclose(probabilities.sum(), 1, rtol=1e-7)):
        return None, "invalid_output"
    abnormal = probabilities[0, 1] > probabilities[0, 0]
    # Abstain on contradictions. Never relabel the model or invent a probability.
    flagged = any(row.get("status") in ("low", "high") for row in parameters)
    if (flagged and not abnormal) or (abnormal and not flagged and len(compared) == len(MODEL_FEATURES)):
        return None, "range_conflict"
    return {
        "prediction": "abnormal" if abnormal else "normal",
        "abnormalProbability": float(probabilities[0, 1]),
        "model": "VotingClassifier (synthetic training data)",
        "trainingData": "8,000 synthetic lab records",
        "validation": "Experimental pattern estimate only. Accuracy was measured on held-out synthetic data. "
                      "No clinical validation or diagnosis.",
    }, "available"


def evaluate_report(data):
    """Explicit offline evaluation of an extracted report with the saved classifier."""
    from routes.report import run_report_analysis

    result = run_report_analysis(data)
    prediction, status = _predict_model_with_status(result["parameters"], get_report_model(_cfg))
    return {**result, "mlPrediction": prediction, "mlPredictionStatus": status,
            "mlPredictionReason": PREDICTION_REASONS.get(status)}
