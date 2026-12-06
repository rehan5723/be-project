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
from typing import Optional

from flask import Blueprint
from config import Config
from models.registry import get_dermatology_model
from utils.preprocessing import decode_image, image_to_tensor, confidence_to_urgency

logger = logging.getLogger(__name__)
dermatology_bp = Blueprint("dermatology", __name__)
_cfg = Config()

DISCLAIMER = (
    "AI-assisted information only. "
    "This is not a medical diagnosis — always consult a qualified healthcare professional."
)

# Rich descriptions for each ISIC class
_CONDITION_INFO = {
    "Melanoma": {
        "description": "A serious form of skin cancer that develops in melanocyte cells. Early detection is critical.",
        "urgency": "high",
        "precautions": ["Avoid sun exposure", "Use SPF 50+ sunscreen", "Do not pick or irritate the lesion"],
        "avoid": ["Self-medication", "Sun tanning", "Delaying medical consultation"],
        "whenToSeek": "Seek immediate medical attention — melanoma requires urgent professional evaluation.",
    },
    "Melanocytic Nevus": {
        "description": "A common benign mole (nevus). Most are harmless, but monitor for ABCDE changes.",
        "urgency": "low",
        "precautions": ["Monitor for size, colour, or shape changes", "Apply sunscreen regularly"],
        "avoid": ["Picking or scratching", "Excessive UV exposure"],
        "whenToSeek": "See a doctor if the mole changes shape, bleeds, or becomes asymmetric.",
    },
    "Basal Cell Carcinoma": {
        "description": "The most common skin cancer; grows slowly and rarely spreads. Highly treatable when caught early.",
        "urgency": "moderate",
        "precautions": ["Protect skin from UV", "Annual skin checks", "Avoid tanning beds"],
        "avoid": ["Ignoring slow-growing lesions", "Prolonged unprotected sun exposure"],
        "whenToSeek": "Consult a dermatologist within 1–2 weeks for evaluation and biopsy.",
    },
    "Actinic Keratosis": {
        "description": "A pre-cancerous rough, scaly patch caused by years of sun exposure. Treatment can prevent progression.",
        "urgency": "moderate",
        "precautions": ["Daily sunscreen use", "Protective clothing", "Regular dermatology follow-ups"],
        "avoid": ["Sun exposure without protection", "Scratching the area"],
        "whenToSeek": "Schedule a dermatology appointment within a few weeks.",
    },
    "Benign Keratosis": {
        "description": "A non-cancerous skin growth including seborrhoeic keratoses, solar lentigines, and lichen-planus-like keratoses.",
        "urgency": "low",
        "precautions": ["Keep the area moisturised", "Monitor for changes"],
        "avoid": ["Picking or peeling the growth"],
        "whenToSeek": "See a doctor if the lesion changes or becomes painful.",
    },
    "Dermatofibroma": {
        "description": "A common benign fibrous nodule, typically on the legs. Usually harmless and requires no treatment.",
        "urgency": "low",
        "precautions": ["Avoid trauma to the area", "Routine monitoring"],
        "avoid": ["Squeezing or cutting"],
        "whenToSeek": "Seek care if the nodule grows rapidly or changes colour.",
    },
    "Vascular Lesion": {
        "description": "Includes haemangiomas, spider angiomas, and pyogenic granulomas. Most are benign.",
        "urgency": "low",
        "precautions": ["Avoid trauma", "Protect from sun"],
        "avoid": ["Picking or compressing the lesion"],
        "whenToSeek": "Consult a doctor if the lesion bleeds, grows, or appears on the face/neck.",
    },
}


# ── Core logic ────────────────────────────────────────────────────────────────

def run_dermatology_analysis(data: dict) -> Optional[dict]:
    """
    Analyse a skin image or symptom description.

    Returns:
        Structured result dict, or None if model not ready (→ Groq fallback).
    """
    method   = data.get("method", "image")
    symptoms = data.get("symptoms", "")

    if method == "symptoms":
        # Text-based analysis doesn't need the vision model
        return _symptom_analysis(symptoms)

    # ── Vision path ───────────────────────────────────────────────────────────
    model = get_dermatology_model(_cfg)

    if model is None:
        logger.info("[dermatology] Model not ready — signalling Groq fallback")
        return None

    file_payload = data.get("file")
    pil_img, _   = decode_image(file_payload, target_size=(_cfg.IMAGE_SIZE, _cfg.IMAGE_SIZE))
    if pil_img is None:
        return None

    tensor = image_to_tensor(pil_img, target_size=_cfg.IMAGE_SIZE)
    if tensor is None:
        return None

    try:
        import torch
        import torch.nn.functional as F

        with torch.no_grad():
            logits = model(tensor)
            proba  = F.softmax(logits, dim=1)[0].tolist()

        # Top-3 conditions by probability
        indexed = sorted(enumerate(proba), key=lambda x: x[1], reverse=True)[:3]
        conditions = []
        for idx, prob in indexed:
            label = _cfg.DERM_LABELS[idx]
            info  = _CONDITION_INFO.get(label, {})
            conditions.append({
                "name":             label,
                "confidence":       round(prob, 3),
                "matchingSymptoms": [],
                "description":      info.get("description", ""),
            })

        top_label = _cfg.DERM_LABELS[indexed[0][0]]
        top_conf  = indexed[0][1]
        top_info  = _CONDITION_INFO.get(top_label, {})
        urgency   = confidence_to_urgency(top_conf, top_label)

        return {
            "type":               "dermatology",
            "method":             method,
            "provider":           "ml-service",
            "urgencyLevel":       urgency,
            "possibleConditions": conditions,
            "generalPrecautions": top_info.get("precautions", []),
            "thingsToAvoid":      top_info.get("avoid", []),
            "whenToSeek":         top_info.get("whenToSeek", "Consult a dermatologist."),
            "nextStep":           f"Consult a dermatologist about the detected {top_label}.",
            "mlConfidence":       round(top_conf, 3),
            "disclaimer":         DISCLAIMER,
        }

    except Exception as exc:
        logger.exception("[dermatology] Inference failed: %s", exc)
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
    scored: list[tuple[str, float]] = []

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
            "generalPrecautions": ["Avoid irritating the affected area", "Keep the area clean and dry"],
            "thingsToAvoid":      ["Self-diagnosing without professional evaluation"],
            "whenToSeek":         "See a dermatologist if symptoms persist or worsen.",
            "nextStep":           "Describe your symptoms in more detail or upload a photo for image analysis.",
            "disclaimer":         DISCLAIMER,
        }

    conditions = [
        {
            "name":             cond,
            "confidence":       round(conf, 3),
            "matchingSymptoms": [m.capitalize() for m in matches],
            "description":      _CONDITION_INFO.get(cond, {}).get("description", ""),
        }
        for cond, conf, matches in scored[:3]
    ]

    top_name = scored[0][0]
    top_conf = scored[0][1]
    info     = _CONDITION_INFO.get(top_name, {})
    urgency  = "high" if top_name == "Melanoma" and top_conf > 0.5 else "moderate" if top_conf > 0.55 else "low"

    return {
        "type":               "dermatology",
        "method":             "symptoms",
        "provider":           "ml-service",
        "urgencyLevel":       urgency,
        "possibleConditions": conditions,
        "generalPrecautions": info.get("precautions", ["Keep the area clean", "Avoid irritants"]),
        "thingsToAvoid":      info.get("avoid", ["Scratching or picking"]),
        "whenToSeek":         info.get("whenToSeek", "See a dermatologist for a proper evaluation."),
        "nextStep":           f"Consult a dermatologist about possible {top_name}.",
        "disclaimer":         DISCLAIMER,
    }
