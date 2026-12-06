"""
routes/imaging.py
──────────────────
X-ray / MRI imaging analysis route.

Phase 1:  Stub — returns None so Node.js falls back to Groq.
Phase 3:  Real EfficientNet-B0 inference wired in (see training/train_imaging.py).
"""

import logging
from typing import Optional

from flask import Blueprint
from config import Config
from models.registry import get_imaging_model
from utils.preprocessing import decode_image, image_to_tensor, confidence_to_urgency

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
        "finding": "No significant abnormality detected in the lung fields.",
        "summary": "The chest X-ray appears normal. Lung fields are clear with no visible consolidation, effusion, or infiltrate.",
        "nextStep": "No immediate action required. Continue routine health monitoring.",
    },
    "Pneumonia": {
        "finding": "Consolidation or opacity suggestive of pneumonia detected.",
        "summary": "The chest X-ray shows areas of increased opacity that may be consistent with pneumonia. This requires clinical correlation.",
        "nextStep": "Consult a physician promptly for clinical evaluation, blood work, and appropriate treatment.",
    },
}


# ── Core logic ────────────────────────────────────────────────────────────────

def run_imaging_analysis(data: dict) -> Optional[dict]:
    """
    Analyse an X-ray or MRI image.

    Returns:
        Structured result dict, or None if model not ready (→ Groq fallback).
    """
    model = get_imaging_model(_cfg)

    # ── Phase 1 — model not trained yet ───────────────────────────────────────
    if model is None:
        logger.info("[imaging] Model not ready — signalling Groq fallback")
        return None

    # ── Phase 3+ — real inference ─────────────────────────────────────────────
    modality = data.get("modality", "xray")
    file_payload = data.get("file")

    pil_img, _ = decode_image(file_payload, target_size=(_cfg.IMAGE_SIZE, _cfg.IMAGE_SIZE))
    if pil_img is None:
        logger.warning("[imaging] Could not decode image")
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

        predicted_idx  = int(torch.argmax(logits, dim=1).item())
        predicted_label = _cfg.XRAY_LABELS[predicted_idx]
        confidence      = proba[predicted_idx]

        info     = _XRAY_FINDINGS.get(predicted_label, _XRAY_FINDINGS["Normal"])
        urgency  = confidence_to_urgency(confidence, predicted_label)
        findings = [
            {
                "label":      predicted_label,
                "finding":    info["finding"],
                "confidence": round(confidence, 3),
            }
        ]

        # Add secondary class if meaningful
        for i, (label, prob) in enumerate(zip(_cfg.XRAY_LABELS, proba)):
            if i != predicted_idx and prob > 0.20:
                findings.append({
                    "label":      label,
                    "finding":    _XRAY_FINDINGS.get(label, {}).get("finding", "Secondary observation."),
                    "confidence": round(prob, 3),
                })

        return {
            "type":         modality,
            "provider":     "ml-service",
            "urgencyLevel": urgency,
            "region":       "Chest" if modality == "xray" else "Brain",
            "findings":     findings,
            "summary":      info["summary"],
            "nextStep":     info["nextStep"],
            "mlConfidence": round(confidence, 3),
            "disclaimer":   DISCLAIMER,
        }

    except Exception as exc:
        logger.exception("[imaging] Inference failed: %s", exc)
        return None
