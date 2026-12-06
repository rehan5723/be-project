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
    DEBUG: bool = os.getenv("ML_DEBUG", "false").lower() == "true"

    # ── Security ──────────────────────────────────────────────────────────────
    # If set, the Node.js backend must include Authorization: Bearer <key>
    API_KEY: str | None = os.getenv("ML_API_KEY")

    # ── Model weights ─────────────────────────────────────────────────────────
    SAVED_MODELS_DIR: Path = SAVED_MODELS_DIR

    # Sub-paths for each model weight file
    REPORT_MODEL_PATH: Path = SAVED_MODELS_DIR / "report_classifier.pkl"
    IMAGING_MODEL_PATH: Path = SAVED_MODELS_DIR / "xray_efficientnet.pth"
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
        paths = {
            "report": self.REPORT_MODEL_PATH,
            "imaging": self.IMAGING_MODEL_PATH,
            "dermatology": self.DERM_MODEL_PATH,
        }
        return paths.get(name, Path("/nonexistent")).exists()
