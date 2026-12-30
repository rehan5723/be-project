"""
utils/preprocessing.py
─────────────────────
Shared image and document preprocessing utilities used by all ML routes.
"""

import base64
import io
import logging
import os
import shutil
import time
from pathlib import Path
from typing import Optional, Tuple

import numpy as np
from utils.lab_values import compare_limits, comparison_identity, comparison_scales, inconsistent_platelet_scale
from service_errors import ServiceRequestError, ProcessingTimeoutError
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

    except Exception:
        logger.warning("decode_image failed.")
        return None, None


def image_to_tensor(pil_img: Image.Image, target_size: int = 224):
    """
    Convert a PIL RGB image to a normalised PyTorch tensor.
    Returns a (1, 3, H, W) tensor ready for model inference.

    Lazy-imports torch/torchvision so the rest of the service can start
    even if PyTorch is not installed yet.
    """
    try:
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


# ── OCR & Document helpers ──────────────────────────────────────────────────

def configure_tesseract() -> bool:
    """Resolve the executable before the first OCR call, including Windows service launches."""
    if pytesseract is None:
        return False

    configured = os.getenv("TESSERACT_CMD")
    executable = shutil.which(configured or "tesseract")
    if not executable and not configured and os.name == "nt":
        # Packaged launchers can redirect LOCALAPPDATA and omit the user's PATH.
        local = Path.home() / "AppData" / "Local"
        candidates = [
            Path(os.environ.get("LOCALAPPDATA") or local) / "Programs",
            local / "Programs",
            Path(os.environ.get("ProgramFiles") or r"C:\Program Files"),
            Path(os.environ.get("ProgramFiles(x86)") or r"C:\Program Files (x86)"),
        ]
        for directory in candidates:
            binary = directory / "Tesseract-OCR" / "tesseract.exe"
            if binary.is_file():
                executable = str(binary)
                break

    if not executable:
        return False
    pytesseract.pytesseract.tesseract_cmd = executable
    return True


def run_image_ocr(
    pil_img: Image.Image, timeout_seconds: float | None = None, *, coordinates: bool = False,
    single_line: bool = False,
) -> str | dict:
    """Use the same executable and error handling for tabular and plain-text OCR."""
    if not configure_tesseract():
        logger.error("[report] Tesseract unavailable; check TESSERACT_CMD and PATH.")
        raise ServiceRequestError(503, "OCR_UNAVAILABLE", "Report OCR is unavailable.")

    try:
        if coordinates:
            return pytesseract.image_to_data(
                pil_img, output_type=pytesseract.Output.DICT, timeout=timeout_seconds,
                config="--psm 7" if single_line else ""
            )
        return pytesseract.image_to_string(pil_img, timeout=timeout_seconds).strip()
    except (RuntimeError, OSError) as exc:
        if isinstance(exc, RuntimeError) and "timeout" in str(exc).casefold():
            raise ProcessingTimeoutError() from exc
        logger.error("[report] OCR failed (%s); check Tesseract, language data and temp access.", type(exc).__name__)
        raise ServiceRequestError(503, "OCR_UNAVAILABLE", "Report OCR is unavailable.") from exc


def decode_pdf_ocr(doc, timeout_seconds: float | None = None) -> str:
    """Retry sparse PDFs as plain text within the remaining processing budget."""
    pages = []
    deadline = time.monotonic() + timeout_seconds if timeout_seconds is not None else None
    for page in doc:
        pix = page.get_pixmap(dpi=200, alpha=False)
        with Image.open(io.BytesIO(pix.tobytes("png"))) as image:
            remaining = deadline - time.monotonic() if deadline is not None else None
            if remaining is not None and remaining <= 0:
                raise ProcessingTimeoutError()
            text = run_image_ocr(image, timeout_seconds=remaining)
            if text:
                pages.append(text)
    return "\n".join(pages)


def decode_pdf_text(
    file_payload: dict,
    max_chars: int = 12_000,
    ocr_timeout_seconds: float | None = None,
) -> str:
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
        with fitz.open(stream=pdf_bytes, filetype="pdf") as doc:
            full_text = "\n".join(page.get_text() for page in doc).strip()
            if len(full_text) < 150:
                logger.info("[preprocessing] PDF text sparse (%d chars) - running OCR fallback", len(full_text))
                ocr_text = decode_pdf_ocr(doc, timeout_seconds=ocr_timeout_seconds)
                full_text = (full_text + "\n" + ocr_text).strip()
            return full_text[:max_chars]

    except ImportError:
        logger.warning("PyMuPDF not installed — PDF text extraction unavailable")
        return ""
    except ServiceRequestError:
        raise
    except Exception:
        logger.warning("decode_pdf_text failed.")
        return ""


# ── Comprehensive Lab Parameter Reference & Aliases ───────────────────────────

# Known lab test name aliases → canonical feature name
_ALIAS_MAP = {
    # CBC / Hemogram
    "mpv": "mpv", "mean platelet volume": "mpv", "mean platelet vol": "mpv",
    "pdw": "pdw", "platelet distribution width": "pdw",
    "red blood cell count": "rbc", "red cell count": "rbc", "erythrocyte count": "rbc",
    "white blood cell count": "wbc", "white cell count": "wbc", "leucocytes": "wbc",
    "leucocyte count": "wbc", "leukocyte count": "wbc", "total wbc": "wbc",
    "haematocrit": "hematocrit", "mean cell volume": "mcv",
    "mean corpuscular haemoglobin concentration": "mchc", "mean cell haemoglobin concentration": "mchc",
    "mean cell hemoglobin concentration": "mchc", "mean cell hemoglobin": "mch",
    "mean corpuscular haemoglobin": "mch", "mean cell haemoglobin": "mch",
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
    "rdw": "rdw", "rdw-cv": "rdw", "rdw cv": "rdw", "rdw-sd": "rdw_sd", "rdw sd": "rdw_sd",
    "red cell distribution width": "rdw",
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


def normalize_lab_name(raw_name: str) -> str:
    import re
    name = re.sub(r"\b(?:[a-z]\.\s*)+[a-z]\.?(?![a-z])", lambda m: re.sub(r"[.\s]", "", m[0]),
                  raw_name.casefold())
    return re.sub(r"[:*.,_()\s]+", " ", name).strip()


def canonicalise_parameter_name(raw_name: str) -> str:
    """Normalise a lab test name to a canonical feature key."""
    import re
    cleaned = normalize_lab_name(raw_name)

    if cleaned in _ALIAS_MAP:
        return _ALIAS_MAP[cleaned]

    # Partial match aliases (e.g. "Total Leucocyte Count (TLC)" -> match "leucocyte count")
    for alias in sorted(_ALIAS_MAP, key=len, reverse=True):
        if re.search(r"(?<!\w)" + re.escape(alias) + r"(?!\w)", cleaned):
            return _ALIAS_MAP[alias]

    return cleaned.replace(" ", "_")


def classify_parameter(
    name: str,
    value: float,
    unit: str = "",
    ref_min: Optional[float] = None,
    ref_max: Optional[float] = None,
    *,
    value_operator: str = "=",
    ref_min_operator: str = "≥",
    ref_max_operator: str = "≤",
    reference_unit: Optional[str] = None,
) -> dict:
    """Compare a measurement to its printed interval without changing the report units."""
    if reference_unit is None:
        reference_unit = unit
    canonical = comparison_identity(canonicalise_parameter_name(name), name, unit)
    scales = comparison_scales(canonical, unit, reference_unit)
    status = compare_limits(value, value_operator, ref_min, ref_max, ref_min_operator, ref_max_operator, scales)
    scale_conflict = (canonical == "platelets" and status in ("low", "high", "normal")
                      and inconsistent_platelet_scale(value, ref_min, ref_max, scales))
    has_range = ref_min is not None or ref_max is not None
    if ref_min is not None and ref_max is not None and ref_min > ref_max:
        has_range = False
    reason = None
    if scale_conflict:
        reason = "PLATELET_SCALE_CONFLICT"
    elif status == "unable_to_interpret":
        if ref_min is None and ref_max is None:
            reason = "MISSING_REFERENCE_RANGE"
        elif not has_range or (ref_min == ref_max and (ref_min_operator == ">" or ref_max_operator == "<")):
            reason = "INVALID_REFERENCE_RANGE"
        elif not unit or not reference_unit:
            reason = "MISSING_UNIT"
        elif not scales:
            reason = "INCOMPATIBLE_OR_UNSUPPORTED_UNIT"
        elif value_operator in ("<", "<=", "≤", ">", ">=", "≥"):
            reason = "INDETERMINATE_COMPARATOR"
        else:
            reason = "INVALID_MEASUREMENT"
    return {
        "reasonCode": reason,
        "comparisonMethod": "printed_interval_v1" if has_range else None,
        "name": name, "value": value, "unit": unit, "valueOperator": value_operator,
        "refMin": ref_min, "refMax": ref_max, "referenceUnit": reference_unit,
        "refMinOperator": ref_min_operator if ref_min is not None else None,
        "refMaxOperator": ref_max_operator if ref_max is not None else None,
        "referenceSource": "laboratory_report" if has_range else None,
        "status": "unable_to_interpret" if scale_conflict else status,
        **({"unitScaleConflict": True} if scale_conflict else {}),
    }
