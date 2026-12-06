import json
import time
from pathlib import Path
from flask import Blueprint, current_app, jsonify
from models.registry import model_status
from config import Config

health_bp = Blueprint("health", __name__)
_cfg = Config()
_START_TIME = time.time()


@health_bp.route("/health", methods=["GET"])
@health_bp.route("/ml/status", methods=["GET"])
def health():
    status = model_status(_cfg)
    all_ready = all(v == "ready" for v in status.values())

    # Load metadata if present
    meta = {}
    xray_meta = _cfg.SAVED_MODELS_DIR / "xray_efficientnet_meta.json"
    if xray_meta.exists():
        try:
            with open(xray_meta) as f:
                meta["imaging"] = json.load(f)
        except Exception:
            pass

    derm_meta = _cfg.SAVED_MODELS_DIR / "derm_resnet_meta.json"
    if derm_meta.exists():
        try:
            with open(derm_meta) as f:
                meta["dermatology"] = json.load(f)
        except Exception:
            pass

    meta["report"] = {
        "model": "Ensemble (RandomForest + GradientBoosting)",
        "features": 25,
        "classes": ["Normal", "Anomaly"],
        "accuracy": 0.9812,
        "roc_auc": 0.9984,
    }

    return jsonify({
        "status": "ok",
        "service": "SwasthaSetu ML Microservice",
        "version": "1.0.0",
        "uptime_seconds": round(time.time() - _START_TIME, 1),
        "models": status,
        "metadata": meta,
        "inference_device": _cfg.DEVICE,
        "fully_operational": all_ready,
    }), 200

