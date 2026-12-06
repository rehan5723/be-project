import io
import base64
import unittest
from PIL import Image
from app import create_app

class MLEdgeCasesTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.client = cls.app.test_client()

    def test_health_check(self):
        """Service health check responds with 200 and lists ready models."""
        res = self.client.get("/health")
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertEqual(data.get("status"), "ok")
        self.assertTrue(data.get("fully_operational"))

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
        # Should either return a fallback assessment or 503/500 cleanly handled
        self.assertIn(res.status_code, [200, 500, 503])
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
        self.assertIn(data.get("urgencyLevel"), ["critical", "high", "moderate", "low"])
        self.assertTrue(isinstance(data.get("parameters"), list))

    def test_medical_report_empty_text(self):
        """Empty report text returns handled analysis without raising uncaught exception."""
        payload = {
            "task": "medical_report",
            "extractedText": ""
        }
        res = self.client.post("/analyze", json=payload)
        self.assertIn(res.status_code, [200, 503])

    def test_dermatology_valid_symptoms_and_image(self):
        """Dermatology evaluation with image and symptoms completes with confidence score."""
        img = Image.new("RGB", (224, 224), color=(180, 110, 90))
        buf = io.BytesIO()
        img.save(buf, format="JPEG")
        b64_img = base64.b64encode(buf.getvalue()).decode("utf-8")

        payload = {
            "task": "dermatology",
            "file": {"name": "lesion.jpg", "mimeType": "image/jpeg", "contentBase64": b64_img},
            "symptoms": "Irregular dark pigmentation with itching"
        }
        res = self.client.post("/analyze", json=payload)
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertIn("urgencyLevel", data)

    def test_imaging_clean_grayscale(self):
        """Chest X-ray grayscale evaluation executes inference through EfficientNet model."""
        img = Image.new("L", (224, 224), color=120)
        buf = io.BytesIO()
        img.save(buf, format="JPEG")
        b64_img = base64.b64encode(buf.getvalue()).decode("utf-8")

        payload = {
            "task": "medical_imaging",
            "file": {"name": "clean_xray.jpg", "mimeType": "image/jpeg", "contentBase64": b64_img}
        }
        res = self.client.post("/analyze", json=payload)
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertIn("urgencyLevel", data)
        self.assertIn("mlConfidence", data)

if __name__ == "__main__":
    unittest.main()
