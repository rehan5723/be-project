import pytest

from routes.report import _confirm_ocr_fields, _extract_parameters, _parse_spatial_rows


@pytest.mark.parametrize("line,expected", [
    ("Novel marker: 1.25 ng/mL 1.25–2.5 ng/mL", "normal"),
    ("Unknown marker 3 pg 1—2pg", "high"),
    ("New count 5 10^9/L 4000-5000 /cumm", "normal"),
    ("Other fraction 40% 20%-40%", "normal"),
    ("Another marker 2 mg/L <2mg/L", "high"),
    ("Another marker 2 mg/L ≥2", "normal"),
    ("Another marker 2 mg/L >2 - ≤5", "low"),
    ("Another marker 1000 mg/L 1e2-1e3", "normal"),
    ("MCV 80 fL 81-101 fL", "low"),
    ("MCH 30 pg 27-32 pg", "normal"),
    ("Total Leucocyte Count 5000 /cumm 4000 − 10000 /mm³", "normal"),
])
def test_printed_limits(line, expected):
    row, = _extract_parameters(None, direct_text=line)
    assert (row["status"], row["reasonCode"]) == (expected, None)


@pytest.mark.parametrize("line", [
    "New marker 4 mg/L 1-5 mmol/L", "Other marker <3 ng/mL 2-4",
    "Platelets 250 /cumm 150000-450000", "MCV 80 fL", "Glucose 5 pg 1-6",
])
def test_uncertain_reason(line):
    row, = _extract_parameters(None, direct_text=line)
    assert row["status"] == "unable_to_interpret" and row["reasonCode"]


def test_percent_and_absolute_counts_are_distinct():
    rows = _extract_parameters(None, direct_text=(
        "Neutrophils 50% 40-80%\nAbsolute Neutrophils 2500 /cumm 2000-7000"))
    assert [r["status"] for r in rows] == ["normal", "normal"]


def test_headerless_spatial_row():
    row, = _parse_spatial_rows([(i*100, 10, i*100+45, 22, token, None)
                               for i, token in enumerate("Unlisted 2.4 mg/L 1–3".split())])
    assert (row["name"], row["refMin"], row["refMax"]) == ("Unlisted", 1, 3)


def test_confirmation_requires_same_row_and_reliable_score():
    row = dict(name="Marker", unit="pg", value=4, refMin=1, refMax=5,
               extractionSource="tesseract_ocr", fieldConfidence={"unit": 50})
    confirmed = dict(row, fieldConfidence={"unit": 90})
    for other in (dict(confirmed, value=3), dict(confirmed, refMaxOperator="<"), row):
        _confirm_ocr_fields([row], [other])
        assert row["fieldConfidence"]["unit"] == 50
    _confirm_ocr_fields([row], [confirmed])
    assert row["fieldConfidence"]["unit"] == 90 and row["initialOcrScores"]["unit"] == 50


def test_repeated_background_does_not_hide_new_scan(monkeypatch):
    import fitz
    from routes import report

    calls = []
    monkeypatch.setattr(report, "_parse_tesseract_image",
                        lambda image, morphology: calls.append(image.size) or [])
    with fitz.open() as doc:
        image = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, 12, 12), False)
        image.clear_with(255)
        page = doc.new_page(width=240, height=200)
        xref = page.insert_image(page.rect, pixmap=image)
        page.insert_text((10, 30), "Example marker 4 mg/L 1 - 5 mg/L")
        for extra in (False, True):
            page = doc.new_page(width=240, height=200)
            page.insert_image(page.rect, xref=xref)
            page.insert_text((10, 30), "This page has selectable text but no results")
            if extra:
                image.clear_with(128)
                page.insert_image(fitz.Rect(10, 50, 180, 140), pixmap=image)
        rows = report._parse_pdf_document(doc)
        assert rows[0]["value"] == 4
        assert len(calls) == 1


def test_ocr_case_confirmation_requires_known_unit_and_better_score():
    row = dict(name="MCH", value=31, unit="Pg", refMin=26, refMax=33,
               extractionSource="tesseract_ocr", fieldConfidence={"unit": 78, "referenceMin": 60})
    other = dict(row, unit="pg", fieldConfidence={"unit": 89, "referenceMin": 95})
    for candidate in (dict(other, unit="ng"), dict(other, refMin=25),
                      dict(other, fieldConfidence={"unit": 76, "referenceMin": 95})):
        _confirm_ocr_fields([row], [candidate])
        assert row["unit"] == "Pg" and row["fieldConfidence"]["referenceMin"] == 60
    _confirm_ocr_fields([row], [other])
    assert row["unit"] == "pg" and row["initialOcrUnit"] == "Pg"
    assert row["initialOcrScores"] == {"unit": 78, "referenceMin": 60}
    assert row["fieldConfidence"]["referenceMin"] == 95


@pytest.mark.parametrize("height,expected", [(13, 250), (20, 128), (40, 75)])
def test_ocr_retry_uses_text_size(monkeypatch, height, expected):
    from PIL import Image
    from routes import report
    widths = []

    def read(image, *args):
        widths.append(image.width)
        return [dict(name="Marker", fieldConfidence={"measuredValue": 40},
                     extractionSource="tesseract_ocr")], height

    monkeypatch.setattr(report, "_ocr_rows", read)
    with Image.new("L", (100, 100)) as image:
        report._parse_tesseract_image(image)
    assert widths == [100, expected]


def test_tall_first_label_stays_below_header():
    words = [(i * 120, 24, i * 120 + 50, 37, t, 95)
             for i, t in enumerate(["Test", "Result", "Range", "Unit"])]
    words.append((0, 48, 100, 79, "Haemoglobin", 96))
    words.extend((i * 120, 58, i * 120 + 40, 71, t, 95)
                 for i, t in enumerate(["15", "13-17", "g/dL"], 1))
    row, = _parse_spatial_rows(words)
    assert (row["name"], row["value"], row["refMin"], row["refMax"]) == ("Haemoglobin", 15, 13, 17)


def test_femtolitre_confirmation_requires_matching_measurement():
    row = dict(name="MPV", value=8, unit="fl", refMin=7.5, refMax=11.5,
               extractionSource="tesseract_ocr", fieldConfidence={"unit": 51})
    other = dict(row, unit="fL", fieldConfidence={"unit": 90})
    _confirm_ocr_fields([row], [dict(other, value=9)])
    assert row["fieldConfidence"]["unit"] == 51
    _confirm_ocr_fields([row], [other])
    assert row["unit"] == "fL" and row["fieldConfidence"]["unit"] == 90


@pytest.mark.parametrize("limits,confirmed", [("4.5-5.5", True), ("45-55", False)])
def test_wrapped_unit_requires_separate_range_confirmation(monkeypatch, limits, confirmed):
    from routes import report
    row = dict(name="RBC Count", value=5, rawValue="5", unit="Mit lion/cumm", rawReference="",
               extractionSource="tesseract_ocr", fieldConfidence={"unit": 53},
               _boxes={"value": (100, 10, 110, 20), "unit": (300, 0, 350, 30)})
    other = dict(row, unit="lion/cumm", rawReference="4.5-5.5", refMin=4.5, refMax=5.5,
                 fieldConfidence={"unit": 92},
                 _boxes={"value": (200, 20, 220, 40), "range": (400, 20, 500, 40)})
    readings = iter([("Mil- lion/cumm", 90), (limits, 91)])
    monkeypatch.setattr(report, "_read_cell", lambda *args: next(readings))
    report._confirm_table_cells(None, [row], [other], 2, 13)
    assert (row["unit"] == "Million/cumm") == confirmed
    assert (row.get("refMin") == 4.5) == confirmed
