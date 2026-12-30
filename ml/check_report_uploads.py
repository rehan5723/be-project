"""Run live multipart uploads against isolated loopback Express and Flask servers."""
import os
import secrets
import subprocess
import sys
import threading
from pathlib import Path

import fitz
import requests
from werkzeug.serving import make_server

from app import create_app
from config import Config
from models import registry

ROOT = Path(__file__).resolve().parent
FIXTURES = ROOT / "tests" / "fixtures"


def pdf(text):
    with fitz.open() as document:
        page = document.new_page()
        for index, line in enumerate(text.splitlines()):
            page.insert_text((30, 40 + index * 23), line, fontsize=12)
        return document.tobytes()


def check(base):
    session = requests.Session()
    session.trust_env = False

    def api(method, path, expected=200, **kwargs):
        response = session.request(method, base + path, timeout=100, **kwargs)
        assert response.status_code == expected, (path, response.status_code, response.text[:300])
        return response.json()

    account = api("POST", "/auth/register", 201, json={
        "email": "mock-report@example.invalid", "name": "Mock Report",
        "mobile": "9000000081", "password": secrets.token_hex(16),
    })
    session.headers["Authorization"] = "Bearer " + account["token"]
    api("PUT", "/profile", json={"name": "Mock Report", "dob": "1995-01-01", "biologicalSex": "male"})
    saved = set()

    def upload(name, content=None):
        mime = {".png": "image/png", ".jpg": "image/jpeg", ".pdf": "application/pdf"}[Path(name).suffix]
        result = api("POST", "/analysis/report", 201, data={"aiProcessingConsent": "true"},
                     files={"file": (name, content or (FIXTURES / name).read_bytes(), mime)})
        print(name, result["summary"], result["rangeAssessment"], flush=True)
        assert not any(key.startswith("mlPrediction") for key in result)
        assert result["summary"]["total"] == len(result["parameters"]) > 0
        assert api("GET", "/analysis/" + result["id"]) == result
        saved.add(result["id"])
        return result

    if "--layouts" in sys.argv:
        check_layouts(upload)
        assert {entry["id"] for entry in api("GET", "/history")} == saved
        return

    partial = upload("partial.pdf", pdf("Hemoglobin 10 g/dL 12-17\nGlucose 120 mg/dL 70-100"))
    assert partial["summary"]["low"] == partial["summary"]["high"] == 1
    assert partial["insights"]["sections"]
    fallback = upload("missing-range.pdf", pdf("Hemoglobin 12.2 g/dL"))
    assert fallback["rangeAssessment"]["usedFallback"] and fallback["summary"]["low"] == 1
    units = upload("units.pdf", pdf("Hemoglobin 145 g/L 12-17 g/dL\nGlucose 90 kg 70-100"))
    assert units["summary"]["normal"] == units["summary"]["unableToInterpret"] == 1
    panel = (FIXTURES / "complete_panel.txt").read_text(encoding="utf8")
    assert upload("complete.pdf", pdf(panel))["summary"]["normal"] == 25
    upload("searchable_cbc.pdf")
    upload("reordered_aliases.pdf")
    assert upload("multi_page_conflict.pdf")["summary"]["unableToInterpret"] > 0
    scan = upload("scanned_cbc.pdf")
    assert [row["value"] for row in scan["parameters"]] == [15, 4.72, 300000, 5.4]
    api("PUT", "/profile", json={"name": "Mock Report", "dob": "1995-01-01",
                                 "biologicalSex": "female", "pregnancyStatus": "pregnant"})
    excluded = upload("inapplicable-range.pdf", pdf("Hemoglobin 12.2 g/dL"))
    assert not excluded["rangeAssessment"]["usedFallback"]
    assert excluded["summary"]["unableToInterpret"] == 1
    assert api("GET", "/analysis/" + fallback["id"]) == fallback
    assert {entry["id"] for entry in api("GET", "/history")} == saved
    assert "report" not in registry._cache and "training.report_experiment" not in sys.modules
    print(f"Verified {len(saved)} PDF uploads and history round trips.")


def check_layouts(upload):
    """Compare actual OCR against the source cells, including abstentions."""
    from test_report_layouts import make_table, ORDERS
    from utils.lab_values import normalized_unit
    import io
    from PIL import Image

    errors = []
    found = compared = total = 0
    for index, order_index in enumerate((0, 1, 3, 4, 6, 8, 10, 12, 14, 17, 20, 23)):
        source, rows = make_table(ORDERS[order_index], index % 4, 807 + index)
        expected = {name: (value, unit, lo, hi) for name, value, unit, lo, hi in rows}
        total += len(rows)
        extension = ("png", "jpg", "pdf")[index % 3]
        with fitz.open(stream=source, filetype="pdf") as doc:
            page = doc[0]
            pix = page.get_pixmap(dpi=(144, 180, 216)[(index // 2) % 3])
            data = pix.tobytes("png")
            if extension == "pdf":
                with fitz.open() as scan:
                    scan.new_page(width=page.rect.width, height=page.rect.height).insert_image(page.rect, stream=data)
                    data = scan.tobytes()
            elif extension == "jpg":
                with Image.open(io.BytesIO(data)) as image, io.BytesIO() as stream:
                    image.save(stream, format="JPEG", quality=87)
                    data = stream.getvalue()
        filename = f"layout-{index}.{extension}"
        try:
            result = upload(filename, data)
        except AssertionError as exc:
            errors.append((filename, str(exc)))
            continue
        for row in result["parameters"]:
            target = expected.pop(row["name"], None)
            if not target:
                errors.append((filename, "unexpected", row["name"]))
                continue
            found += 1
            if row["status"] == "Unable to Interpret":
                continue
            value, unit, lo, hi = target
            status = "Low" if value < lo else "High" if value > hi else "Normal"
            actual = (row["value"], normalized_unit(row["unit"]), row["refMin"], row["refMax"], row["status"])
            if actual != (value, normalized_unit(unit), lo, hi, status):
                errors.append((filename, row["name"], target, actual))
            else:
                compared += 1
        if expected:
            errors.append((filename, "missing", list(expected)))
    print(f"OCR rows found {found}/{total}, verified comparisons {compared}/{total}", flush=True)
    assert not errors, errors


if __name__ == "__main__":
    config = Config()
    config.API_KEY = secrets.token_hex(32)
    server = make_server("127.0.0.1", 0, create_app(config))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    env = dict(os.environ, NODE_ENV="test", DATABASE_URL="", JWT_SECRET=secrets.token_hex(32),
               GROQ_API_KEY="", ML_API_KEY=config.API_KEY,
               ML_API_URL=f"http://127.0.0.1:{server.server_port}/analyze")
    launch = """const app = require('./src/index')
const server = app.listen(0, '127.0.0.1', () => console.log('PORT=' + server.address().port))"""
    try:
        with subprocess.Popen(["node", "-e", launch], cwd=ROOT.parent / "backend", env=env,
                              stdout=subprocess.PIPE, text=True) as node:
            try:
                port = next(line.strip()[5:] for line in node.stdout if line.startswith("PORT="))
                check(f"http://127.0.0.1:{port}/api")
            finally:
                node.terminate()
    finally:
        server.shutdown()
        server.server_close()
        thread.join()
