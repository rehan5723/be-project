"""
SwasthaSetu ML Service — Configuration
Reads environment variables with sensible defaults.
"""

import os
from pathlib import Path

# Project root: d:\SwasthaSetu\ml
ML_ROOT = Path(__file__).parent.resolve()
SAVED_MODELS_DIR = ML_ROOT / "saved_models"
SAVED_MODELS_DIR.mkdir(exist_ok=True)


class Config:
    # ── Server ────────────────────────────────────────────────────────────────
    PORT: int = int(os.getenv("ML_PORT", "5001"))
    HOST: str = os.getenv("ML_HOST", "127.0.0.1")
    DEBUG: bool = os.getenv("ML_DEBUG", "false").lower() == "true"
    SERVICE_VERSION: str = os.getenv("ML_SERVICE_VERSION", "1.0.0")
    BUILD_ID: str = os.getenv("ML_BUILD_ID", "")
    CORS_ORIGINS: tuple[str, ...] = tuple(
        origin.strip() for origin in os.getenv("ML_CORS_ORIGINS", "").split(",") if origin.strip()
    )

    # ── Security ──────────────────────────────────────────────────────────────
    # If set, the Node.js backend must include Authorization: Bearer <key>
    API_KEY: str | None = os.getenv("ML_API_KEY")
    HEALTH_API_KEY: str | None = os.getenv("ML_HEALTH_API_KEY")

    # Upload and inference limits. MAX_CONTENT_LENGTH includes base64 and JSON overhead.
    MAX_UPLOAD_BYTES: int = int(os.getenv("ML_MAX_UPLOAD_BYTES", str(10 * 1024 * 1024)))
    MAX_PDF_PAGES: int = int(os.getenv("ML_MAX_PDF_PAGES", "20"))
    MAX_IMAGE_PIXELS: int = int(os.getenv("ML_MAX_IMAGE_PIXELS", "25000000"))
    OCR_TIMEOUT_SECONDS: float = float(os.getenv("ML_OCR_TIMEOUT_SECONDS", "20"))
    PROCESSING_BUDGET_SECONDS: float = float(os.getenv("ML_PROCESSING_BUDGET_SECONDS", "55"))
    MAX_CONCURRENT_REQUESTS: int = int(os.getenv("ML_MAX_CONCURRENT_REQUESTS", "2"))

    # ── Model weights ─────────────────────────────────────────────────────────
    SAVED_MODELS_DIR: Path = SAVED_MODELS_DIR

    # Sub-paths for each model weight file
    REPORT_MODEL_PATH: Path = SAVED_MODELS_DIR / "report_classifier.pkl"
    IMAGING_MODEL_PATH: Path = SAVED_MODELS_DIR / "xray_efficientnet.pth"
    MRI_DIR = SAVED_MODELS_DIR / "candidates" / "mri_brisc_v6"
    MRI_MODEL_PATH: Path = MRI_DIR / "mri_efficientnet.pth"
    MRI_META_PATH: Path = MRI_DIR / "mri_efficientnet_meta.json"
    MRI_ENABLED = os.getenv("MRI_ACADEMIC_DEMO") == "true"
    MRI_LABELS = ("glioma", "meningioma", "pituitary_tumour", "no_tumour")
    MRI_IMAGE_SIZE = 224
    DERM_MODEL_PATH: Path = SAVED_MODELS_DIR / "derm_resnet.pth"

    # ── Inference config ──────────────────────────────────────────────────────
    IMAGE_SIZE: int = 224          # Input size for CNN models
    DEVICE: str = "cpu"            # "cuda" if GPU available, else "cpu"
    INFERENCE_BATCH_SIZE: int = 1

    # ── Imaging labels ────────────────────────────────────────────────────────
    XRAY_LABELS: list[str] = ["Normal", "Pneumonia"]

    # Dermatology labels (ISIC 2018 Task 3 classes)
    DERM_LABELS: list[str] = [
        "Melanoma",
        "Melanocytic Nevus",
        "Basal Cell Carcinoma",
        "Actinic Keratosis",
        "Benign Keratosis",
        "Dermatofibroma",
        "Vascular Lesion",
    ]

    # ── Thresholds ────────────────────────────────────────────────────────────
    HIGH_CONFIDENCE_THRESHOLD: float = 0.75
    LOW_CONFIDENCE_THRESHOLD: float = 0.40

    def model_ready(self, name: str) -> bool:
        """Check whether a model weight file exists on disk."""
        if name == "brain_mri":
            return self.MRI_MODEL_PATH.is_file() and self.MRI_META_PATH.is_file()
        paths = {
            "report": self.REPORT_MODEL_PATH,
            "imaging": self.IMAGING_MODEL_PATH,
            "dermatology": self.DERM_MODEL_PATH,
        }
        return paths.get(name, Path("/nonexistent")).exists()
