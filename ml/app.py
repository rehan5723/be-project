"""
SwasthaSetu ML Microservice
Flask-based Python service that provides medical ML inference
for the Node.js backend.

Routes:
  GET  /health          — Service health + model status
  POST /analyze         — Dispatch to report / imaging / dermatology
"""

import logging
import base64
import hmac
import hashlib
import os
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from flask import Flask, request, jsonify, current_app, g
from flask_cors import CORS
from dotenv import load_dotenv
from werkzeug.exceptions import BadRequest, HTTPException, RequestEntityTooLarge

load_dotenv()
from config import Config
from routes.health import health_bp
from routes.report import report_bp
from routes.imaging import imaging_bp
from routes.dermatology import dermatology_bp
from service_errors import ProcessingTimeoutError, ServiceRequestError
from upload_validation import validate_file_payload

# ── Logging ──────────────────────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(name)s  %(message)s",
)
logger = logging.getLogger("ml-service")

# ── App factory ──────────────────────────────────────────────────────────────

def create_app(config: Config | None = None) -> Flask:
    app = Flask(__name__)
    service_config = config or Config()
    app.config.from_object(service_config)
    if os.getenv("NODE_ENV") == "production" or os.getenv("ML_ENVIRONMENT") == "production":
        if not app.config.get("API_KEY"):
            raise RuntimeError("ML_API_KEY is required in production.")
    if int(app.config.get("MAX_CONCURRENT_REQUESTS", 2)) < 1:
        raise ValueError("ML_MAX_CONCURRENT_REQUESTS must be at least 1.")
    for key in ("MAX_UPLOAD_BYTES", "MAX_PDF_PAGES", "MAX_IMAGE_PIXELS"):
        if int(app.config.get(key, 1)) < 1:
            raise ValueError(f"{key} must be a positive integer.")
    for key in ("OCR_TIMEOUT_SECONDS", "PROCESSING_BUDGET_SECONDS"):
        if float(app.config.get(key, 1)) <= 0:
            raise ValueError(f"{key} must be greater than zero.")
    app.config["MAX_CONTENT_LENGTH"] = int(app.config["MAX_UPLOAD_BYTES"] * 4 / 3) + 65_536
    app.config["ML_CONFIG"] = service_config
    app.config["SERVICE_STARTED_AT"] = datetime.now(timezone.utc).isoformat()
    app.config["SERVICE_START_MONOTONIC"] = time.monotonic()
    app.config["SERVICE_STARTUP_ID"] = uuid.uuid4().hex
    app.config["SERVICE_BUILD_ID"] = app.config.get("BUILD_ID") or _source_build_id()
    app.config["SERVICE_VERSION"] = app.config.get("SERVICE_VERSION", "1.0.0")
    request_slots = threading.BoundedSemaphore(int(app.config["MAX_CONCURRENT_REQUESTS"]))
    CORS(app, resources={r"/*": {"origins": list(app.config.get("CORS_ORIGINS", ()))}})

    @app.before_request
    def authenticate_ml_request():
        if request.endpoint == "health.internal_health":
            expected_key = current_app.config.get("HEALTH_API_KEY") or current_app.config.get("API_KEY")
            if not expected_key or not _valid_bearer_key(expected_key):
                return jsonify({"error": "Authentication is required."}), 401
            return None
        if request.endpoint != "analyze":
            return None
        expected_key = current_app.config.get('API_KEY')
        if expected_key and not _valid_bearer_key(expected_key):
            return jsonify({"error": "Authentication is required."}), 401
        if not request_slots.acquire(blocking=False):
            return jsonify({"code": "ML_BUSY", "error": "The analysis service is busy. Try again shortly."}), 503
        g.ml_request_slot_acquired = True
        g.ml_processing_deadline = time.monotonic() + float(current_app.config["PROCESSING_BUDGET_SECONDS"])
        return None

    @app.teardown_request
    def release_request_slot(_error=None):
        if getattr(g, "ml_request_slot_acquired", False):
            g.ml_request_slot_acquired = False
            request_slots.release()

    # Register blueprints
    app.register_blueprint(health_bp)
    app.register_blueprint(report_bp)
    app.register_blueprint(imaging_bp)
    app.register_blueprint(dermatology_bp)

    # ── Main dispatch route ───────────────────────────────────────────────────
    @app.route("/analyze", methods=["POST"])
    def analyze():
        """
        Single dispatch endpoint called by the Node.js backend.
        Body: { task, file?, modality?, method?, symptoms? }
        """
        if not request.is_json:
            return jsonify({"code": "REQUEST_CONTENT_TYPE_INVALID", "error": "Send a JSON analysis request."}), 415
        try:
            data = request.get_json(silent=False)
        except BadRequest:
            return jsonify({"code": "REQUEST_INVALID", "error": "The analysis request is invalid."}), 400
        if not isinstance(data, dict):
            return jsonify({"code": "REQUEST_INVALID", "error": "The analysis request must be a JSON object."}), 400
        if data.get("task") == "brain_mri":
            upload = data.get("file")
            if isinstance(upload, dict) and upload.get("mimeType") not in ("image/jpeg", "image/png"):
                raise ServiceRequestError(415, "UPLOAD_UNSUPPORTED_TYPE", "Upload a JPEG or PNG brain MRI slice.")
        validate_file_payload(data.get("file"), current_app.config)
        _check_processing_budget()
        task = data.get("task", "")

        import time
        t0 = time.time()
        logger.info("Received task=%s", task)

        if task == "medical_report":
            from routes.report import ReportTextUnreadableError, run_report_analysis
            try:
                result = run_report_analysis(data)
            except ReportTextUnreadableError as exc:
                logger.warning("Report extraction failed: %s", exc)
                return jsonify({
                    "code": "REPORT_TEXT_UNREADABLE",
                    "error": str(exc),
                }), 422
        elif task == "brain_mri":
            _require_verified_image(data, "brain_mri", "mri")
            from routes.mri import run_mri_analysis
            result = run_mri_analysis(data, current_app.config["ML_CONFIG"])
        elif task in ("medical_imaging", "imaging", "xray"):
            requested_modality = data.get("modality", "xray")
            if not (isinstance(requested_modality, str) and requested_modality.strip().lower() == "mri"):
                _require_verified_image(data, "medical_imaging", "xray")
            from routes.imaging import run_imaging_analysis
            result = run_imaging_analysis(data)
        elif task == "dermatology":
            method = data.get("method", "image")
            if method == "image":
                _require_verified_image(data, "dermatology", "dermatology")
            elif method != "symptoms":
                raise ServiceRequestError(400, "ANALYSIS_METHOD_INVALID", "Choose image analysis or symptom analysis.")
            from routes.dermatology import run_dermatology_analysis
            result = run_dermatology_analysis(data)
        else:
            return jsonify({"error": f"Unknown task: '{task}'"}), 400

        _check_processing_budget()
        elapsed_ms = round((time.time() - t0) * 1000, 1)

        if result is None:
            # Model not ready — tell Node.js to fall back to Groq
            logger.warning("Task %s returned None after %.1f ms — signalling fallback", task, elapsed_ms)
            return jsonify({"error": "model_not_ready"}), 503

        result["latencyMs"] = elapsed_ms
        logger.info(
            "Task %s finished in %.1f ms | urgency=%s | confidence=%s",
            task, elapsed_ms, result.get("urgencyLevel"), result.get("mlConfidence")
        )
        return jsonify(result), 200

    @app.errorhandler(ServiceRequestError)
    def handle_service_request_error(error):
        return jsonify({"code": error.code, "error": error.public_message}), error.status_code

    @app.errorhandler(RequestEntityTooLarge)
    def handle_request_too_large(_error):
        return jsonify({"code": "UPLOAD_TOO_LARGE", "error": "The request exceeds the configured size limit."}), 413

    @app.errorhandler(HTTPException)
    def handle_http_exception(error):
        return jsonify({"code": "REQUEST_INVALID", "error": error.description}), error.code or 400

    @app.errorhandler(Exception)
    def handle_exception(_exc):
        logger.exception("Unhandled exception while processing an analysis request.")
        return jsonify({"error": "Internal ML service error"}), 500

    # Verify the checkpoint before the first health probe, outside the
    # analysis deadline. The registry caches only a validated model bundle.
    if service_config.MRI_ENABLED and service_config.model_ready("brain_mri"):
        from models.registry import get_mri_model
        started = time.monotonic()
        ready = get_mri_model(service_config) is not None
        logger.info("[brain_mri] startup model ready=%s elapsed=%.1fms",
                    ready, (time.monotonic() - started) * 1000)
    return app


def _valid_bearer_key(expected_key: str) -> bool:
    authorization = request.headers.get("Authorization", "")
    supplied_key = authorization[7:].strip() if authorization.lower().startswith("bearer ") else ""
    return bool(supplied_key) and hmac.compare_digest(supplied_key, expected_key)


def _require_verified_image(data: dict, task: str, modality: str) -> None:
    """Require an image verification attestation from the trusted Node backend."""
    file_payload = data.get("file")
    if not isinstance(file_payload, dict):
        raise ServiceRequestError(400, "UPLOAD_REQUIRED", "An image file is required for image analysis.")

    api_key = current_app.config.get("API_KEY")
    if not isinstance(api_key, str) or not api_key:
        raise ServiceRequestError(
            503,
            "IMAGE_TYPE_VERIFICATION_UNAVAILABLE",
            "Image type verification is unavailable because the trusted service key is not configured.",
        )

    attestation = data.get("modalityVerification")
    if not isinstance(attestation, dict) or attestation.get("modality") != modality:
        raise ServiceRequestError(
            422,
            "IMAGE_TYPE_UNVERIFIED",
            "The image type has not been verified. Submit image analysis through the SwasthaSetu backend.",
        )

    content = base64.b64decode(file_payload["contentBase64"], validate=True)
    sha256 = hashlib.sha256(content).hexdigest()
    supplied_sha256 = attestation.get("sha256")
    supplied_signature = attestation.get("signature")
    if any(
        not isinstance(value, str)
        or len(value) != 64
        or any(character not in "0123456789abcdef" for character in value)
        for value in (supplied_sha256, supplied_signature)
    ):
        raise ServiceRequestError(
            422,
            "IMAGE_TYPE_UNVERIFIED",
            "The image type verification is invalid or does not match the uploaded image.",
        )
    if task == "brain_mri":
        anatomy = attestation.get("anatomy")
        if anatomy != "brain":
            raise ServiceRequestError(422, "BRAIN_MRI_UNVERIFIED", "A verified brain MRI is required.")
        message = f"{task}\n{modality}\n{anatomy}\n{sha256}".encode("utf-8")
    else:
        message = f"{task}\n{modality}\n{sha256}".encode("utf-8")
    expected_signature = hmac.new(api_key.encode("utf-8"), message, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(supplied_sha256, sha256) or not hmac.compare_digest(supplied_signature, expected_signature):
        raise ServiceRequestError(
            422,
            "IMAGE_TYPE_UNVERIFIED",
            "The image type verification is invalid or does not match the uploaded image.",
        )


def _source_build_id() -> str:
    digest = hashlib.sha256()
    source_root = Path(__file__).parent
    runtime_sources = [
        source_root / name
        for name in ("app.py", "config.py", "service_errors.py", "upload_validation.py")
    ]
    for directory in ("routes", "models", "utils"):
        runtime_sources.extend((source_root / directory).glob("*.py"))
    for source_path in sorted(runtime_sources):
        try:
            digest.update(source_path.relative_to(source_root).as_posix().encode("utf-8"))
            digest.update(source_path.read_bytes())
        except OSError:
            continue
    return digest.hexdigest()[:16]


def _check_processing_budget() -> float:
    deadline = getattr(g, "ml_processing_deadline", None)
    if deadline is None:
        return 0.0
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise ProcessingTimeoutError()
    return remaining


# ── Entrypoint ────────────────────────────────────────────────────────────────

app = create_app()

# Pay the cold PyTorch/torchvision import and checkpoint cost once per serving
# process, outside the request deadline. Skip the development reloader parent.
if Config.DERM_MODEL_PATH.is_file() and (
    not Config.DEBUG or os.environ.get("WERKZEUG_RUN_MAIN") == "true"
):
    from models.registry import get_dermatology_model
    started = time.monotonic()
    ready = get_dermatology_model(app.config["ML_CONFIG"]) is not None
    logger.info("[dermatology] startup model ready=%s elapsed=%.1fms",
                ready, (time.monotonic() - started) * 1000)

if __name__ == "__main__":
    cfg = Config()
    if os.getenv("NODE_ENV") == "production" or os.getenv("ML_ENVIRONMENT") == "production":
        raise RuntimeError("Use the configured production WSGI server instead of python app.py.")
    logger.info("Starting SwasthaSetu ML service on %s:%s", cfg.HOST, cfg.PORT)
    app.run(host=cfg.HOST, port=cfg.PORT, debug=cfg.DEBUG, threaded=True)
