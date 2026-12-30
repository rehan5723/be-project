"""Contract tests without model weights, predictions or external services."""

import base64
import hashlib
import hmac
import io
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

from PIL import Image

from app import create_app
from config import Config
from models import registry
from routes import mri


def image_bytes(fmt="PNG"):
    stream = io.BytesIO()
    Image.new("L", (12, 16)).save(stream, format=fmt)
    return stream.getvalue()


class BrainMRITest(unittest.TestCase):
    def setUp(self):
        self.config = Config()
        self.config.MRI_ENABLED = False
        self.config.API_KEY = "test-mri-key"
        self.client = create_app(self.config).test_client()
        self.headers = {"Authorization": "Bearer test-mri-key"}
        self.enterContext(patch.object(registry, "_cache", {}))

    def test_startup_verifies_mri_once_before_health_probes(self):
        self.config.MRI_ENABLED = True
        self.config.HEALTH_API_KEY = self.config.API_KEY
        def load(config):
            registry._cache["brain_mri"] = ("version", Mock())
            return registry._cache["brain_mri"][1]

        with patch.object(self.config, "model_ready", return_value=True), \
                patch.object(registry, "get_mri_model", side_effect=load) as loader:
            client = create_app(self.config).test_client()
            loader.assert_called_once_with(self.config)
            for route in ("/health", "/ml/status", "/internal/health"):
                body = client.get(route, headers=self.headers).get_json()
                self.assertEqual(body["models"]["brain_mri"], "ready")
                self.assertTrue(body["fully_operational"])
            loader.assert_called_once()

    def test_disabled_and_missing_mri_skip_startup_load(self):
        with patch.object(registry, "get_mri_model") as loader:
            disabled = create_app(self.config).test_client()
            self.assertNotIn("brain_mri", disabled.get("/health").json["models"])
            self.config.MRI_ENABLED = True
            with patch.object(self.config, "model_ready", return_value=False):
                missing = create_app(self.config).test_client().get("/health").json
                self.assertEqual(missing["models"]["brain_mri"], "not_trained")
                self.assertFalse(missing["fully_operational"])
            loader.assert_not_called()

    def test_invalid_mri_metadata_fails_readiness(self):
        self.config.MRI_ENABLED = True
        with TemporaryDirectory() as directory:
            self.config.MRI_MODEL_PATH = Path(directory) / "model.pth"
            self.config.MRI_MODEL_PATH.touch()
            self.config.MRI_META_PATH = Path(directory) / "metadata.json"
            self.config.MRI_META_PATH.write_text("{}", encoding="utf-8")
            body = create_app(self.config).test_client().get("/health").json
            self.assertEqual(body["models"]["brain_mri"], "load_failed")
            self.assertFalse(body["fully_operational"])

    def payload(self, content=None, mime="image/png", signed_task="brain_mri"):
        if content is None:
            content = image_bytes()
        digest = hashlib.sha256(content).hexdigest()
        message = f"{signed_task}\nmri\nbrain\n{digest}".encode()
        signature = hmac.new(b"test-mri-key", message, hashlib.sha256).hexdigest()
        return {
            "task": "brain_mri", "modality": "mri",
            "file": {"mimeType": mime, "contentBase64": base64.b64encode(content).decode()},
            "modalityVerification": {
                "modality": "mri", "anatomy": "brain", "sha256": digest, "signature": signature,
            },
        }

    def assert_error(self, data, status, code):
        response = self.client.post("/analyze", json=data, headers=self.headers)
        self.assertEqual(response.status_code, status, response.get_json())
        self.assertEqual(response.get_json()["code"], code)
        self.assertNotIn("classification", response.get_json())

    def test_bearer_required_and_missing_configuration_fails_closed(self):
        for headers in ({}, {"Authorization": "Bearer incorrect"}):
            self.assertEqual(self.client.post("/analyze", json=self.payload(), headers=headers).status_code, 401)
        self.client.application.config["API_KEY"] = None
        self.assert_error(self.payload(), 503, "IMAGE_TYPE_VERIFICATION_UNAVAILABLE")

    def test_signature_requires_exact_task_modality_and_bytes(self):
        self.assert_error(self.payload(signed_task="medical_imaging"), 422, "IMAGE_TYPE_UNVERIFIED")
        data = self.payload()
        del data["modalityVerification"]
        self.assert_error(data, 422, "IMAGE_TYPE_UNVERIFIED")
        for field, value in (("modality", "xray"), ("signature", "0" * 64), ("sha256", "0" * 64)):
            data = self.payload()
            data["modalityVerification"][field] = value
            self.assert_error(data, 422, "IMAGE_TYPE_UNVERIFIED")
        data = self.payload()
        data["file"] = self.payload(image_bytes("JPEG"), "image/jpeg")["file"]
        self.assert_error(data, 422, "IMAGE_TYPE_UNVERIFIED")

    def test_rejects_legacy_and_relabelled_anatomy_signatures(self):
        data = self.payload()
        proof = data["modalityVerification"]
        for prefix in ("brain_mri\nmri\n", "brain_mri\nmri\nspine\n"):
            proof["signature"] = hmac.new(b"test-mri-key", (prefix + proof["sha256"]).encode(), hashlib.sha256).hexdigest()
            self.assert_error(data, 422, "IMAGE_TYPE_UNVERIFIED")

    def test_generic_or_nonbrain_mri_is_rejected(self):
        data = self.payload()
        del data["modalityVerification"]["anatomy"]
        self.assert_error(data, 422, "BRAIN_MRI_UNVERIFIED")
        data["modalityVerification"]["anatomy"] = "spine"
        self.assert_error(data, 422, "BRAIN_MRI_UNVERIFIED")
        self.assert_error({**self.payload(), "modality": "xray"}, 422, "BRAIN_MRI_UNVERIFIED")

    def test_invalid_uploads(self):
        data = self.payload()
        del data["file"]
        self.assert_error(data, 400, "UPLOAD_REQUIRED")
        for mime in ("image/webp", "application/pdf", "image/jpeg"):
            self.assert_error(self.payload(mime=mime), 415, "UPLOAD_UNSUPPORTED_TYPE")
        data = self.payload()
        data["file"]["contentBase64"] = "**"
        self.assert_error(data, 400, "UPLOAD_INVALID")
        self.assert_error(self.payload(image_bytes()[:20]), 400, "UPLOAD_INVALID")
        self.assert_error(self.payload(image_bytes("JPEG")[:-2], "image/jpeg"), 400, "UPLOAD_INVALID")
        self.client.application.config["MAX_IMAGE_PIXELS"] = 10
        self.assert_error(self.payload(), 413, "UPLOAD_LIMIT_EXCEEDED")

    def test_disabled_for_both_formats_without_loading_any_model(self):
        with patch.object(mri, "get_mri_model") as loader, patch("routes.imaging.run_imaging_analysis") as xray:
            for fmt in ("JPEG", "PNG"):
                self.assert_error(self.payload(image_bytes(fmt), "image/" + fmt.lower()), 503, "MRI_UNAVAILABLE")
            loader.assert_not_called()
            xray.assert_not_called()

    def test_missing_artifacts_and_invalid_metadata(self):
        self.config.MRI_ENABLED = True
        weights = self.config.MRI_MODEL_PATH = Mock()
        meta = self.config.MRI_META_PATH = Mock()
        for weights_ok, meta_ok in ((False, True), (True, False)):
            weights.is_file.return_value = weights_ok
            meta.is_file.return_value = meta_ok
            self.assert_error(self.payload(), 503, "MRI_UNAVAILABLE")
        meta.is_file.return_value = True
        with self.assertLogs("models.registry", level="ERROR"):
            for invalid in ("{", "{}", '{"architecture":"efficientnet_b0","labels":["Normal"]}'):
                meta.read_text.return_value = invalid
                self.assert_error(self.payload(), 503, "MRI_UNAVAILABLE")

    def test_metadata_order_preprocessing_and_invalid_weights(self):
        metadata = json.loads(self.config.MRI_META_PATH.read_text(encoding="utf-8"))
        self.assertEqual(registry._mri_labels(metadata, self.config), self.config.MRI_LABELS)
        for invalid in ({"classes": metadata["classes"][::-1]}, {"preprocessing": {}}):
            with self.assertRaises(ValueError):
                registry._mri_labels({**metadata, **invalid}, self.config)
        image = mri._read_slice(self.payload()["file"])
        self.assertEqual(image.mode, "L")
        tensor = mri.image_to_tensor(image, self.config.MRI_IMAGE_SIZE)
        self.assertEqual(tuple(tensor.shape), (1, 3, 224, 224))
        self.assertAlmostEqual(tensor[0, 0, 0, 0].item(), -0.485 / 0.229, places=5)
        self.config.MRI_ENABLED = True
        with patch("torch.load", side_effect=ValueError("Invalid checkpoint")) as load:
            with self.assertLogs("models.registry", level="ERROR"):
                self.assert_error(self.payload(), 503, "MRI_UNAVAILABLE")
            load.assert_called_once_with(self.config.MRI_MODEL_PATH, weights_only=True, map_location="cpu")

    def test_preprocessing_matches_training(self):
        from training.prepare_brisc import letterbox
        import torch
        from torchvision.transforms.functional import pil_to_tensor
        stream = io.BytesIO()
        Image.new("RGB", (73, 114), (175, 21, 91)).save(stream, format="PNG")
        image = mri._read_slice(self.payload(stream.getvalue())["file"])
        expected = pil_to_tensor(letterbox(image)).float().div(255).repeat(3, 1, 1)
        expected = (expected - torch.tensor([.485,.456,.406])[:,None,None])/torch.tensor([.229,.224,.225])[:,None,None]
        self.assertTrue(torch.equal(mri.image_to_tensor(image, 224)[0], expected))

    def test_express_response_schema(self):
        for label in self.config.MRI_LABELS:
            self.assertEqual(mri._classification_response(label), {
                "type": "mri", "classification": label, "confidence": None, "urgencyLevel": "unknown",
            })
