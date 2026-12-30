"""Run with python test_suite.py against local services on a test database.

Set ML_API_KEY to the shared Flask/Express key. TEST_BACKEND_PORT, TEST_ML_PORT
and TEST_FRONTEND_PORT override the local ports. Creates a synthetic account
and reports. The positive image tests use the backend's live modality verifier.
"""
import base64
import io
import os
import secrets
from pathlib import Path

import fitz
import numpy as np
import requests
from dotenv import dotenv_values
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent
API = f"http://127.0.0.1:{int(os.getenv('TEST_BACKEND_PORT', '4000'))}/api"
ML = f"http://127.0.0.1:{int(os.getenv('TEST_ML_PORT', '5001'))}"
WEB = f"http://127.0.0.1:{int(os.getenv('TEST_FRONTEND_PORT', '3000'))}"


def synthetic_image(skin):
    """Procedural test patterns only. No patient files or clinical labels."""
    y, x = np.mgrid[-1:1:512j, -1:1:512j]
    rng = np.random.default_rng(33)
    if skin:
        noise = rng.normal(0, 8, x.shape)
        radius = np.sqrt(x*x + 1.35*y*y) + .02*np.sin(22*x) + .015*np.sin(31*y) + .002*noise
        shade = noise - 17*x - 8*y - 105/(1 + np.exp(45*(radius - .34)))
        image = Image.fromarray(np.clip([220, 162, 131] + shade[:, :, None], 0, 255).astype('uint8'))
        draw = ImageDraw.Draw(image)
        for _ in range(80):
            pos = rng.integers(0, 512, 2)
            draw.line([tuple(pos), tuple(pos + rng.integers(-28, 35, 2))], fill=(148, 95, 65))
    else:
        def oval(cx, cy, rx, ry, sharpness=25):
            distance = ((x-cx)/rx)**2 + ((y-cy)/ry)**2
            return 1 / (1 + np.exp(np.clip(sharpness*(distance-1), -80, 80)))

        shade = 12 + 132*oval(0, .4, .94, 1.65, 12) + 44*oval(0, 0, .095, 1.8, 4)
        for side in [-1, 1]:
            shade -= 98*oval(.36*side, -.065, .283, .72, 12)
            shade += 42*oval(.42*side, .69, .415, .34)
            for i in range(10):
                cy = -.55 + .129*i
                shade += 29*(oval(.32*side, cy, .415, .263, 29) - oval(.32*side, cy, .41, .242, 29))
            shade += 51*(oval(.49*side, -.86, .46, .36) - oval(.49*side, -.89, .46, .36))
        shade += 96*oval(.14, .35, .285, .4, 9) - 65*oval(0, -.67, .043, .49, 3) + rng.normal(0, 5, x.shape)
        image = Image.fromarray(np.clip(shade, 0, 255).astype('uint8'))
    buffer = io.BytesIO()
    image.filter(ImageFilter.GaussianBlur(.7)).save(buffer, 'JPEG', quality=92)
    return buffer.getvalue()


def main():
    key = (os.getenv("ML_API_KEY") or dotenv_values(ROOT / ".env").get("ML_API_KEY")
           or dotenv_values(ROOT.parent / "backend/.env").get("ML_API_KEY"))
    if not key:
        raise SystemExit("Set the shared ML_API_KEY for the test services and this runner.")
    service = {"Authorization": f"Bearer {key}"}
    results = []

    def check(method, url, expected=200, validate=None, **kwargs):
        # Never log response bodies, tokens or request headers.
        status, body, passed = "unreachable", {}, False
        try:
            response = requests.request(method, url, timeout=100, allow_redirects=False, **kwargs)
            status = response.status_code
            if "application/json" in response.headers.get("Content-Type", ""):
                body = response.json()
            passed = status == expected and (validate is None or bool(validate(body)))
        except (requests.RequestException, ValueError, TypeError, KeyError, AttributeError) as exc:
            status = type(exc).__name__
        results.append(passed)
        print("PASS" if passed else "FAIL", method, url, status, flush=True)
        return body if passed else {}

    check("GET", ML + "/health", validate=lambda b: b["fully_operational"])
    with fitz.open() as doc:
        doc.new_page().insert_text((50, 50), "Hemoglobin 14.2 g/dL 12-16\nGlucose 92 mg/dL 70-100")
        pdf = doc.tobytes()
    chest, skin = synthetic_image(False), synthetic_image(True)
    for task, data, mime in (("medical_report", pdf, "application/pdf"),
                             ("medical_imaging", chest, "image/jpeg"),
                             ("dermatology", skin, "image/jpeg")):
        report = task == "medical_report"
        payload = {"task": task, "file": {"name": "test.pdf" if report else "test.jpg",
                   "mimeType": mime, "contentBase64": base64.b64encode(data).decode()}}
        # Flask must reject direct image submissions without a backend attestation.
        check("POST", ML + "/analyze", 200 if report else 422, headers=service, json=payload,
              validate=(lambda b: len(b["parameters"]) == 2) if report
              else (lambda b: b["code"] == "IMAGE_TYPE_UNVERIFIED"))

    for route in ("/hello", "/schemes", "/schemes?state=Maharashtra"):
        check("GET", API + route)
    email = f"route-{secrets.token_hex(8)}@example.invalid"
    password = secrets.token_urlsafe(24)
    account = {"name": "Synthetic Route Tester", "mobile": f"9{secrets.randbelow(10**9):09d}",
               "country": "+91", "email": email, "password": password}
    check("POST", API + "/auth/register", 201, json=account, validate=lambda b: b["token"])
    login = check("POST", API + "/auth/login", json={"identifier": email, "password": password},
                  validate=lambda b: b["token"])
    check("POST", API + "/auth/forgot-password", json={"email": "absent-" + email})
    if login:
        auth = {"Authorization": "Bearer " + login["token"]}
        check("GET", API + "/profile", headers=auth, validate=lambda b: b["email"] == email)
        check("PUT", API + "/profile", headers=auth, validate=lambda b: b["profileComplete"],
              json={"dob": "1990-01-01", "biologicalSex": "unknown", "bloodGroup": "B+", "state": "Maharashtra"})
        check("GET", API + "/history", headers=auth, validate=lambda b: b == [])
        for route, file, fields, result_key in (
            ("report", ("report.pdf", pdf, "application/pdf"), {}, "parameters"),
            ("imaging", ("chest.jpg", chest, "image/jpeg"), {"type": "xray"}, "findings"),
            ("dermatology", ("skin.jpg", skin, "image/jpeg"), {"method": "image"}, "possibleConditions"),
        ):
            analysis = check("POST", API + "/analysis/" + route, 201, headers=auth,
                             data={"aiProcessingConsent": "true", **fields}, files={"file": file},
                             validate=lambda b: b["id"] and b[result_key] and b["provider"] == "ml-service")
            if analysis:
                check("GET", API + "/analysis/" + analysis["id"], headers=auth,
                      validate=lambda b: b["id"] == analysis["id"])
        check("GET", API + "/history", headers=auth, validate=lambda b: len(b) == 3)
        check("POST", API + "/auth/logout", headers=auth)
        check("GET", API + "/profile", 401, headers=auth)
    check("GET", WEB)
    print(f"TEST SUMMARY: {sum(results)}/{len(results)} passed")
    return int(not all(results))


if __name__ == "__main__":
    raise SystemExit(main())
