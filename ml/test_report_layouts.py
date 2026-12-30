"""Generated reports with independent expected measurements and classifications."""
import base64
from itertools import permutations
from random import Random

import fitz
import pytest

from routes.report import _confirm_ocr_fields, _parse_spatial_rows, run_report_analysis


HEADERS = [
    ("Test", "Result", "Unit", "Range"),
    ("Parameter", "Observed Value", "Units", "Normal Range"),
    ("Investigation", "Measured", "Unit", "Reference Interval"),
    ("Analyte", "Value", "Units", "Biological Reference Interval"),
]
MARKERS = [
    ("Glucose", "mg/dL", 70, 110), ("Sodium", "mmol/L", 135, 145),
    ("MCV", "fL", 82, 99), ("MCHC", "g/dL", 32, 36),
    ("ALT", "U/L", 8, 48), ("Creatinine", "mg/dL", .6, 1.3),
    ("Hemoglobin", "g/dL", 12, 16), ("Platelets", "K/uL", 140, 420),
]
ORDERS = list(permutations(range(4)))


def make_table(order, style, seed):
    rng = Random(seed)
    markers = MARKERS.copy()
    rng.shuffle(markers)
    rows = []
    for i, (name, unit, low, high) in enumerate(markers):
        # Vary the limits as well as the direction. Include both endpoints.
        shift = rng.choice([0, .1, .2])
        lo, hi = round(low + shift, 2), round(high + shift, 2)
        value = round([lo - .1, lo, (lo + hi)/2, hi, hi + .1][(seed + i) % 5], 2)
        rows.append((name, value, unit, lo, hi))
    font = ["helv", "tiro", "cour", "helv"][style]
    size = [11, 12, 10, 9][style]
    gap = [26, 24, 18, 15][style]
    with fitz.open() as doc:
        page = doc.new_page(width=690, height=80 + len(rows)*gap)
        x = 20 + rng.randint(0, 15)
        for col in order:
            width = [172, 135, 110, 200][col]
            page.insert_text((x, 32), HEADERS[style][col], fontname=font, fontsize=size)
            for i, (name, value, unit, lo, hi) in enumerate(rows):
                separator = [" - ", "-", " to ", " - "][style]
                text = (name, f"{value:g}", unit, f"{lo:g}{separator}{hi:g}")[col]
                offset = 0
                if style == 1 and col == 1:
                    offset = width - fitz.get_text_length(text, fontname=font, fontsize=size) - 15
                page.insert_text((x+offset, 32+(i+1)*gap), text, fontname=font, fontsize=size)
            x += width
        if style == 0:
            page.draw_line((15, 39), (x, 39))
        return doc.tobytes(), rows


@pytest.mark.parametrize("order", ORDERS)
@pytest.mark.parametrize("style", range(len(HEADERS)))
def test_table(order, style):
    content, expected = make_table(order, style, style*100 + ORDERS.index(order))
    result = run_report_analysis({"file": {"mimeType": "application/pdf",
                                          "contentBase64": base64.b64encode(content).decode()}})
    actual = result["parameters"]
    assert len(actual) == len(expected)
    for row, target in zip(actual, expected):
        assert tuple(row[k] for k in ("name", "value", "unit", "refMin", "refMax")) == target
        _, value, _, lo, hi = target
        assert row["status"] == ("low" if value < lo else "high" if value > hi else "normal")


@pytest.mark.parametrize("name,first,second", [
    ("Glucose", "mg/dl", "mg/dL"), ("Sodium", "mmol/l", "mmol/L"),
    ("ALT", "U/l", "U/L"), ("Hemoglobin", "g/dl", "g/dL"),
])
def test_unit_confirmation_across_panels(name, first, second):
    row = dict(name=name, value=12, refMin=9, refMax=17, unit=first,
               extractionSource="tesseract_ocr", fieldConfidence={"unit": 45})
    other = dict(row, unit=second, fieldConfidence={"unit": 93})
    for bad in (dict(other, value=13), dict(other, unit="mg/L"), dict(other, refMin=7)):
        _confirm_ocr_fields([row], [bad])
        assert row["unit"] == first
    _confirm_ocr_fields([row], [other])
    assert row["unit"] == second


@pytest.mark.parametrize("suffix", [("-","16"), ("to","16"), ("<","16"), ("16",)])
def test_range_fragment_does_not_become_measurement(suffix):
    words = [(i*120, 10, i*120+35, 20, word, None)
             for i, word in enumerate(("Test", "Result", "Range", "Unit"))]
    words += [(0, 40, 65, 50, "Hemoglobin", None), (360, 40, 395, 50, "g/dL", None)]
    words += [(210+35*i, 40, 230+35*i, 50, token, None)
              for i, token in enumerate(("12", *suffix))]
    assert not _parse_spatial_rows(words)


def test_faint_range_is_not_a_missing_range():
    from routes.report import _uncertain_fields_for_item
    words = [(i*120, 10, i*120+35, 22, word, 96)
             for i, word in enumerate(("Test", "Result", "Range", "Unit"))]
    words += [(i*120, 48, i*120+50, 60, word, 18 if i == 2 else 94)
              for i, word in enumerate(("Potassium", "4.2", "3.2-5.1", "mmol/L"))]
    row, = _parse_spatial_rows(words)
    assert row["rawReference"] == "3.2-5.1"
    assert _uncertain_fields_for_item(row) == {"refMin", "refMax"}


@pytest.mark.parametrize("cell", [None, ("13", 92), ("1.3", 94)])
def test_recovery_requires_same_cell_and_exact_digits(monkeypatch, cell):
    from routes import report
    monkeypatch.setattr(report, "_read_cell", lambda *args, **kwargs: cell)
    second = dict(name="Bilirubin", value=1.3, rawValue="1.3", unit="mg/dL", fieldConfidence={"measuredValue": 60},
                  rawReference="0.1-1.0", _boxes={"value": (200,80,240,100)})
    for y, unit in [(45, "mg/dL"), (75, "mg/dL"), (45, "mg/L")]:
        rows = []
        report._recover_skipped_rows(None, rows, [("Bilirubin", y, unit, "", None)], [second], 2, 12)
        assert bool(rows) == (cell == ("1.3", 94) and y == 45 and unit == "mg/dL")


@pytest.mark.parametrize("name,unit,wrapped,value,limits", [
    ("WBC", "thousand/uL", "thou- sand/uL", 6.2, "3.8-10.9"),
    ("Platelets", "lakh/uL", "la- kh/uL", 2.3, "1.6-4.1"),
    ("Glucose", "mmol/L", "mm- ol/L", 5.6, "4.8-6.7"),
])
def test_wrapped_units_across_markers(monkeypatch, name, unit, wrapped, value, limits):
    from routes import report
    from utils.lab_values import parse_reference
    row = dict(name=name, value=value, rawValue=str(value), unit=wrapped, rawReference="",
               extractionSource="tesseract_ocr", fieldConfidence={"unit": 40},
               _boxes={"value": (50, 20, 75, 32), "unit": (100, 12, 150, 40)})
    other = dict(row, unit=unit, fieldConfidence={"unit": 95},
                 _boxes={"value": (100, 40, 150, 64), "range": (400, 40, 500, 64)},
                 **parse_reference(limits))
    readings = iter([(wrapped, 91), (limits, 94)])
    monkeypatch.setattr(report, "_read_cell", lambda *args: next(readings))
    report._confirm_table_cells(None, [row], [other], 2, 12)
    assert row["unit"] == unit and row["rawReference"] == limits
