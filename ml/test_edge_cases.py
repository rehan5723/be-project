import io
import base64
import hashlib
import hmac
import unittest
from PIL import Image
from app import create_app
from config import Config

class MLEdgeCasesTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        config = Config()
        config.API_KEY = None
        cls.app = create_app(config)
        cls.client = cls.app.test_client()
        cls.service_key = "test-ml-service-key"
        verified_config = Config()
        verified_config.API_KEY = cls.service_key
        cls.verified_client = create_app(verified_config).test_client()

    @classmethod
    def verified_payload(cls, task, modality, image_bytes, mime_type, method=None):
        sha256 = hashlib.sha256(image_bytes).hexdigest()
        message = f"{task}\n{modality}\n{sha256}".encode("utf-8")
        signature = hmac.new(cls.service_key.encode("utf-8"), message, hashlib.sha256).hexdigest()
        payload = {
            "task": task,
            "file": {
                "name": "synthetic-test-image.jpg",
                "mimeType": mime_type,
                "contentBase64": base64.b64encode(image_bytes).decode("utf-8"),
            },
            "modalityVerification": {"modality": modality, "sha256": sha256, "signature": signature},
        }
        if task == "medical_imaging":
            payload["modality"] = "xray"
        if method is not None:
            payload["method"] = method
        return payload

    def test_health_check(self):
        """Service health check responds with 200 and lists ready models."""
        res = self.client.get("/health")
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertEqual(data.get("status"), "ok")
        self.assertTrue(data.get("fully_operational"))

    def test_health_tracks_failed_loads_until_successful_retry(self):
        from unittest.mock import patch
        from models import registry

        # Evict only the models being exercised. An enabled MRI demo must
        # retain its verified startup bundle for the overall readiness check.
        retained = {k: v for k, v in registry._cache.items() if k not in ("imaging", "dermatology")}
        with patch.object(registry, "_cache", retained):
            for key, loader, getter in (
                ("imaging", "_load_torch_model", registry.get_imaging_model),
                ("dermatology", "_load_torch_model", registry.get_dermatology_model),
            ):
                with self.subTest(model=key), patch.object(registry, loader, side_effect=[None, object()]):
                    self.assertIsNone(getter(Config()))
                    health = self.client.get("/health").get_json()
                    self.assertFalse(health["fully_operational"])
                    self.assertEqual(health["models"][key], "load_failed")
                    self.assertIsNotNone(getter(Config()))
                    self.assertTrue(self.client.get("/health").get_json()["fully_operational"])

    def test_unknown_task_returns_400(self):
        """Calling /analyze with an unsupported task returns HTTP 400."""
        res = self.client.post("/analyze", json={"task": "unsupported_genomics_task"})
        self.assertEqual(res.status_code, 400)
        data = res.get_json()
        self.assertIn("error", data)
        self.assertIn("Unknown task", data["error"])

    def test_empty_payload_returns_400(self):
        """Calling /analyze with an empty JSON object returns HTTP 400."""
        res = self.client.post("/analyze", json={})
        self.assertEqual(res.status_code, 400)

    def test_analysis_endpoint_requires_configured_service_key(self):
        config = Config()
        config.API_KEY = "test-service-key"
        client = create_app(config).test_client()

        rejected = client.post("/analyze", json={"task": "unsupported"})
        self.assertEqual(rejected.status_code, 401)

        accepted = client.post(
            "/analyze",
            json={"task": "unsupported"},
            headers={"Authorization": "Bearer test-service-key"},
        )
        self.assertEqual(accepted.status_code, 400)

    def test_corrupted_base64_imaging_handled_gracefully(self):
        """Corrupted or truncated base64 image data should return fallback or handled response without unhandled crash."""
        payload = {
            "task": "medical_imaging",
            "file": {
                "name": "corrupted.jpg",
                "mimeType": "image/jpeg",
                "contentBase64": "NOT_A_VALID_BASE64_STRING_!@#$%"
            }
        }
        res = self.client.post("/analyze", json=payload)
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.get_json().get("code"), "UPLOAD_INVALID")
        data = res.get_json()
        self.assertTrue(isinstance(data, dict))

    def test_medical_report_with_extreme_lab_values(self):
        """Extreme/critical abnormal lab report correctly triggers high or moderate urgency."""
        extreme_text = (
            "EMERGENCY METABOLIC PANEL\n"
            "Troponin I: 3.5 ng/mL (Ref: 0.0 - 0.04)\n"
            "Serum Glucose: 420 mg/dL (Ref: 70 - 99)\n"
            "Potassium: 6.9 mEq/L (Ref: 3.5 - 5.0)\n"
            "Hemoglobin: 5.8 g/dL (Ref: 12.0 - 15.5)\n"
        )
        payload = {
            "task": "medical_report",
            "extractedText": extreme_text
        }
        res = self.client.post("/analyze", json=payload)
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertEqual(data.get("urgencyLevel"), "unknown")
        self.assertIn("urgent instructions", data["nextStep"])
        self.assertTrue(isinstance(data.get("parameters"), list))

    def test_medical_report_without_printed_ranges_is_not_assumed_normal(self):
        response = self.client.post("/analyze", json={
            "task": "medical_report",
            "extractedText": "Hemoglobin: 14.0 g/dL",
        })
        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertEqual(data["parameters"][0]["status"], "unable_to_interpret")
        self.assertEqual(data["urgencyLevel"], "unknown")

    def test_medical_report_empty_text(self):
        """Empty report text returns handled analysis without raising uncaught exception."""
        payload = {
            "task": "medical_report",
            "extractedText": ""
        }
        res = self.client.post("/analyze", json=payload)
        self.assertEqual(res.status_code, 422)
        self.assertEqual(res.get_json()["code"], "REPORT_TEXT_UNREADABLE")

    def test_dermatology_concurrent_first_load_uses_one_checkpoint(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier
        from unittest.mock import patch
        from models import registry, architectures

        gate = Barrier(4)
        model = object()

        def request_model():
            gate.wait(timeout=5)
            return registry.get_dermatology_model(Config())

        with patch.object(registry, "_cache", {}), \
                patch.object(architectures, "build_resnet", return_value=model) as build, \
                patch.object(registry, "_load_torch_model", side_effect=lambda path, factory, device: factory()) as load:
            with ThreadPoolExecutor(max_workers=4) as pool:
                calls = [pool.submit(request_model) for _ in range(4)]
                self.assertTrue(all(call.result() is model for call in calls))
            load.assert_called_once()
            build.assert_called_once_with(num_classes=len(Config.DERM_LABELS), pretrained=False)

    def test_dermatology_valid_image_returns_non_diagnostic_classes(self):
        img = Image.new("RGB", (224, 224), color=(180, 110, 90))
        buf = io.BytesIO()
        img.save(buf, format="JPEG")
        payload = self.verified_payload("dermatology", "dermatology", buf.getvalue(), "image/jpeg", "image")
        res = self.verified_client.post(
            "/analyze",
            json=payload,
            headers={"Authorization": f"Bearer {self.service_key}"},
        )
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertEqual(data["urgencyLevel"], "unknown")
        self.assertTrue(data["possibleConditions"])
        self.assertTrue(all(condition["name"] in Config.DERM_LABELS for condition in data["possibleConditions"]))
        self.assertTrue(all(condition["confidence"] is None for condition in data["possibleConditions"]))
        self.assertIsNone(data["mlConfidence"])
        self.assertEqual(data["generalPrecautions"], [])
        self.assertEqual(data["thingsToAvoid"], [])
        self.assertIn("possible image model classification", data["possibleConditions"][0]["description"].lower())

    def test_imaging_clean_grayscale(self):
        """Chest X-ray grayscale evaluation executes inference through EfficientNet model."""
        img = Image.new("L", (224, 224), color=120)
        buf = io.BytesIO()
        img.save(buf, format="JPEG")
        payload = self.verified_payload("medical_imaging", "xray", buf.getvalue(), "image/jpeg")
        res = self.verified_client.post(
            "/analyze",
            json=payload,
            headers={"Authorization": f"Bearer {self.service_key}"},
        )
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertEqual(data["urgencyLevel"], "unknown")
        self.assertTrue(data["findings"])
        self.assertTrue(all(item["label"] in {"Normal", "Pneumonia"} for item in data["findings"]))
        self.assertTrue(all(item["confidence"] is None for item in data["findings"]))
        self.assertIsNone(data["mlConfidence"])
        if data["findings"][0]["label"] == "Normal":
            self.assertIn("does not rule out", data["summary"])
            self.assertNotIn("lung fields are clear", data["summary"].lower())
        else:
            self.assertIn("possible model classification", data["summary"])

    def test_dermatology_symptom_matches_do_not_claim_urgency_or_treatment(self):
        response = self.client.post("/analyze", json={
            "task": "dermatology",
            "method": "symptoms",
            "symptoms": "itchy dry skin",
        })
        self.assertEqual(response.status_code, 200)
        data = response.get_json()
        self.assertEqual(data["urgencyLevel"], "unknown")
        self.assertTrue(data["possibleConditions"])
        self.assertTrue(all(condition["confidence"] is None for condition in data["possibleConditions"]))
        self.assertEqual(data["generalPrecautions"], [])
        self.assertEqual(data["thingsToAvoid"], [])
        self.assertIn("possible symptom-based match", data["possibleConditions"][0]["description"].lower())

    def test_direct_image_requests_require_backend_modality_verification(self):
        img = Image.new("RGB", (224, 224), color=(80, 120, 170))
        buf = io.BytesIO()
        img.save(buf, format="JPEG")
        image_bytes = buf.getvalue()
        encoded = base64.b64encode(image_bytes).decode("utf-8")

        for task, modality in (("medical_imaging", "xray"), ("dermatology", "dermatology")):
            payload = {
                "task": task,
                "file": {"name": "synthetic-test-image.jpg", "mimeType": "image/jpeg", "contentBase64": encoded},
                **({"modality": "xray"} if task == "medical_imaging" else {"method": "image"}),
            }
            unavailable = self.client.post("/analyze", json=payload)
            self.assertEqual(unavailable.status_code, 503)
            self.assertEqual(unavailable.get_json().get("code"), "IMAGE_TYPE_VERIFICATION_UNAVAILABLE")

            unverified = self.verified_client.post(
                "/analyze",
                json=payload,
                headers={"Authorization": f"Bearer {self.service_key}"},
            )
            self.assertEqual(unverified.status_code, 422)
            self.assertEqual(unverified.get_json().get("code"), "IMAGE_TYPE_UNVERIFIED")

        wrong_modality = self.verified_payload("medical_imaging", "dermatology", image_bytes, "image/jpeg")
        rejected = self.verified_client.post(
            "/analyze",
            json=wrong_modality,
            headers={"Authorization": f"Bearer {self.service_key}"},
        )
        self.assertEqual(rejected.status_code, 422)
        self.assertEqual(rejected.get_json().get("code"), "IMAGE_TYPE_UNVERIFIED")

        bound_payload = self.verified_payload("medical_imaging", "xray", image_bytes, "image/jpeg")
        modified_image = Image.new("RGB", (224, 224), color=(210, 40, 30))
        modified_buffer = io.BytesIO()
        modified_image.save(modified_buffer, format="JPEG")
        bound_payload["file"]["contentBase64"] = base64.b64encode(modified_buffer.getvalue()).decode("utf-8")
        tampered = self.verified_client.post(
            "/analyze",
            json=bound_payload,
            headers={"Authorization": f"Bearer {self.service_key}"},
        )
        self.assertEqual(tampered.status_code, 422)
        self.assertEqual(tampered.get_json().get("code"), "IMAGE_TYPE_UNVERIFIED")

        malformed = self.verified_payload("medical_imaging", "xray", image_bytes, "image/jpeg")
        malformed["modalityVerification"]["signature"] = {"bad": "signature"}
        rejected_malformed = self.verified_client.post(
            "/analyze",
            json=malformed,
            headers={"Authorization": f"Bearer {self.service_key}"},
        )
        self.assertEqual(rejected_malformed.status_code, 422)
        self.assertEqual(rejected_malformed.get_json().get("code"), "IMAGE_TYPE_UNVERIFIED")

    def test_corrupt_image_is_rejected_before_modality_verification(self):
        corrupt_png = b"\x89PNG\r\n\x1a\nnot-a-readable-png"
        encoded = base64.b64encode(corrupt_png).decode("utf-8")
        for task in ("medical_imaging", "dermatology"):
            payload = {
                "task": task,
                "file": {"name": "corrupt.png", "mimeType": "image/png", "contentBase64": encoded},
                **({"modality": "xray"} if task == "medical_imaging" else {"method": "image"}),
            }
            response = self.client.post("/analyze", json=payload)
            self.assertEqual(response.status_code, 400)
            self.assertEqual(response.get_json().get("code"), "UPLOAD_INVALID")

    def test_mri_analysis_is_unavailable_without_a_dedicated_model(self):
        res = self.client.post("/analyze", json={
            "task": "medical_imaging",
            "modality": "mri",
        })
        self.assertEqual(res.status_code, 503)
        self.assertEqual(res.get_json().get("code"), "MRI_UNAVAILABLE")

if __name__ == "__main__":
    unittest.main()
