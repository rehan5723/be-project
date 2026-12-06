import requests
import base64
import io
import json
from PIL import Image
import fitz

BACKEND_URL = "http://localhost:4000"
ML_URL = "http://localhost:5001"

print("=" * 60)
print("SWASTHASETU FULL ROUTE INTEGRATION TEST SUITE")
print("=" * 60)

results = []

def record(route, method, status, details=""):
    success = 200 <= status < 300
    tag = "PASS" if success else "FAIL"
    print(f"[{tag}] {method:<6} {route:<30} -> HTTP {status} {details}")
    results.append((route, method, status, success, details))

# ── 1. ML Microservice Direct Routes ──────────────────────────────────────────
print("\n--- 1. ML Microservice Routes (:5001) ---")

# GET /health
try:
    r = requests.get(f"{ML_URL}/health")
    data = r.json()
    record("/health", "GET", r.status_code, f"Status: {data.get('status')}, Models: {data.get('models')}")
except Exception as e:
    record("/health", "GET", 500, str(e))

# POST /analyze (Report)
try:
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((50, 50), "Hemoglobin: 13.5 g/dL (12.0 - 15.0)\nPlatelets: 250,000 /cumm\nFasting Blood Sugar: 95 mg/dL", fontsize=11)
    b64_pdf = base64.b64encode(doc.tobytes()).decode("utf-8")
    payload = {
        "task": "medical_report",
        "file": {"name": "report.pdf", "mimeType": "application/pdf", "contentBase64": b64_pdf}
    }
    r = requests.post(f"{ML_URL}/analyze", json=payload)
    data = r.json()
    record("/analyze [medical_report]", "POST", r.status_code, f"Urgency: {data.get('urgencyLevel')}, Params: {len(data.get('parameters', []))}")
except Exception as e:
    record("/analyze [medical_report]", "POST", 500, str(e))

# POST /analyze (X-Ray)
try:
    img = Image.new("RGB", (224, 224), color=(128, 128, 128))
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    b64_img = base64.b64encode(buf.getvalue()).decode("utf-8")
    payload = {
        "task": "medical_imaging",
        "file": {"name": "xray.jpg", "mimeType": "image/jpeg", "contentBase64": b64_img}
    }
    r = requests.post(f"{ML_URL}/analyze", json=payload)
    data = r.json()
    record("/analyze [medical_imaging]", "POST", r.status_code, f"Finding: {data.get('primaryFinding')}, Conf: {data.get('confidence')}")
except Exception as e:
    record("/analyze [xray]", "POST", 500, str(e))

# POST /analyze (Dermatology)
try:
    payload = {
        "task": "dermatology",
        "file": {"name": "skin.jpg", "mimeType": "image/jpeg", "contentBase64": b64_img}
    }
    r = requests.post(f"{ML_URL}/analyze", json=payload)
    data = r.json()
    top_cond = data.get("possibleConditions", [{}])[0].get("condition", "N/A") if data.get("possibleConditions") else "N/A"
    record("/analyze [dermatology]", "POST", r.status_code, f"Top condition: {top_cond}, Urgency: {data.get('urgencyLevel')}")
except Exception as e:
    record("/analyze [dermatology]", "POST", 500, str(e))


# ── 2. Backend API Public Routes ──────────────────────────────────────────────
print("\n--- 2. Backend Public Routes (:4000) ---")

# GET /api/hello
try:
    r = requests.get(f"{BACKEND_URL}/api/hello")
    record("/api/hello", "GET", r.status_code, r.json().get("message", ""))
except Exception as e:
    record("/api/hello", "GET", 500, str(e))

# GET /api/schemes
try:
    r = requests.get(f"{BACKEND_URL}/api/schemes")
    data = r.json()
    record("/api/schemes", "GET", r.status_code, f"{len(data)} total schemes")
except Exception as e:
    record("/api/schemes", "GET", 500, str(e))

# GET /api/schemes?state=Maharashtra
try:
    r = requests.get(f"{BACKEND_URL}/api/schemes?state=Maharashtra")
    data = r.json()
    record("/api/schemes?state=Maharashtra", "GET", r.status_code, f"{len(data)} schemes for Maharashtra")
except Exception as e:
    record("/api/schemes?state=Maharashtra", "GET", 500, str(e))


# ── 3. Backend Auth Routes ───────────────────────────────────────────────────
print("\n--- 3. Backend Auth Routes (:4000) ---")

sess = requests.Session()
test_email = "route_tester@swasthasetu.internal"
test_pwd = "TestPassword123!"

token = None
try:
    reg = sess.post(f"{BACKEND_URL}/api/auth/register", json={
        "name": "Route Tester",
        "email": test_email,
        "mobile": "9998887776",
        "country": "IN",
        "password": test_pwd
    })
    if reg.status_code in [200, 201]:
        token = reg.json().get("token")
        record("/api/auth/register", "POST", reg.status_code, "New user registered")
    elif reg.status_code == 409:
        record("/api/auth/register", "POST", 200, "Existing user (valid idempotency)")
        login = sess.post(f"{BACKEND_URL}/api/auth/login", json={
            "identifier": test_email,
            "country": "IN",
            "password": test_pwd
        })
        token = login.json().get("token")
        record("/api/auth/login", "POST", login.status_code, "Logged in successfully")
    else:
        record("/api/auth/register", "POST", reg.status_code, reg.text)
except Exception as e:
    record("/api/auth/register", "POST", 500, str(e))

# POST /api/auth/forgot-password
try:
    r = sess.post(f"{BACKEND_URL}/api/auth/forgot-password", json={"email": test_email})
    record("/api/auth/forgot-password", "POST", r.status_code, r.json().get("message", ""))
except Exception as e:
    record("/api/auth/forgot-password", "POST", 500, str(e))


# ── 4. Backend Authenticated User Routes ──────────────────────────────────────
print("\n--- 4. Backend Authenticated Routes (:4000) ---")

if token:
    auth_headers = {"Authorization": f"Bearer {token}"}

    # GET /api/profile
    try:
        r = sess.get(f"{BACKEND_URL}/api/profile", headers=auth_headers)
        record("/api/profile", "GET", r.status_code, f"User: {r.json().get('name')}")
    except Exception as e:
        record("/api/profile", "GET", 500, str(e))

    # PUT /api/profile
    try:
        r = sess.put(f"{BACKEND_URL}/api/profile", json={"bloodGroup": "B+", "state": "Maharashtra"}, headers=auth_headers)
        record("/api/profile", "PUT", r.status_code, f"BloodGroup: {r.json().get('bloodGroup')}")
    except Exception as e:
        record("/api/profile", "PUT", 500, str(e))

    # GET /api/history
    try:
        r = sess.get(f"{BACKEND_URL}/api/history", headers=auth_headers)
        record("/api/history", "GET", r.status_code, f"History records: {len(r.json())}")
    except Exception as e:
        record("/api/history", "GET", 500, str(e))

    # POST /api/analysis/report (with uploaded PDF)
    analysis_id = None
    try:
        doc = fitz.open()
        page = doc.new_page()
        page.insert_text((50, 50), "COMPLETE BLOOD COUNT\nHemoglobin: 14.2 g/dL\nPlatelet Count: 230,000 /cumm\nTotal Leucocyte Count: 7,200 /cumm", fontsize=11)
        pdf_bytes = doc.tobytes()
        files = {"file": ("lab_report.pdf", pdf_bytes, "application/pdf")}
        r = sess.post(f"{BACKEND_URL}/api/analysis/report", headers=auth_headers, files=files)
        data = r.json()
        analysis_id = data.get("id")
        record("/api/analysis/report", "POST", r.status_code, f"ID: {analysis_id}, Provider: {data.get('provider')}, Urgency: {data.get('urgencyLevel')}")
    except Exception as e:
        record("/api/analysis/report", "POST", 500, str(e))

    # GET /api/analysis/:id
    try:
        if analysis_id:
            r = sess.get(f"{BACKEND_URL}/api/analysis/{analysis_id}", headers=auth_headers)
            record(f"/api/analysis/:id", "GET", r.status_code, f"Retrieved type: {r.json().get('type')}")
    except Exception as e:
        record(f"/api/analysis/:id", "GET", 500, str(e))

    # POST /api/analysis/imaging (with uploaded chest X-ray image)
    try:
        img = Image.new("RGB", (224, 224), color=(60, 60, 60))
        buf = io.BytesIO()
        img.save(buf, format="JPEG")
        files = {"file": ("xray.jpg", buf.getvalue(), "image/jpeg")}
        r = sess.post(f"{BACKEND_URL}/api/analysis/imaging", headers=auth_headers, files=files, data={"type": "xray"})
        data = r.json()
        record("/api/analysis/imaging", "POST", r.status_code, f"ID: {data.get('id')}, Region: {data.get('region')}, Urgency: {data.get('urgencyLevel')}")
    except Exception as e:
        record("/api/analysis/imaging", "POST", 500, str(e))

    # POST /api/analysis/dermatology (with uploaded skin image)
    try:
        img = Image.new("RGB", (224, 224), color=(180, 120, 100))
        buf = io.BytesIO()
        img.save(buf, format="JPEG")
        files = {"file": ("skin.jpg", buf.getvalue(), "image/jpeg")}
        r = sess.post(f"{BACKEND_URL}/api/analysis/dermatology", headers=auth_headers, files=files, data={"method": "image", "symptoms": "Red spot"})
        data = r.json()
        record("/api/analysis/dermatology", "POST", r.status_code, f"ID: {data.get('id')}, Urgency: {data.get('urgencyLevel')}")
    except Exception as e:
        record("/api/analysis/dermatology", "POST", 500, str(e))


# ── 5. Frontend Check ────────────────────────────────────────────────────────
print("\n--- 5. Frontend Dev Server (:3000) ---")
try:
    r = requests.get("http://localhost:3000", timeout=3)
    record("http://localhost:3000", "GET", r.status_code, "Vite Dev Server responding")
except Exception as e:
    record("http://localhost:3000", "GET", 500, str(e))

print("\n" + "=" * 60)
passed = sum(1 for r in results if r[3])
total = len(results)
print(f"TEST SUMMARY: {passed}/{total} ROUTES PASSED")
print("=" * 60)
