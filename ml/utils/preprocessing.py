"""
utils/preprocessing.py
─────────────────────
Shared image and document preprocessing utilities used by all ML routes.
"""

import base64
import io
import logging
from typing import Optional, Tuple

import numpy as np
try:
    import pytesseract  # OCR wrapper for Tesseract
except ImportError:
    pytesseract = None
from PIL import Image

logger = logging.getLogger(__name__)

# ── ImageNet normalization constants ──────────────────────────────────────────
IMAGENET_MEAN = [0.485, 0.456, 0.406]
IMAGENET_STD  = [0.229, 0.224, 0.225]


# ── Image helpers ─────────────────────────────────────────────────────────────

def decode_image(
    file_payload: dict,
    target_size: Optional[Tuple[int, int]] = (224, 224),
) -> Tuple[Optional[Image.Image], Optional[np.ndarray]]:
    """
    Decode a base64-encoded image from the Node.js file payload.

    Args:
        file_payload: { name, mimeType, contentBase64 }
        target_size:  (width, height) to resize to, or None to keep original size.

    Returns:
        (PIL Image in RGB, numpy float32 array normalized to [0,1])
        Both are None if decoding fails.
    """
    if not file_payload or "contentBase64" not in file_payload:
        logger.warning("decode_image: no contentBase64 in payload")
        return None, None

    try:
        raw_bytes = base64.b64decode(file_payload["contentBase64"])
        pil_img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
        if target_size is not None:
            pil_img_resized = pil_img.resize(target_size, Image.LANCZOS)
        else:
            pil_img_resized = pil_img

        # Numpy version (0–1 float) for sklearn or raw inference
        arr = np.array(pil_img_resized).astype(np.float32) / 255.0

        return pil_img_resized, arr

    except Exception as exc:
        logger.exception("decode_image failed: %s", exc)
        return None, None


def image_to_tensor(pil_img: Image.Image, target_size: int = 224):
    """
    Convert a PIL RGB image to a normalised PyTorch tensor.
    Returns a (1, 3, H, W) tensor ready for model inference.

    Lazy-imports torch/torchvision so the rest of the service can start
    even if PyTorch is not installed yet.
    """
    try:
        import torch
        import torchvision.transforms as T

        transform = T.Compose([
            T.Resize((target_size, target_size)),
            T.ToTensor(),
            T.Normalize(mean=IMAGENET_MEAN, std=IMAGENET_STD),
        ])
        tensor = transform(pil_img).unsqueeze(0)  # add batch dim
        return tensor
    except ImportError:
        logger.error("PyTorch not installed — cannot create tensor")
        return None


def confidence_to_urgency(confidence: float, label: str) -> str:
    """
    Map a model confidence + label to a clinical urgency level.
    Used by imaging and dermatology routes.
    """
    if label.lower() in {"normal", "melanocytic nevus", "benign keratosis", "dermatofibroma"}:
        return "low"

    if confidence >= 0.80:
        return "high"
    if confidence >= 0.50:
        return "moderate"
    return "low"


# ── PDF helpers ───────────────────────────────────────────────────────────────

# ── OCR & Document helpers ──────────────────────────────────────────────────

def configure_tesseract() -> bool:
    """
    Ensure pytesseract knows the executable and tessdata locations.
    Checks system PATH, common Windows directories, and user AppData.
    """
    if pytesseract is None:
        return False

    import os
    import shutil

    # If tesseract is already in PATH and works, keep it
    if shutil.which("tesseract"):
        return True

    candidates = [
        os.path.expandvars(r"%LOCALAPPDATA%\Programs\Tesseract-OCR\tesseract.exe"),
        r"C:\Program Files\Tesseract-OCR\tesseract.exe",
        r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
    ]
    for path in candidates:
        if os.path.isfile(path):
            pytesseract.pytesseract.tesseract_cmd = path
            tessdata_dir = os.path.join(os.path.dirname(path), "tessdata")
            if os.path.isdir(tessdata_dir):
                os.environ["TESSDATA_PREFIX"] = tessdata_dir
            return True
    return False


def decode_pdf_ocr(doc) -> str:
    """
    Run OCR on each page of a PyMuPDF (fitz) Document and return concatenated text.
    """
    if pytesseract is None:
        logger.warning("[preprocessing] pytesseract is not installed; OCR extraction unavailable.")
        return ""
    try:
        configure_tesseract()
        ocr_pages = []
        for page_num in range(len(doc)):
            page = doc[page_num]
            # 200 DPI is an optimal sweet spot for speed and OCR accuracy
            pix = page.get_pixmap(dpi=200)
            img_bytes = pix.tobytes("png")
            pil_img = Image.open(io.BytesIO(img_bytes))
            txt = pytesseract.image_to_string(pil_img)
            if txt.strip():
                ocr_pages.append(txt.strip())
        return "\n".join(ocr_pages).strip()
    except Exception as exc:
        logger.warning("[preprocessing] decode_pdf_ocr failed: %s", exc)
        return ""


def run_image_ocr(pil_img: Image.Image) -> str:
    """
    Run OCR on a PIL Image using Tesseract.
    """
    if pytesseract is None:
        logger.warning("[preprocessing] pytesseract is not installed; OCR extraction unavailable.")
        return ""
    try:
        configure_tesseract()
        return pytesseract.image_to_string(pil_img).strip()
    except Exception as exc:
        logger.warning("[preprocessing] run_image_ocr failed: %s", exc)
        return ""


def decode_pdf_text(file_payload: dict, max_chars: int = 12_000) -> str:
    """
    Extract plain text from a base64-encoded PDF using PyMuPDF,
    automatically falling back to Tesseract OCR if the PDF is scanned or has sparse text.
    """
    if not file_payload:
        return ""
    mime = file_payload.get("mimeType", "")
    if mime != "application/pdf":
        return ""

    try:
        import fitz  # PyMuPDF

        pdf_bytes = base64.b64decode(file_payload["contentBase64"])
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
        pages_text = [page.get_text() for page in doc]
        full_text = "\n".join(pages_text).strip()

        # If digital text extraction extracted very little (scanned report / image PDF), run OCR
        if len(full_text) < 150:
            logger.info("[preprocessing] PDF text sparse (%d chars) — running Tesseract OCR fallback", len(full_text))
            ocr_text = decode_pdf_ocr(doc)
            combined = (full_text + "\n" + ocr_text).strip()
            return combined[:max_chars]

        return full_text[:max_chars]

    except ImportError:
        logger.warning("PyMuPDF not installed — PDF text extraction unavailable")
        return ""
    except Exception as exc:
        logger.exception("decode_pdf_text failed: %s", exc)
        return ""


# ── Comprehensive Lab Parameter Reference & Aliases ───────────────────────────

# Known lab test name aliases → canonical feature name
_ALIAS_MAP = {
    # CBC / Hemogram
    "haemoglobin": "hemoglobin", "hgb": "hemoglobin", "hb": "hemoglobin", "hemoglobin": "hemoglobin",
    "rbc count": "rbc", "red blood cells": "rbc", "total rbc count": "rbc", "total rbc": "rbc", "rbc": "rbc",
    "wbc count": "wbc", "white blood cells": "wbc", "leukocytes": "wbc", "total leukocyte count": "wbc",
    "total leucocyte count": "wbc", "total wbc count": "wbc", "tlc": "wbc", "wbc": "wbc",
    "platelets": "platelets", "plt": "platelets", "thrombocytes": "platelets", "platelet count": "platelets",
    "total platelet count": "platelets", "total platelets": "platelets",
    "packed cell volume": "hematocrit", "pcv": "hematocrit", "hematocrit": "hematocrit", "hct": "hematocrit",
    "mcv": "mcv", "mean corpuscular volume": "mcv",
    "mchc": "mchc", "mean corpuscular hemoglobin concentration": "mchc",
    "mch": "mch", "mean corpuscular hemoglobin": "mch",
    "rdw": "rdw", "rdw-cv": "rdw", "rdw_cv": "rdw", "rdw-sd": "rdw", "red cell distribution width": "rdw",
    "neutrophils": "neutrophils", "neutrophil": "neutrophils", "polymorphs": "neutrophils",
    "lymphocytes": "lymphocytes", "lymphocyte": "lymphocytes",
    "monocytes": "monocytes", "monocyte": "monocytes",
    "eosinophils": "eosinophils", "eosinophil": "eosinophils",
    "basophils": "basophils", "basophil": "basophils",
    "esr": "esr", "erythrocyte sedimentation rate": "esr",

    # Diabetes / Glucose
    "glucose": "glucose", "blood sugar": "glucose", "fbs": "glucose",
    "fasting blood sugar": "glucose", "fasting blood glucose": "glucose",
    "post prandial blood sugar": "glucose_pp", "ppbs": "glucose_pp", "glucose pp": "glucose_pp",
    "random blood sugar": "glucose_random", "rbs": "glucose_random",
    "hba1c": "hba1c", "glycated hemoglobin": "hba1c", "glycohemoglobin": "hba1c",

    # Kidney / Renal Function (KFT / RFT)
    "creatinine": "creatinine", "serum creatinine": "creatinine", "s. creatinine": "creatinine", "sr. creatinine": "creatinine",
    "urea": "urea", "blood urea": "urea", "bun": "urea", "blood urea nitrogen": "urea", "serum urea": "urea",
    "uric acid": "uric_acid", "serum uric acid": "uric_acid", "s. uric acid": "uric_acid",
    "calcium": "calcium", "serum calcium": "calcium", "s. calcium": "calcium",

    # Electrolytes
    "sodium": "sodium", "na": "sodium", "serum sodium": "sodium", "s. sodium": "sodium",
    "potassium": "potassium", "k": "potassium", "serum potassium": "potassium", "s. potassium": "potassium",
    "chloride": "chloride", "cl": "chloride", "serum chloride": "chloride",

    # Lipid Profile
    "cholesterol": "cholesterol", "total cholesterol": "cholesterol", "serum cholesterol": "cholesterol",
    "triglycerides": "triglycerides", "tg": "triglycerides", "serum triglycerides": "triglycerides",
    "hdl": "hdl", "hdl cholesterol": "hdl", "high density lipoprotein": "hdl",
    "ldl": "ldl", "ldl cholesterol": "ldl", "low density lipoprotein": "ldl",
    "vldl": "vldl", "vldl cholesterol": "vldl",

    # Liver Function (LFT)
    "alt": "alt", "sgpt": "alt", "alanine aminotransferase": "alt", "sgpt (alt)": "alt", "sgpt/alt": "alt",
    "ast": "ast", "sgot": "ast", "aspartate aminotransferase": "ast", "sgot (ast)": "ast", "sgot/ast": "ast",
    "alkaline phosphatase": "alkaline_phosphatase", "alp": "alkaline_phosphatase", "s. alp": "alkaline_phosphatase",
    "bilirubin": "bilirubin", "total bilirubin": "bilirubin", "s. bilirubin total": "bilirubin", "bilirubin total": "bilirubin",
    "direct bilirubin": "direct_bilirubin", "conjugated bilirubin": "direct_bilirubin",
    "indirect bilirubin": "indirect_bilirubin", "unconjugated bilirubin": "indirect_bilirubin",
    "total protein": "total_protein", "serum total protein": "total_protein",
    "albumin": "albumin", "serum albumin": "albumin",
    "globulin": "globulin", "serum globulin": "globulin",

    # Thyroid Profile
    "tsh": "tsh", "thyroid stimulating hormone": "tsh", "ultra sensitive tsh": "tsh",
    "t3": "t3", "total t3": "t3", "triiodothyronine": "t3",
    "t4": "t4", "total t4": "t4", "thyroxine": "t4",
    "ft3": "free_t3", "free t3": "free_t3",
    "ft4": "free_t4", "free t4": "free_t4",

    # Vitamins & Inflammatory Markers
    "vitamin d": "vitamin_d", "25-hydroxy vitamin d": "vitamin_d", "vit d": "vitamin_d",
    "vitamin b12": "vitamin_b12", "cyanocobalamin": "vitamin_b12", "vit b12": "vitamin_b12",
    "crp": "crp", "c-reactive protein": "crp",
}

# Normal reference ranges: {feature: (min, max)}
REFERENCE_RANGES = {
    # CBC
    "hemoglobin":           (12.0, 17.5),   # g/dL
    "rbc":                  (4.0,  5.9),    # million/µL
    "wbc":                  (4.0,  11.0),   # thousand/µL
    "platelets":            (150,  450),    # thousand/µL
    "hematocrit":           (36.0, 50.0),   # %
    "mcv":                  (80,   100),    # fL
    "mchc":                 (31,   37),     # g/dL
    "mch":                  (27,   32),     # pg
    "rdw":                  (11.5, 15.0),   # %
    "neutrophils":          (50,   70),     # %
    "lymphocytes":          (20,   40),     # %
    "monocytes":            (2,    8),      # %
    "eosinophils":          (1,    4),      # %
    "basophils":            (0,    1),      # %
    "esr":                  (0,    20),     # mm/hr

    # Blood Sugar
    "glucose":              (70,   100),    # mg/dL fasting
    "glucose_pp":           (70,   140),    # mg/dL post-prandial
    "glucose_random":       (70,   140),    # mg/dL random
    "hba1c":                (4.0,  5.7),    # %

    # Renal / Kidney
    "creatinine":           (0.6,  1.2),    # mg/dL
    "urea":                 (7,    20),     # mg/dL
    "uric_acid":            (2.4,  7.0),    # mg/dL
    "calcium":              (8.5,  10.5),   # mg/dL

    # Electrolytes
    "sodium":               (136,  145),    # mEq/L
    "potassium":            (3.5,  5.0),    # mEq/L
    "chloride":             (96,   106),    # mEq/L

    # Lipids
    "cholesterol":          (0,    200),    # mg/dL (desirable)
    "triglycerides":        (0,    150),    # mg/dL
    "hdl":                  (40,   60),     # mg/dL
    "ldl":                  (0,    100),    # mg/dL
    "vldl":                 (5,    30),     # mg/dL

    # Liver
    "alt":                  (7,    56),     # U/L
    "ast":                  (10,   40),     # U/L
    "alkaline_phosphatase": (44,   147),    # U/L
    "bilirubin":            (0.1,  1.2),    # mg/dL
    "direct_bilirubin":     (0.0,  0.3),    # mg/dL
    "indirect_bilirubin":   (0.2,  0.8),    # mg/dL
    "total_protein":        (6.0,  8.3),    # g/dL
    "albumin":              (3.5,  5.2),    # g/dL
    "globulin":             (2.0,  3.5),    # g/dL

    # Thyroid
    "tsh":                  (0.4,  4.0),    # mIU/L
    "t3":                   (0.8,  2.0),    # ng/mL
    "t4":                   (5.1,  14.1),   # µg/dL
    "free_t3":              (2.0,  4.4),    # pg/mL
    "free_t4":              (0.93, 1.7),    # ng/dL

    # Vitamins & Markers
    "vitamin_d":            (30,   100),    # ng/mL
    "vitamin_b12":          (200,  900),    # pg/mL
    "crp":                  (0.0,  3.0),    # mg/L
}


def canonicalise_parameter_name(raw_name: str) -> str:
    """Normalise a lab test name to a canonical feature key."""
    import re
    # Remove punctuation like colons, asterisks, dots
    cleaned = re.sub(r"[:\*\.\,\_]+", " ", raw_name).strip().lower()
    cleaned = re.sub(r"\s+", " ", cleaned)

    if cleaned in _ALIAS_MAP:
        return _ALIAS_MAP[cleaned]

    # Partial match aliases (e.g. "Total Leucocyte Count (TLC)" -> match "leucocyte count")
    for alias, canon in _ALIAS_MAP.items():
        if alias in cleaned:
            return canon

    return cleaned.replace(" ", "_")


def classify_parameter(
    name: str,
    value: float,
    unit: str = "",
    ref_min: Optional[float] = None,
    ref_max: Optional[float] = None,
) -> dict:
    """
    Given a canonical parameter name and its numeric value,
    return a parameter dict with clinical status and reference range.
    Uses extracted document reference range if provided; otherwise falls back to standard tables.
    """
    canon = canonicalise_parameter_name(name)

    # Use explicit document ref range if available, otherwise lookup table
    if ref_min is None or ref_max is None:
        ref = REFERENCE_RANGES.get(canon)
        if ref is not None:
            ref_min, ref_max = ref

    if ref_min is None and ref_max is None:
        return {
            "name": name, "value": value, "unit": unit,
            "refMin": None, "refMax": None, "status": "normal",
        }

    # Auto unit scaling for counts reported in absolute numbers vs. thousands
    val_to_compare = value
    if canon == "wbc" and ref_max is not None and ref_max <= 25.0 and val_to_compare > 100.0:
        val_to_compare = val_to_compare / 1000.0
    elif canon == "platelets" and ref_max is not None and ref_max <= 1000.0 and val_to_compare > 1000.0:
        val_to_compare = val_to_compare / 1000.0

    # Handle one-sided ranges (e.g. < 100 or > 50)
    if ref_min is not None and val_to_compare < ref_min:
        deviation = (ref_min - val_to_compare) / max(ref_min, 1.0)
        status = "high" if deviation > 0.25 else "attention"
    elif ref_max is not None and val_to_compare > ref_max:
        deviation = (val_to_compare - ref_max) / max(ref_max, 1.0)
        status = "high" if deviation > 0.25 else "attention"
    else:
        status = "normal"

    return {
        "name": name,
        "value": value,
        "unit": unit,
        "refMin": ref_min,
        "refMax": ref_max,
        "status": status,
    }

