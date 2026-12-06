"""
models/registry.py
──────────────────
Lazy model registry — models are loaded from disk on first use
and cached in memory. Returns None for models not yet trained.
"""

import logging
from pathlib import Path
from typing import Any, Dict, Optional

logger = logging.getLogger(__name__)

_cache: Dict[str, Any] = {}


def _load_sklearn_model(path: Path) -> Optional[Any]:
    """Load a scikit-learn model saved with joblib."""
    try:
        import joblib
        model = joblib.load(path)
        logger.info("Loaded sklearn model from %s", path)
        return model
    except Exception as exc:
        logger.error("Failed to load sklearn model from %s: %s", path, exc)
        return None


def _load_torch_model(path: Path, model_factory, device: str = "cpu") -> Optional[Any]:
    """
    Load a PyTorch model.

    Args:
        path:          Path to the .pth state-dict file.
        model_factory: Callable() → nn.Module (un-initialised architecture)
        device:        'cpu' or 'cuda'
    """
    try:
        import torch
        model = model_factory()
        state = torch.load(path, map_location=device)
        model.load_state_dict(state)
        model.eval()
        logger.info("Loaded torch model from %s", path)
        return model
    except Exception as exc:
        logger.error("Failed to load torch model from %s: %s", path, exc)
        return None


# ── Public API ────────────────────────────────────────────────────────────────

def get_report_model(config) -> Optional[Any]:
    """Return the cached blood-test sklearn classifier, loading if needed."""
    key = "report"
    if key not in _cache:
        if not config.model_ready(key):
            logger.info("Report model not found at %s — returning None", config.REPORT_MODEL_PATH)
            return None
        _cache[key] = _load_sklearn_model(config.REPORT_MODEL_PATH)
    return _cache.get(key)


def get_imaging_model(config) -> Optional[Any]:
    """Return the cached EfficientNet X-ray model, loading if needed."""
    key = "imaging"
    if key not in _cache:
        if not config.model_ready(key):
            logger.info("Imaging model not found at %s — returning None", config.IMAGING_MODEL_PATH)
            return None
        from models.architectures import build_efficientnet
        _cache[key] = _load_torch_model(
            config.IMAGING_MODEL_PATH,
            lambda: build_efficientnet(num_classes=len(config.XRAY_LABELS)),
            device=config.DEVICE,
        )
    return _cache.get(key)


def get_dermatology_model(config) -> Optional[Any]:
    """Return the cached ResNet skin-classification model, loading if needed."""
    key = "dermatology"
    if key not in _cache:
        if not config.model_ready(key):
            logger.info("Dermatology model not found at %s — returning None", config.DERM_MODEL_PATH)
            return None
        from models.architectures import build_resnet
        _cache[key] = _load_torch_model(
            config.DERM_MODEL_PATH,
            lambda: build_resnet(num_classes=len(config.DERM_LABELS)),
            device=config.DEVICE,
        )
    return _cache.get(key)


def model_status(config) -> Dict[str, str]:
    """Return a dict of model_name → 'ready' | 'not_trained'."""
    return {
        "report":      "ready" if config.model_ready("report")      else "not_trained",
        "imaging":     "ready" if config.model_ready("imaging")      else "not_trained",
        "dermatology": "ready" if config.model_ready("dermatology")  else "not_trained",
    }


def clear_cache():
    """Evict all cached models (useful for testing)."""
    _cache.clear()
