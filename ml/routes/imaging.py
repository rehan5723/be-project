"""
routes/imaging.py
──────────────────
Chest X-ray analysis route.

Phase 1:  Stub — returns None so Node.js falls back to Groq.
Phase 3:  Real EfficientNet-B0 inference wired in (see training/train_imaging.py).
"""

import logging
from typing import Optional

from flask import Blueprint
from config import Config
from models.registry import get_imaging_model
from service_errors import ServiceRequestError
from utils.preprocessing import decode_image, image_to_tensor

logger = logging.getLogger(__name__)
imaging_bp = Blueprint("imaging", __name__)
_cfg = Config()

DISCLAIMER = (
    "AI-assisted information only. "
    "This is not a medical diagnosis — always consult a qualified healthcare professional."
)

# Human-readable findings for each X-ray label
_XRAY_FINDINGS = {
    "Normal": {
        "finding": "Model class: Normal. This classification does not rule out lung or other abnormalities.",
        "summary": "The model assigned the submitted chest X-ray to its Normal class. This classification does not rule out lung or other abnormalities.",
        "nextStep": "Discuss this model classification with a qualified clinician if you have symptoms or concerns.",
    },
    "Pneumonia": {
        "finding": "Model class: Pneumonia. This classification is not a diagnosis.",
        "summary": "The model assigned the submitted chest X-ray to its Pneumonia class. This is a possible model classification, not a diagnosis.",
        "nextStep": "Discuss this model classification with a qualified clinician for interpretation.",
    },
}


# ── Core logic ────────────────────────────────────────────────────────────────

def run_imaging_analysis(data: dict) -> Optional[dict]:
    """
    Analyse a chest X-ray image.

    Returns:
        Structured result dict, or None if model not ready (→ Groq fallback).
    """
    modality = data.get("modality", "xray")
    normalized_modality = modality.strip().lower() if isinstance(modality, str) else ""
    if normalized_modality == "mri":
        raise ServiceRequestError(
            503,
            "MRI_UNAVAILABLE",
            "MRI analysis is unavailable until a dedicated MRI model is available.",
        )
    if normalized_modality != "xray":
        raise ServiceRequestError(
            422,
            "IMAGE_TYPE_UNVERIFIED",
            "Only verified chest X-ray images can be analyzed by this service.",
        )

    file_payload = data.get("file")
    if not isinstance(file_payload, dict):
        raise ServiceRequestError(400, "UPLOAD_REQUIRED", "An image file is required for image analysis.")

    pil_img, _ = decode_image(file_payload, target_size=(_cfg.IMAGE_SIZE, _cfg.IMAGE_SIZE))
    if pil_img is None:
        raise ServiceRequestError(400, "UPLOAD_INVALID", "The uploaded image is damaged or unreadable.")

    tensor = image_to_tensor(pil_img, target_size=_cfg.IMAGE_SIZE)
    if tensor is None:
        raise ServiceRequestError(503, "IMAGE_ANALYSIS_UNAVAILABLE", "The image analysis model is unavailable.")

    model = get_imaging_model(_cfg)

    # ── Phase 1 — model not trained yet ───────────────────────────────────────
    if model is None:
        logger.info("[imaging] Model not ready — signalling Groq fallback")
        return None

    # ── Phase 3+ — real inference ─────────────────────────────────────────────
    try:
        import torch
        import torch.nn.functional as F

        with torch.no_grad():
            logits = model(tensor)
            proba  = F.softmax(logits, dim=1)[0].tolist()

        predicted_idx  = int(torch.argmax(logits, dim=1).item())
        predicted_label = _cfg.XRAY_LABELS[predicted_idx]
        if predicted_label not in _XRAY_FINDINGS:
            logger.error("[imaging] Model returned an unsupported class label.")
            return None
        info     = _XRAY_FINDINGS[predicted_label]
        findings = [
            {
                "label":      predicted_label,
                "finding":    info["finding"],
                "confidence": None,
            }
        ]

        # Add secondary class if meaningful
        for i, (label, prob) in enumerate(zip(_cfg.XRAY_LABELS, proba)):
            if i != predicted_idx and label in _XRAY_FINDINGS and prob > 0.20:
                findings.append({
                    "label":      label,
                    "finding":    _XRAY_FINDINGS[label]["finding"],
                    "confidence": None,
                })

        return {
            "type":         modality,
            "provider":     "ml-service",
            "urgencyLevel": "unknown",
            "region":       "Chest",
            "findings":     findings,
            "summary":      info["summary"],
            "nextStep":     info["nextStep"],
            "mlConfidence": None,
            "disclaimer":   DISCLAIMER,
        }

    except Exception:
        logger.error("[imaging] Inference failed.")
        return None
