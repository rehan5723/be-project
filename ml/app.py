"""
SwasthaSetu ML Microservice
Flask-based Python service that provides medical ML inference
for the Node.js backend.

Routes:
  GET  /health          — Service health + model status
  POST /analyze         — Dispatch to report / imaging / dermatology
"""

import logging
from flask import Flask, request, jsonify
from flask_cors import CORS

from config import Config
from routes.health import health_bp
from routes.report import report_bp
from routes.imaging import imaging_bp
from routes.dermatology import dermatology_bp

# ── Logging ──────────────────────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(name)s  %(message)s",
)
logger = logging.getLogger("ml-service")

# ── App factory ──────────────────────────────────────────────────────────────

def create_app(config: Config | None = None) -> Flask:
    app = Flask(__name__)
    app.config.from_object(config or Config())
    CORS(app)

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
        data = request.get_json(force=True, silent=True) or {}
        task = data.get("task", "")

        import time
        t0 = time.time()
        logger.info("Received task=%s", task)

        if task == "medical_report":
            from routes.report import run_report_analysis
            result = run_report_analysis(data)
        elif task in ("medical_imaging", "imaging", "xray"):
            from routes.imaging import run_imaging_analysis
            result = run_imaging_analysis(data)
        elif task == "dermatology":
            from routes.dermatology import run_dermatology_analysis
            result = run_dermatology_analysis(data)
        else:
            return jsonify({"error": f"Unknown task: '{task}'"}), 400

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

    @app.errorhandler(Exception)
    def handle_exception(exc):
        logger.exception("Unhandled exception: %s", exc)
        return jsonify({"error": "Internal ML service error", "detail": str(exc)}), 500

    return app


# ── Entrypoint ────────────────────────────────────────────────────────────────

app = create_app()

if __name__ == "__main__":
    cfg = Config()
    logger.info("Starting SwasthaSetu ML service on port %s", cfg.PORT)
    app.run(host="0.0.0.0", port=cfg.PORT, debug=cfg.DEBUG)
