"""
routes/dermatology.py
──────────────────────
Skin condition analysis route.

Phase 1:  Stub — returns None so Node.js falls back to Groq.
Phase 4:  Real ResNet-50 inference wired in (see training/train_dermatology.py).

Supports two sub-methods:
  • method='image'    → ResNet-50 vision classification
  • method='symptoms' → Text-based heuristic (model not required)
"""

import logging
from time import perf_counter
from typing import Optional

from flask import Blueprint
from config import Config
from models.registry import get_dermatology_model
from service_errors import ServiceRequestError
from utils.preprocessing import decode_image, image_to_tensor

logger = logging.getLogger(__name__)
dermatology_bp = Blueprint("dermatology", __name__)
_cfg = Config()

DISCLAIMER = (
    "AI-assisted information only. "
    "This is not a medical diagnosis — always consult a qualified healthcare professional."
)



# ── Core logic ────────────────────────────────────────────────────────────────

def run_dermatology_analysis(data: dict) -> Optional[dict]:
    """
    Analyse a skin image or symptom description.

    Returns:
        Structured result dict, or None if model not ready (→ Groq fallback).
    """
    method   = data.get("method", "image")
    symptoms = data.get("symptoms", "")

    if method not in ("image", "symptoms"):
        raise ServiceRequestError(400, "ANALYSIS_METHOD_INVALID", "Choose image analysis or symptom analysis.")

    if method == "symptoms":
        # Text-based analysis doesn't need the vision model
        return _symptom_analysis(symptoms)

    # ── Vision path ───────────────────────────────────────────────────────────
    file_payload = data.get("file")
    if not isinstance(file_payload, dict):
        raise ServiceRequestError(400, "UPLOAD_REQUIRED", "A skin image is required for image analysis.")

    started = perf_counter()
    pil_img, _ = decode_image(file_payload, target_size=(_cfg.IMAGE_SIZE, _cfg.IMAGE_SIZE))
    if pil_img is None:
        raise ServiceRequestError(400, "UPLOAD_INVALID", "The uploaded image is damaged or unreadable.")

    decoded = perf_counter()
    with pil_img:
        tensor = image_to_tensor(pil_img, target_size=_cfg.IMAGE_SIZE)
    if tensor is None:
        raise ServiceRequestError(503, "IMAGE_ANALYSIS_UNAVAILABLE", "The image analysis model is unavailable.")

    transformed = perf_counter()
    model = get_dermatology_model(_cfg)
    loaded = perf_counter()
    if model is None:
        logger.info("[dermatology] Model not ready — signalling Groq fallback")
        return None

    try:
        import torch
        import torch.nn.functional as F

        with torch.inference_mode():
            logits = model(tensor)
            proba  = F.softmax(logits, dim=1)[0].tolist()
        logger.info("[dermatology] decode=%.1fms transform=%.1fms model_lookup=%.1fms inference=%.1fms",
                    (decoded-started)*1000, (transformed-decoded)*1000,
                    (loaded-transformed)*1000, (perf_counter()-loaded)*1000)

        # Top-3 conditions by probability
        indexed = sorted(enumerate(proba), key=lambda x: x[1], reverse=True)[:3]
        conditions = []
        for idx, _prob in indexed:
            label = _cfg.DERM_LABELS[idx]
            conditions.append({
                "name":             label,
                "confidence":       None,
                "matchingSymptoms": [],
                "description":      "Possible image model classification only; this is not a confirmed diagnosis.",
            })

        return {
            "type":               "dermatology",
            "method":             method,
            "provider":           "ml-service",
            "urgencyLevel":       "unknown",
            "possibleConditions": conditions,
            "generalPrecautions": [],
            "thingsToAvoid":      [],
            "whenToSeek":         "Consult a qualified dermatologist for interpretation of this image classification.",
            "nextStep":           "Discuss these possible model classifications with a qualified dermatologist; they are not diagnoses.",
            "mlConfidence":       None,
            "disclaimer":         DISCLAIMER,
        }

    except Exception:
        logger.error("[dermatology] Inference failed.")
        return None


# ── Symptom text analysis (no model needed) ───────────────────────────────────

_SYMPTOM_KEYWORDS: dict[str, list[str]] = {
    "Eczema":      ["itchy", "dry", "flaky", "rash", "eczema", "atopic"],
    "Psoriasis":   ["silver", "scaly", "plaque", "psoriasis", "thick patches"],
    "Acne":        ["pimple", "acne", "zit", "blackhead", "whitehead", "oily"],
    "Urticaria":   ["hives", "urticaria", "welt", "swelling", "allergic"],
    "Ringworm":    ["ring", "fungal", "circular", "tinea", "ringworm"],
    "Melanoma":    ["irregular", "asymmetric", "bleeding", "mole changed", "dark spot grew"],
}


def _symptom_analysis(symptoms: str) -> dict:
    """
    Keyword-based symptom matcher for text-only dermatology queries.
    Always returns a result (does not need the vision model).
    """
    text = symptoms.lower() if symptoms else ""
    scored: list[tuple[str, float, list[str]]] = []

    for condition, keywords in _SYMPTOM_KEYWORDS.items():
        matches = [kw for kw in keywords if kw in text]
        if matches:
            confidence = min(0.30 + 0.12 * len(matches), 0.88)
            scored.append((condition, confidence, matches))

    scored.sort(key=lambda x: x[1], reverse=True)

    if not scored:
        return {
            "type":               "dermatology",
            "method":             "symptoms",
            "provider":           "ml-service",
            "urgencyLevel":       "unknown",
            "possibleConditions": [],
            "generalPrecautions": [],
            "thingsToAvoid":      [],
            "whenToSeek":         "Consult a qualified dermatologist for interpretation of your symptoms.",
            "nextStep":           "Describe your symptoms in more detail or discuss them with a qualified dermatologist.",
            "disclaimer":         DISCLAIMER,
        }

    conditions = [
        {
            "name":             cond,
            "confidence":       None,
            "matchingSymptoms": [m.capitalize() for m in matches],
            "description":      "Possible symptom-based match only; this is not a confirmed diagnosis.",
        }
        for cond, conf, matches in scored[:3]
    ]

    top_name = scored[0][0]
    return {
        "type":               "dermatology",
        "method":             "symptoms",
        "provider":           "ml-service",
        "urgencyLevel":       "unknown",
        "possibleConditions": conditions,
        "generalPrecautions": [],
        "thingsToAvoid":      [],
        "whenToSeek":         "Consult a qualified dermatologist for interpretation of your symptoms.",
        "nextStep":           f"Discuss these possible symptom matches, including {top_name}, with a qualified dermatologist.",
        "disclaimer":         DISCLAIMER,
    }
