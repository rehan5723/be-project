"""
models/registry.py
──────────────────
Lazy model registry — models are loaded from disk on first use
and cached in memory. Returns None for models not yet trained.
"""

import json
import logging
from threading import Lock
from pathlib import Path
from typing import Any, Dict, Optional

logger = logging.getLogger(__name__)

_cache: Dict[str, Any] = {}
_mri_lock = Lock()
_dermatology_lock = Lock()


def _load_sklearn_model(path: Path) -> Optional[Any]:
    """Load a scikit-learn model saved with joblib."""
    try:
        import joblib
        model = joblib.load(path)
        # Keep inference single-process on restricted Windows hosts, including
        # the forests nested inside calibrated folds of the synthetic pipeline.
        calibrated_model = getattr(model, "named_steps", {}).get("model", model)
        if hasattr(calibrated_model, "calibrated_classifiers_"):
            for calibrated in calibrated_model.calibrated_classifiers_:
                estimator = getattr(calibrated, "estimator", None)
                if estimator is not None:
                    if hasattr(estimator, "n_jobs"):
                        estimator.n_jobs = 1
                    fitted = getattr(estimator, "named_estimators_", {})
                    for fitted_estimator in fitted.values():
                        if hasattr(fitted_estimator, "n_jobs"):
                            fitted_estimator.n_jobs = 1
        # Avoid joblib worker creation during inference. The serialized pipeline
        # uses RandomForestClassifier(n_jobs=-1), which can fail to create its
        # Windows worker pipe in restricted runtimes. This only changes the
        # in-memory execution setting; learned parameters and the pickle stay intact.
        if hasattr(model, "set_params"):
            try:
                model.set_params(model__n_jobs=1, model__estimator__n_jobs=1, model__estimator__rf__n_jobs=1)
            except (ValueError, TypeError):
                logger.debug("Loaded sklearn model has no model__n_jobs parameter")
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
    if _cache.get(key) is None:
        if not config.model_ready(key):
            logger.info("Report model not found at %s — returning None", config.REPORT_MODEL_PATH)
            return None
        _cache[key] = _load_sklearn_model(config.REPORT_MODEL_PATH)
    return _cache.get(key)


def get_imaging_model(config) -> Optional[Any]:
    """Return the cached EfficientNet X-ray model, loading if needed."""
    key = "imaging"
    if _cache.get(key) is None:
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


def _mri_labels(metadata, config):
    from utils.preprocessing import IMAGENET_MEAN, IMAGENET_STD

    classes = ["glioma", "meningioma", "pituitary", "noTumour"]
    prep = metadata.get("preprocessing", {})
    if (metadata.get("architecture") != "torchvision.models.efficientnet_b0"
            or metadata.get("classifier") != "Dropout(0.2), Linear(1280,4)"
            or metadata.get("dataset") != "briscdataset/brisc2025"
            or metadata.get("dataset_version") != 6
            or prep.get("dataset") != metadata["dataset"] or prep.get("version") != 6
            or metadata.get("classes") != classes or prep.get("classes") != classes):
        raise ValueError("Unexpected MRI architecture, dataset or class order")
    if (prep.get("size") != [224, 224] or prep.get("mode") != "L" or prep.get("format") != "PNG"
            or prep.get("offline") != ["EXIF transpose", "PIL convert L", "contain Lanczos",
                                      "center on black, odd extra bottom/right"]
            or prep.get("loader") != dict(channels="repeat L three times", scale="float32 / 255",
                                         mean=IMAGENET_MEAN, std=IMAGENET_STD, augmentation=None)):
        raise ValueError("Incompatible brain MRI preprocessing")
    return config.MRI_LABELS


def get_mri_model(config):
    """Load the dedicated state dict and its matching class order together."""
    key = "brain_mri"
    with _mri_lock:
        try:
            if not config.model_ready(key):
                _cache.pop(key, None)
                return None
            weights, meta = config.MRI_MODEL_PATH, config.MRI_META_PATH
            version = (weights, weights.stat().st_mtime_ns, meta, meta.stat().st_mtime_ns, config.DEVICE)
            cached = _cache.get(key)
            if cached and cached[0] == version:
                return cached[1]
            import hashlib
            metadata = json.loads(meta.read_text(encoding="utf-8"))
            labels = _mri_labels(metadata, config)
            expected = "5010e9fb6685cf8e3248a4fe446a5d4685796774d4c4f863cef30b2fb2e98149"
            if metadata.get("checkpoint_sha256") != expected or hashlib.sha256(weights.read_bytes()).hexdigest() != expected:
                raise ValueError("Unexpected MRI checkpoint")
            import torch
            from torchvision.models import efficientnet_b0

            state = torch.load(weights, weights_only=True, map_location="cpu")
            model = efficientnet_b0(weights=None, num_classes=len(labels))
            model.load_state_dict(state, strict=True)
            if any(not torch.isfinite(t).all() for t in model.state_dict().values() if t.is_floating_point()):
                raise ValueError("Non-finite MRI model parameters")
            bundle = (model.to(config.DEVICE).eval(), labels)
            _cache[key] = (version, bundle)
            return bundle
        except Exception:
            logger.exception("Could not load the dedicated brain MRI model and metadata")
            _cache[key] = None
            return None


def get_dermatology_model(config) -> Optional[Any]:
    """Return the cached ResNet skin-classification model, loading if needed."""
    key = "dermatology"
    if _cache.get(key) is not None:
        return _cache[key]
    with _dermatology_lock:
        if _cache.get(key) is not None:
            return _cache[key]
        if not config.model_ready(key):
            logger.info("Dermatology model not found at %s — returning None", config.DERM_MODEL_PATH)
            return None
        def build_checkpoint_model():
            from models.architectures import build_resnet
            return build_resnet(num_classes=len(config.DERM_LABELS), pretrained=False)

        _cache[key] = _load_torch_model(
            config.DERM_MODEL_PATH,
            build_checkpoint_model,
            device=config.DEVICE,
        )
    return _cache.get(key)


def model_status(config) -> Dict[str, str]:
    """Remember failed loads for health checks, but retry on the next analysis."""
    status = {}
    keys = ["imaging", "dermatology"]
    if config.MRI_ENABLED:
        keys.append("brain_mri")
    for key in keys:
        if not config.model_ready(key):
            status[key] = "not_trained"
        elif key in _cache and _cache[key] is None:
            status[key] = "load_failed"
        elif key == "brain_mri" and key not in _cache:
            status[key] = "unverified"
        else:
            status[key] = "ready"
    return status


def clear_cache():
    """Evict all cached models (useful for testing)."""
    _cache.clear()
