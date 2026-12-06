"""
routes/report.py
─────────────────
Medical Report Analysis route.

Phase 1:  Stub — returns None so Node.js falls back to Groq.
Phase 2:  Real sklearn classifier wired in (see training/train_report.py).

When the model weight file exists at config.REPORT_MODEL_PATH, the real
inference path is taken automatically.
"""

import logging
from typing import Optional

from flask import Blueprint
from config import Config
from models.registry import get_report_model
from utils.preprocessing import (
    classify_parameter,
    canonicalise_parameter_name,
    decode_image,
    decode_pdf_text,
    run_image_ocr,
    REFERENCE_RANGES,
)

# Canonical 25 features matching saved_models/report_classifier.pkl
MODEL_FEATURES = [
    "hemoglobin", "rbc", "wbc", "platelets", "glucose", "creatinine", "urea",
    "sodium", "potassium", "cholesterol", "triglycerides", "hba1c", "mcv",
    "mchc", "mch", "neutrophils", "lymphocytes", "monocytes", "eosinophils",
    "basophils", "alt", "ast", "bilirubin", "uric_acid", "tsh",
]

logger = logging.getLogger(__name__)
report_bp = Blueprint("report", __name__)
_cfg = Config()

DISCLAIMER = (
    "AI-assisted information only. "
    "This is not a medical diagnosis — always consult a qualified healthcare professional."
)


# ── Core logic (called from app.py dispatch) ──────────────────────────────────


def run_report_analysis(data: dict) -> Optional[dict]:
    """
    Analyse a blood-test / lab-report payload.

    Returns:
        Structured result dict, or None if model not ready or no parameters parsed
        (None causes Node.js to fall back to Groq).
    """
    model = get_report_model(_cfg)

    # ── Phase 1 — model not trained yet → return None (Groq fallback) ────────
    if model is None:
        logger.info("[report] Model not ready — signalling Groq fallback")
        return None

    # ── Phase 2+ — real inference ─────────────────────────────────────────────
    file_payload = data.get("file")
    direct_text = data.get("extractedText") or data.get("text")
    parameters = _extract_parameters(file_payload, model, direct_text=direct_text)

    # If no parameters could be parsed (e.g. unrecognizable format), let Groq handle it
    if not parameters:
        logger.info("[report] No parameters extracted by ML/OCR — signalling Groq fallback")
        return None

    high   = [p for p in parameters if p["status"] == "high"]
    attn   = [p for p in parameters if p["status"] == "attention"]
    normal = [p for p in parameters if p["status"] == "normal"]

    if high:
        urgency = "high"
    elif attn:
        urgency = "moderate"
    elif normal:
        urgency = "low"
    else:
        urgency = "unknown"

    simple_explanation = _build_explanation(high, attn, normal)

    return {
        "type": "medical_report",
        "provider": "ml-service",
        "urgencyLevel": urgency,
        "summary": {
            "total":       len(parameters),
            "normal":      len(normal),
            "attention":   len(attn),
            "highPriority": len(high),
        },
        "parameters": parameters,
        "explanation": {"simple": simple_explanation},
        "nextStep": _next_step(urgency),
        "disclaimer": DISCLAIMER,
    }


# ── Helpers ───────────────────────────────────────────────────────────────────

def _extract_parameters(file_payload: Optional[dict], model, direct_text: Optional[str] = None) -> list:
    """
    Extract numeric lab values from the report (PDF or image, or direct extractedText) and classify each one.
    """
    extracted_items: list[dict] = []

    if direct_text:
        extracted_items = _parse_text_parameters(direct_text)
    elif file_payload:
        mime = file_payload.get("mimeType", "")
        if mime == "application/pdf":
            text = decode_pdf_text(file_payload)
            extracted_items = _parse_text_parameters(text)
        elif mime.startswith("image/"):
            # Image-based report: run OCR at full resolution
            logger.info("[report] Image report received — running Tesseract OCR")
            pil_img, _ = decode_image(file_payload, target_size=None)
            if pil_img:
                text = run_image_ocr(pil_img)
                extracted_items = _parse_text_parameters(text)
        elif file_payload.get("text") or file_payload.get("content"):
            extracted_items = _parse_text_parameters(file_payload.get("text") or file_payload.get("content"))
        else:
            logger.warning("[report] Unsupported mime type for report: %s", mime)
            return []
    else:
        return []

    if not extracted_items:
        return []

    # Classify each extracted parameter
    classified = []
    seen_canons = set()

    for item in extracted_items:
        canon = canonicalise_parameter_name(item["name"])
        if canon in seen_canons:
            continue
        seen_canons.add(canon)

        param = classify_parameter(
            name=item["name"],
            value=item["value"],
            unit=item.get("unit", ""),
            ref_min=item.get("refMin"),
            ref_max=item.get("refMax"),
        )
        param["name"] = item["name"]
        classified.append(param)

    # Optionally boost with sklearn probability if we have enough features
    classified = _apply_model_boost(classified, model)
    return classified


def _parse_text_parameters(text: str) -> list[dict]:
    """
    Line-by-line lab report parser that extracts test name, numerical result,
    optional unit, and printed reference range.
    Handles colons, dots, tabs, commas in numbers (e.g. 7,500), and various layouts.
    """
    import re
    if not text:
        return []

    results: list[dict] = []
    lines = text.splitlines()

    # Pattern for line: <Test Name> [separator] <Value> [Unit] [Reference Range]
    # Example: "Hemoglobin (Hb) : 13.5 g/dL (12.0 - 15.0)"
    val_pattern = re.compile(
        r"^([A-Za-z][A-Za-z\s\-/\(\)\&]{1,45}?)"              # Test Name
        r"(?:[:\|\-=—\.]+|\s{1,}|\t+)\s*"                     # Separator (: or ... or multiple spaces)
        r"([<>≤≥]?\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)"    # Numerical Value (handles 7,800, 250,000, 1.1)
        r"(?:\s+([A-Za-z/%µ][A-Za-z0-9/%µ\.\^\-]*))?"         # Optional Unit
        r"(.*)$"                                               # Trailing info (Ref Range, etc.)
    )

    range_pattern = re.compile(
        r"(?:[\(\[]\s*)?([\d,]+(?:\.\d+)?)\s*[-–—to]+\s*([\d,]+(?:\.\d+)?)(?:\s*[\)\]])?"
    )
    less_pattern = re.compile(r"<\s*([\d,]+(?:\.\d+)?)")
    more_pattern = re.compile(r">\s*([\d,]+(?:\.\d+)?)")

    skip_words = {
        "page", "date", "dr", "doctor", "hospital", "laboratory", "patient", "name",
        "gender", "age", "male", "female", "sample", "collected", "reported", "test",
        "investigation", "result", "reference", "interval", "units", "status",
        "department", "signature", "end of report", "method", "specimen", "clinical",
        "interpretation", "comments", "biochemistry", "hematology", "pathology"
    }

    for raw_line in lines:
        line = raw_line.strip()
        if not line or len(line) < 3:
            continue

        # Skip obvious headers or metadata lines
        lower_line = line.lower()
        if any(lower_line.startswith(sw + ":") or lower_line == sw for sw in skip_words):
            continue

        match = val_pattern.search(line)
        if not match:
            # Fallback for simple "Test Name 14.5"
            fallback = re.search(
                r"([A-Za-z][A-Za-z\s\-/\(\)\&]{2,35}?)\s+([0-9]{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*([A-Za-z/%µ]+)?",
                line
            )
            if fallback:
                name_cand = fallback.group(1).strip()
                val_cand = fallback.group(2).replace(",", "").strip()
                unit_cand = fallback.group(3) or ""
                rest = line[fallback.end():]
            else:
                continue
        else:
            name_cand = match.group(1).strip()
            val_cand = match.group(2).replace(",", "").replace("<", "").replace(">", "").replace("≤", "").replace("≥", "").strip()
            unit_cand = match.group(3) or ""
            rest = match.group(4) or ""

        # Validate numeric value
        try:
            val_float = float(val_cand)
        except ValueError:
            continue

        # Canonical name check
        canon = canonicalise_parameter_name(name_cand)
        if canon in skip_words:
            continue

        # Extract explicit reference ranges from trailing text if present
        ref_min = None
        ref_max = None
        if rest:
            rg = range_pattern.search(rest)
            if rg:
                try:
                    ref_min = float(rg.group(1).replace(",", ""))
                    ref_max = float(rg.group(2).replace(",", ""))
                except ValueError:
                    pass
            else:
                lt = less_pattern.search(rest)
                if lt:
                    try:
                        ref_max = float(lt.group(1).replace(",", ""))
                    except ValueError:
                        pass
                gt = more_pattern.search(rest)
                if gt:
                    try:
                        ref_min = float(gt.group(1).replace(",", ""))
                    except ValueError:
                        pass

        # Check if canon is known in our reference tables or has recognized lab units
        is_known = canon in REFERENCE_RANGES or canon in [
            "hemoglobin", "rbc", "wbc", "platelets", "glucose", "creatinine", "urea",
            "sodium", "potassium", "cholesterol", "triglycerides", "hba1c", "mcv",
            "mchc", "mch", "neutrophils", "lymphocytes", "monocytes", "eosinophils",
            "basophils", "alt", "ast", "bilirubin", "uric_acid", "tsh"
        ]

        if is_known or (ref_min is not None and ref_max is not None):
            results.append({
                "name": name_cand,
                "value": val_float,
                "unit": unit_cand.strip(),
                "refMin": ref_min,
                "refMax": ref_max,
            })

    return results


def _apply_model_boost(parameters: list, model) -> list:
    """
    Use the sklearn model to override status for known feature vectors.
    Uses MODEL_FEATURES (25 features) to ensure strict input dimension alignment.
    """
    try:
        import numpy as np

        feature_order = MODEL_FEATURES
        value_map = {
            canonicalise_parameter_name(p["name"]): p["value"]
            for p in parameters
        }
        vec = np.array([value_map.get(f, 0.0) for f in feature_order]).reshape(1, -1)

        # Only use model if ≥3 features were recognised
        found_count = sum(1 for f in feature_order if f in value_map)
        if found_count < 3:
            return parameters

        proba = model.predict_proba(vec)[0]  # [P(normal), P(abnormal)]
        # If model says high abnormality probability, escalate borderline findings
        if proba[1] > 0.7:
            for p in parameters:
                if p["status"] == "attention":
                    p["ml_confidence"] = round(float(proba[1]), 3)
        return parameters

    except Exception as exc:
        logger.warning("[report] Model boost failed: %s", exc)
        return parameters


def _build_explanation(high: list, attn: list, normal: list) -> str:
    if not high and not attn and not normal:
        return "Could not extract parameters from this report."
    parts = []
    if high:
        names = ", ".join(p["name"] for p in high[:3])
        parts.append(f"The following values are significantly out of range and need prompt attention: {names}.")
    if attn:
        names = ", ".join(p["name"] for p in attn[:3])
        parts.append(f"These values are mildly abnormal and worth monitoring: {names}.")
    if normal:
        parts.append(f"{len(normal)} parameter(s) are within normal limits.")
    return " ".join(parts)


def _next_step(urgency: str) -> str:
    steps = {
        "high":     "Please consult a doctor promptly — some values are significantly outside normal range.",
        "moderate": "Discuss the flagged values with your doctor at your earliest convenience.",
        "low":      "Your results look largely normal. Keep up with routine check-ups.",
        "unknown":  "Unable to fully parse this report. Please share it with your doctor for review.",
    }
    return steps.get(urgency, steps["unknown"])
