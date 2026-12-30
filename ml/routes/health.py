import json
import os
import time

from flask import Blueprint, current_app, jsonify
from config import Config
from models.registry import model_status

health_bp = Blueprint("health", __name__)
_cfg = Config()


def _model_metadata(config):
    metadata = {}
    for name, filename in (
        ("imaging", "xray_efficientnet_meta.json"),
        ("dermatology", "derm_resnet_meta.json"),
    ):
        file_path = config.SAVED_MODELS_DIR / filename
        if file_path.exists():
            try:
                with open(file_path, encoding="utf-8") as source:
                    metadata[name] = json.load(source)
            except (OSError, json.JSONDecodeError):
                continue
    return metadata


@health_bp.route("/health", methods=["GET"])
@health_bp.route("/ml/status", methods=["GET"])
def health():
    status = model_status(_cfg)
    return jsonify({
        "status": "ok",
        "service": "SwasthaSetu ML Microservice",
        "models": status,
        "report_analysis": "deterministic",
        "fully_operational": all(value == "ready" for value in status.values()),
    }), 200


@health_bp.route("/internal/health", methods=["GET"])
def internal_health():
    config = current_app.config["ML_CONFIG"]
    status = model_status(config)
    return jsonify({
        "status": "ok",
        "service": "SwasthaSetu ML Microservice",
        "version": current_app.config["SERVICE_VERSION"],
        "build_id": current_app.config["SERVICE_BUILD_ID"],
        "startup_id": current_app.config["SERVICE_STARTUP_ID"],
        "started_at": current_app.config["SERVICE_STARTED_AT"],
        "uptime_seconds": round(time.monotonic() - current_app.config["SERVICE_START_MONOTONIC"], 1),
        "process_id": os.getpid(),
        "models": status,
        "report_analysis": "deterministic",
        "metadata": _model_metadata(config),
        "inference_device": config.DEVICE,
        "fully_operational": all(value == "ready" for value in status.values()),
    }), 200
