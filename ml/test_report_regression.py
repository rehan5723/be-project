"""
Regression tests for deterministic report analysis.
"""

from app import create_app
from config import Config
from routes.report import (
    _parse_text_parameters,
    _parse_spatial_rows,
    _uncertain_fields_for_item,
    run_report_analysis,
)


def test_ocr_parser_preserves_exponent_units():
    parameters = _parse_text_parameters(
        "RBC : 4.7 10^6/uL (4.0 - 5.9)\n"
        "WBC : 7.2 10^3/uL (4.0 - 11.0)"
    )
    assert [parameter["unit"] for parameter in parameters] == ["10^6/uL", "10^3/uL"]


def test_ocr_parser_accepts_numeric_parameter_names():
    parameters = _parse_text_parameters("HbA1c: 5.2 % (4.0 - 5.7)")
    assert len(parameters) == 1
    assert parameters[0]["name"] == "HbA1c"
    assert parameters[0]["unit"] == "%"


def test_report_rows_keep_measured_value_and_reference_range_separate():
    parameters = _parse_text_parameters(
        "Haemoglobin 15 13-17\n"
        "Neutrophils 50 40-80\n"
        "Lymphocytes 40 20-40\n"
        "MCV 80 81-101\n"
        "MCH 30 27-32"
    )
    assert [(p["value"], p["refMin"], p["refMax"]) for p in parameters] == [
        (15.0, 13.0, 17.0), (50.0, 40.0, 80.0), (40.0, 20.0, 40.0),
        (80.0, 81.0, 101.0), (30.0, 27.0, 32.0),
    ]


def _write_cbc_pdf(path, scanned=False, high_quality=False):
    import fitz
    from PIL import Image, ImageDraw, ImageFont
    import io

    rows = [
        ("Haemoglobin", "15.0", "g/dL", "13.0 - 17.0"),
        ("RBC", "4.72", "10^6/uL", "4.0 - 5.5"),
        ("Platelets", "3,00,000", "/uL", "150000 - 450000"),
        ("HbA1c", "5.4", "%", "4.5 - 5.5"),
    ]
    if high_quality:
        rows = [
            ("Hemoglobin", "14.2", "g/dL", "12.0 - 16.0"),
            ("Glucose", "92", "mg/dL", "70 - 100"),
        ]
    if scanned:
        scale = 1.8 if high_quality else 1
        image = Image.new("RGB", (int(1500*scale), int(600*scale)), "white")
        draw = ImageDraw.Draw(image)
        base_ys = [80, 280, 480] if high_quality else [80, 180, 280, 380, 480]
        ys = [int(y*scale) for y in base_ys]
        table = [("Test", "Result", "Unit", "Reference Range"), *rows]
        for y, row in zip(ys, table):
            for x, value in zip((int(60*scale), int(570*scale), int(850*scale), int(1050*scale)), row):
                font_path = "arialbd.ttf" if high_quality else "arial.ttf"
                draw.text((x, y), value, fill="black", font=ImageFont.truetype(font_path, int(34*scale)))
        buffer = io.BytesIO()
        image.save(buffer, format="PNG")
        doc = fitz.open()
        page = doc.new_page(width=600, height=240)
        page.insert_image(page.rect, stream=buffer.getvalue())
    else:
        doc = fitz.open()
        page = doc.new_page(width=600, height=240)
        table = [("Test", "Result", "Unit", "Reference Range"), *rows]
        for i, row in enumerate(table):
            y = 35 + i*40
            for x, value in zip((35, 260, 350, 420), row):
                page.insert_text((x, y), value, fontsize=11)
    doc.save(path)
    doc.close()


def test_coordinate_extraction_from_searchable_cbc_pdf(tmp_path):
    import fitz
    from routes.report import _parse_pdf_document

    path = tmp_path / "searchable_cbc.pdf"
    _write_cbc_pdf(path)
    with fitz.open(path) as doc:
        parameters = _parse_pdf_document(doc)
    assert [(p["name"], p["value"], p["unit"], p["refMin"], p["refMax"]) for p in parameters] == [
        ("Haemoglobin", 15.0, "g/dL", 13.0, 17.0),
        ("RBC", 4.72, "10^6/uL", 4.0, 5.5),
        ("Platelets", 300000.0, "/uL", 150000.0, 450000.0),
        ("HbA1c", 5.4, "%", 4.5, 5.5),
    ]


def test_coordinate_extraction_from_scanned_cbc_pdf(tmp_path):
    import fitz
    from routes.report import _parse_pdf_document

    path = tmp_path / "scanned_cbc.pdf"
    _write_cbc_pdf(path, scanned=True)
    with fitz.open(path) as doc:
        parameters = _parse_pdf_document(doc)
    assert len(parameters) == 4
    assert parameters[0]["name"].lower() == "haemoglobin"
    assert parameters[0]["value"] == 15.0
    assert (parameters[0]["refMin"], parameters[0]["refMax"]) == (13.0, 17.0)
    assert parameters[0]["fieldConfidence"]["parameterName"] >= 75
    # Retain the initial uncertainty and require a qualifying second
    # reading before clearing it. Fields without confirmation stay flagged.
    for row, score, field in ((parameters[0], "referenceMin", "refMin"),
                              (parameters[2], "unit", "unit")):
        assert row["initialOcrScores"][score] < 75
        initial = {**row["fieldConfidence"], **row["initialOcrScores"]}
        assert field in _uncertain_fields_for_item(dict(row, fieldConfidence=initial))
        assert row["fieldConfidence"][score] >= 75
        assert field not in _uncertain_fields_for_item(row)
    assert parameters[1]["fieldConfidence"]["unit"] < 75
    assert "unit" in _uncertain_fields_for_item(parameters[1])
    assert parameters[2]["value"] == 300000.0
    assert (parameters[2]["refMin"], parameters[2]["refMax"]) == (150000.0, 450000.0)


def test_high_quality_scanned_pdf_has_field_level_confidence_without_review_flags(tmp_path):
    import fitz
    from routes.report import _parse_pdf_document

    path = tmp_path / "high_confidence_scanned_cbc.pdf"
    _write_cbc_pdf(path, scanned=True, high_quality=True)
    with fitz.open(path) as doc:
        parameters = _parse_pdf_document(doc)
    assert len(parameters) == 2
    assert all(row["extractionSource"] == "tesseract_ocr" for row in parameters)
    assert all(
        score is not None and score >= 75
        for row in parameters
        for score in row["fieldConfidence"].values()
    )
    assert all(not _uncertain_fields_for_item(row) for row in parameters)


def _write_coordinate_layout_pdf(path, page_rows, scanned=False):
    """Write compact searchable or rasterized table layouts for parser regressions."""
    import fitz
    import io

    doc = fitz.open()
    for rows in page_rows:
        page = doc.new_page(width=780, height=300)
        for row_index, cells in enumerate(rows):
            y = 45 + row_index * 42
            for text, x in cells:
                page.insert_text((x, y), text, fontsize=11)
    if scanned:
        source = fitz.open(stream=doc.tobytes(), filetype="pdf")
        raster = fitz.open()
        for page in source:
            pix = page.get_pixmap(dpi=250, alpha=False)
            target = raster.new_page(width=page.rect.width, height=page.rect.height)
            target.insert_image(target.rect, stream=pix.tobytes("png"))
        source.close()
        doc.close()
        raster.save(path)
        raster.close()
    else:
        doc.save(path)
        doc.close()


def test_header_aliases_and_reordered_columns_work_in_searchable_pdf(tmp_path):
    import fitz
    from routes.report import _parse_pdf_document

    path = tmp_path / "reordered_aliases.pdf"
    _write_coordinate_layout_pdf(path, [[
        [("Result", 40), ("Units", 195), ("Investigation", 350), ("Biological Reference Interval", 500)],
        [("15.2", 40), ("g/dL", 195), ("Haemoglobin", 350), ("13.0 - 17.0", 500)],
    ]])
    with fitz.open(path) as document:
        rows = _parse_pdf_document(document)
    assert [(row["name"], row["value"], row["unit"], row["refMin"], row["refMax"]) for row in rows] == [
        ("Haemoglobin", 15.2, "g/dL", 13.0, 17.0),
    ]


def test_header_alias_variants_are_recognized_with_different_column_orders():
    cases = [
        (("Test", "Result", "Units", "Normal Range"), ("Haemoglobin", "15.2", "g/dL", "13.0 - 17.0")),
        (("Parameter", "Observed Value", "Unit", "Reference Range"), ("HbA1c", "5.4", "%", "4.5 - 5.5")),
        (("Investigation", "Value", "Units", "Biological Reference Interval"), ("MCV", "80", "fL", "81 - 101")),
    ]
    for headers, data in cases:
        words = []
        for text, x in zip(headers, (20, 230, 420, 530)):
            words.append((x, 10, x + max(24, len(text) * 5), 18, text, None))
        for text, x in zip(data, (20, 230, 420, 530)):
            words.append((x, 50, x + max(24, len(text) * 5), 58, text, None))
        rows = _parse_spatial_rows(words)
        assert len(rows) == 1
        assert rows[0]["value"] == float(data[1])
        assert rows[0]["refMin"] is not None and rows[0]["refMax"] is not None


def test_wrapped_biological_reference_interval_header_is_joined_by_position():
    words = [
        (20, 10, 42, 18, "Test", None),
        (140, 10, 185, 18, "Result", None),
        (260, 10, 290, 18, "Units", None),
        (370, 10, 425, 18, "Biological", None),
        (370, 32, 420, 40, "Reference", None),
        (425, 32, 465, 40, "Interval", None),
        (20, 75, 70, 83, "MCV", None),
        (140, 75, 155, 83, "88", None),
        (260, 75, 275, 83, "fL", None),
        (370, 75, 392, 83, "81", None),
        (398, 75, 402, 83, "-", None),
        (408, 75, 435, 83, "101", None),
    ]
    rows = _parse_spatial_rows(words)
    assert len(rows) == 1
    assert (rows[0]["name"], rows[0]["value"], rows[0]["refMin"], rows[0]["refMax"]) == (
        "MCV", 88.0, 81.0, 101.0,
    )


def test_headerless_spatial_inference_supports_reordered_columns_and_partial_rows():
    from routes.report import _uncertain_fields_for_item

    words = [
        (20, 10, 45, 18, "15.2", None),
        (180, 10, 235, 18, "Haemoglobin", None),
        (400, 10, 455, 18, "13.0", None),
        (460, 10, 466, 18, "-", None),
        (470, 10, 500, 18, "17.0", None),
        (620, 10, 650, 18, "g/dL", None),
        (20, 50, 65, 58, "HbA1c", None),
        (180, 50, 205, 58, "5.4", None),
        (400, 50, 410, 58, "%", None),
    ]
    rows = _parse_spatial_rows(words)
    by_name = {row["name"]: row for row in rows}
    assert by_name["Haemoglobin"]["value"] == 15.2
    assert by_name["Haemoglobin"]["unit"] == "g/dL"
    assert (by_name["Haemoglobin"]["refMin"], by_name["Haemoglobin"]["refMax"]) == (13.0, 17.0)
    assert by_name["HbA1c"]["value"] == 5.4
    assert by_name["HbA1c"]["refMin"] is None and by_name["HbA1c"]["refMax"] is None
    assert {"refMin", "refMax"}.issubset(_uncertain_fields_for_item(by_name["HbA1c"]))


def test_headerless_ambiguous_measurement_is_flagged_for_review():
    from routes.report import _uncertain_fields_for_item

    words = [
        (10, 10, 95, 18, "Haemoglobin", 95),
        (150, 10, 180, 18, "15.2", 95),
        (205, 10, 235, 18, "16.2", 95),
        (260, 10, 290, 18, "g/dL", 95),
        (350, 10, 410, 18, "13.0 - 17.0", 95),
    ]
    rows = _parse_spatial_rows(words)
    row = next(item for item in rows if item["name"] == "Haemoglobin")
    assert row["measurementConflict"] is True
    assert "value" in _uncertain_fields_for_item(row)


def test_duplicate_merge_keeps_worst_observed_field_confidence():
    from routes.report import _merge_parameter_extractions

    searchable = {
        "name": "Haemoglobin", "value": 15.2, "unit": "g/dL", "refMin": 13, "refMax": 17,
        "extractionSource": "searchable_pdf",
        "fieldConfidence": {"measuredValue": None, "parameterName": None},
    }
    scanned = {
        "name": "Hemoglobin", "value": 15.2, "unit": "g/dL", "refMin": 13, "refMax": 17,
        "extractionSource": "tesseract_ocr",
        "fieldConfidence": {"measuredValue": 48, "parameterName": 97},
    }
    rows = _merge_parameter_extractions([searchable, scanned])
    assert len(rows) == 1
    assert rows[0]["extractionSource"] == "tesseract_ocr"
    assert rows[0]["fieldConfidence"]["measuredValue"] == 48
    assert rows[0]["fieldConfidence"]["parameterName"] == 97


def test_complete_reported_range_survives_a_malformed_duplicate_extraction():
    from routes.report import _merge_parameter_extractions

    rows = _merge_parameter_extractions([
        {
            "name": "Hemoglobin", "value": 11.0, "unit": "g/dL", "refMin": 12.0, "refMax": 17.5,
            "extractionSource": "tesseract_ocr", "fieldConfidence": {
                "measuredValue": 96, "unit": 96, "referenceMin": 91, "referenceMax": 96,
            },
        },
        {
            "name": "Hemoglobin", "value": 11.0, "unit": "g/dL", "refMin": None, "refMax": None,
            "extractionSource": "plain_text", "malformedRange": True,
            "uncertainFields": ["refMin", "refMax"],
        },
    ])

    assert len(rows) == 1
    assert rows[0]["refMin"] == 12.0
    assert rows[0]["refMax"] == 17.5
    assert _uncertain_fields_for_item(rows[0]).isdisjoint({"refMin", "refMax"})

    rows[0]["refMax"] = None
    assert {"refMin", "refMax"}.issubset(_uncertain_fields_for_item(rows[0]))


def test_multi_page_duplicate_and_conflicting_rows_are_safely_merged(tmp_path):
    import fitz
    from routes.report import _parse_pdf_document
    from routes.report import _uncertain_fields_for_item

    path = tmp_path / "multi_page_conflict.pdf"
    header = [("Test", 25), ("Result", 220), ("Units", 370), ("Normal Range", 500)]
    _write_coordinate_layout_pdf(path, [
        [header, [("Haemoglobin", 25), ("15.2", 220), ("g/dL", 370), ("13.0 - 17.0", 500)]],
        [header, [("Haemoglobin", 25), ("16.2", 220), ("g/dL", 370), ("13.0 - 17.0", 500)],
         [("RBC", 25), ("4.7", 220), ("10^6/uL", 370), ("4.0 - 5.5", 500)]],
        [header, [("Haemoglobin", 25), ("15.2", 220), ("g/dL", 370), ("13.0 - 17.0", 500)]],
    ])
    with fitz.open(path) as document:
        rows = _parse_pdf_document(document)
    assert len(rows) == 2
    haemoglobin = next(row for row in rows if row["name"] == "Haemoglobin")
    assert haemoglobin["value"] == 15.2
    assert haemoglobin["associationConflict"] is True
    assert "value" in _uncertain_fields_for_item(haemoglobin)
    assert len(haemoglobin["conflictingExtractions"]) == 1


def test_scanned_pdf_with_compound_header_aliases_is_coordinate_parsed(tmp_path):
    import fitz
    from routes.report import _parse_pdf_document

    path = tmp_path / "scanned_aliases.pdf"
    _write_coordinate_layout_pdf(path, [[
        [("Parameter", 25), ("Observed Value", 220), ("Units", 390), ("Normal Range", 515)],
        [("MCV", 25), ("88", 220), ("fL", 390), ("81 - 101", 515)],
    ]], scanned=True)
    with fitz.open(path) as document:
        rows = _parse_pdf_document(document)
    assert len(rows) == 1
    assert rows[0]["name"].casefold() == "mcv"
    assert rows[0]["value"] == 88.0
    assert rows[0]["unit"].casefold() == "fl"
    assert (rows[0]["refMin"], rows[0]["refMax"]) == (81.0, 101.0)


def test_single_step_analysis_returns_reliable_and_uncertain_rows_without_marking_verification():
    result = run_report_analysis({
        "extractedText": "Haemoglobin 15 g/dL 13-17\nMCV 80 fL",
    })
    haemoglobin, mcv = result["parameters"]
    assert result["type"] == "medical_report"
    assert (haemoglobin["value"], haemoglobin["status"], haemoglobin["isUncertain"]) == (15, "normal", False)
    assert (mcv["value"], mcv["status"], mcv["isUncertain"]) == (80, "unable_to_interpret", True)
    assert mcv["measurementUnverified"] is False
    assert result["summary"]["total"] == 2
    assert result["summary"]["normal"] == 1
    assert result["summary"]["unableToInterpret"] == 1
    assert "mlPrediction" not in result
    assert all("userVerified" not in parameter for parameter in result["parameters"])
    assert all(isinstance(parameter["originalExtraction"], dict) for parameter in result["parameters"])


def test_low_confidence_measured_value_is_returned_but_not_interpreted(monkeypatch):
    import routes.report as report_route
    from PIL import Image
    row = _spatial_confidence_row(value_conf=40)
    monkeypatch.setattr(report_route, "decode_image", lambda *_args, **_kwargs: (Image.new("RGB", (1, 1)), None))
    monkeypatch.setattr(report_route, "_parse_tesseract_image", lambda _image, morphology=None: [row])
    result = report_route.run_report_analysis({"file": {"mimeType": "image/png"}})
    parameter = result["parameters"][0]
    assert parameter["value"] == 15.0
    assert parameter["measurementUnverified"] is True
    assert parameter["isUncertain"] is True
    assert parameter["status"] == "unable_to_interpret"
    assert "userVerified" not in parameter


def test_partial_report_keeps_values_without_units_or_reference_ranges():
    rows = _parse_text_parameters("HbA1c 5.6%\nHaemoglobin 15.2\nWBC 7.1 10^3/uL")
    assert [(row["name"], row["value"]) for row in rows] == [
        ("HbA1c", 5.6), ("Haemoglobin", 15.2), ("WBC", 7.1),
    ]
    result = run_report_analysis({"extractedText": "HbA1c 5.6%\nHaemoglobin 15.2"})
    assert result["summary"]["total"] == 2
    assert all(parameter["isUncertain"] for parameter in result["parameters"])
    assert "mlPrediction" not in result


def test_same_workflow_for_partial_and_complete_panels(monkeypatch, tmp_path):
    from pathlib import Path
    from unittest.mock import Mock
    from models import registry

    loader = Mock(side_effect=AssertionError("Unexpected classifier access"))
    monkeypatch.setattr(Config, "REPORT_MODEL_PATH", tmp_path / "absent.pkl")
    monkeypatch.setattr(registry, "get_report_model", loader)
    panel = (Path(__file__).parent / "tests/fixtures/complete_panel.txt").read_text(encoding="utf8")
    complete = run_report_analysis({"text": panel})
    partial = run_report_analysis({"text": panel.splitlines()[0]})
    assert len(complete["parameters"]) == 25
    assert partial["parameters"] == complete["parameters"][:1]
    assert complete.keys() == partial.keys()
    assert not any(key.startswith("mlPrediction") for key in complete)
    loader.assert_not_called()


def test_partial_report_is_classified_independently_without_aggregate_prediction():
    rows = [
        "RBC 4.7 10^6/uL", "WBC 7.2 10^3/uL", "Platelets 250 10^3/uL",
        "Glucose 90 mg/dL", "Creatinine 0.9 mg/dL", "BUN 14 mg/dL",
        "Sodium 140 mmol/L", "Potassium 4.1 mmol/L", "Cholesterol 180 mg/dL",
        "Triglycerides 120 mg/dL", "HbA1c 5.4 %", "MCV 88 fL",
        "MCHC 33 g/dL", "MCH 29 pg", "Neutrophils 55 %",
        "Lymphocytes 35 %", "Monocytes 5 %", "Eosinophils 3 %",
        "Basophils 1 %", "ALT 25 U/L", "AST 24 U/L",
        "Bilirubin 0.8 mg/dL", "Uric Acid 5.1 mg/dL",
    ]
    result = run_report_analysis({"extractedText": "\n".join(rows)})

    assert result["summary"]["total"] == 23
    assert "mlPrediction" not in result
    assert all(parameter["status"] == "unable_to_interpret" for parameter in result["parameters"])
    assert all(parameter["value"] is not None for parameter in result["parameters"])
    assert all(parameter["measurementUnverified"] is False for parameter in result["parameters"])


def _spatial_confidence_row(*, value_conf=95, unit_conf=95, minimum_conf=95, maximum_conf=95, name_conf=95, value="15.0", interval="13.0 - 17.0", source_conf=95):
    words = [
        (10, 10, 40, 18, "Test", 95), (120, 10, 160, 18, "Result", 95),
        (200, 10, 225, 18, "Unit", 95), (280, 10, 335, 18, "Reference", 95),
        (340, 10, 375, 18, "Range", 95),
        (10, 50, 95, 58, "Haemoglobin", name_conf),
        (200, 50, 230, 58, "g/dL", unit_conf),
    ]
    for i, part in enumerate(value.split()):
        words.append((120+i*35, 50, 150+i*35, 58, part, value_conf))
    parts = interval.split()
    if len(parts) == 3:
        words.extend([
            (280, 50, 300, 58, parts[0], minimum_conf),
            (305, 50, 310, 58, parts[1], 95),
            (315, 50, 335, 58, parts[2], maximum_conf),
        ])
    else:
        words.append((280, 50, 335, 58, interval, min(minimum_conf, maximum_conf)))
    if source_conf is None:
        words = [(*word[:5], None) for word in words]
    return _parse_spatial_rows(words)[0]


def test_field_confidence_low_value_is_not_masked_by_high_confidence_name():
    row = _spatial_confidence_row(name_conf=99, value_conf=40)
    assert row["fieldConfidence"]["parameterName"] == 99
    assert row["fieldConfidence"]["measuredValue"] == 40
    assert "value" in _uncertain_fields_for_item(row)


def test_field_confidence_high_value_low_range_requires_review():
    row = _spatial_confidence_row(value_conf=99, minimum_conf=45, maximum_conf=95)
    review = _uncertain_fields_for_item(row)
    assert "refMin" in review
    assert "value" not in review


def test_range_without_visible_separator_is_malformed_and_requires_review():
    row = _spatial_confidence_row(interval="13.0 17.0")
    assert row["refMin"] is None and row["refMax"] is None
    assert row["malformedRange"] is True
    assert {"refMin", "refMax"}.issubset(_uncertain_fields_for_item(row))


def test_suspicious_decimal_scale_triggers_review_without_changing_value():
    row = _spatial_confidence_row(value="135", value_conf=99, interval="13.0 - 17.0")
    assert row["value"] == 135
    assert row["ambiguousDecimal"] is True
    assert "value" in _uncertain_fields_for_item(row)


def test_conflicting_measured_tokens_are_preserved_but_flagged():
    row = _spatial_confidence_row(value="15.0 16.0", value_conf=99)
    assert row["value"] == 15.0
    assert row["measurementConflict"] is True
    assert "value" in _uncertain_fields_for_item(row)


def test_low_confidence_unit_requires_review():
    row = _spatial_confidence_row(unit_conf=50)
    assert row["fieldConfidence"]["unit"] == 50
    assert "unit" in _uncertain_fields_for_item(row)


def test_high_confidence_scanned_and_searchable_rows_do_not_receive_false_ocr_flags():
    scanned = _spatial_confidence_row()
    assert scanned["extractionSource"] == "tesseract_ocr"
    assert scanned["fieldConfidence"]["measuredValue"] == 95
    assert not _uncertain_fields_for_item(scanned)

    searchable = _spatial_confidence_row(source_conf=None)
    assert searchable["extractionSource"] == "searchable_pdf"
    assert all(score is None for score in searchable["fieldConfidence"].values())
    assert not _uncertain_fields_for_item(searchable)


def test_partial_extraction_does_not_predict_with_aggregate_classifier():
    import routes.report as report_route
    result = report_route.run_report_analysis({"extractedText": "Haemoglobin 15.2 g/dL 13-17"})
    assert result["parameters"][0]["value"] == 15.2
    assert "mlPrediction" not in result


def test_run_report_analysis_backward_compatible_schema():
    sample_text = (
        "Hemoglobin : 8.5 g/dL (12.0 - 17.5)\n"
        "WBC : 14.2 thousand/uL (4.0 - 11.0)\n"
        "Platelets : 220 thousand/uL (150 - 450)\n"
        "Glucose : 210 mg/dL (70 - 100)\n"
        "HbA1c : 8.9 % (4.0 - 5.7)\n"
    )
    res = run_report_analysis({"extractedText": sample_text})
    assert res is not None
    assert res["type"] == "medical_report"
    assert res["provider"] == "ml-service"
    assert res["urgencyLevel"] == "unknown"
    assert "Urgency was not assessed" in res["nextStep"]
    assert "summary" in res and res["summary"]["total"] >= 3
    assert "parameters" in res and len(res["parameters"]) >= 3
    assert "mlPrediction" not in res
    assert "explanation" in res and "nextStep" in res and "disclaimer" in res


def test_unreadable_report_returns_specific_extraction_error():
    client = create_app(Config()).test_client()
    response = client.post("/analyze", json={
        "task": "medical_report",
        "extractedText": "",
    })
    assert response.status_code == 422
    assert response.get_json()["code"] == "REPORT_TEXT_UNREADABLE"


def test_health_endpoint_reports_ready():
    app = create_app()
    client = app.test_client()
    resp = client.get("/health")
    assert resp.status_code == 200
    data = resp.get_json()
    assert "report" not in data["models"]
    assert data["report_analysis"] == "deterministic"
    assert "metadata" not in data


def _small_lab_pdf(page_count=1, text="Haemoglobin 15 g/dL 13-17"):
    import fitz
    document = fitz.open()
    for _ in range(page_count):
        page = document.new_page()
        if text:
            page.insert_text((40, 50), text)
    payload = document.tobytes()
    document.close()
    return payload


def _pdf_upload_payload(pdf_bytes, mime_type="application/pdf"):
    import base64
    return {
        "task": "medical_report",
        "file": {"mimeType": mime_type, "contentBase64": base64.b64encode(pdf_bytes).decode("ascii")},
    }


def test_scanned_report_configures_ocr_before_first_coordinate_pass(monkeypatch):
    from pathlib import Path
    import pytesseract
    from utils.preprocessing import configure_tesseract

    monkeypatch.setattr(pytesseract.pytesseract, "tesseract_cmd", "tesseract")
    assert configure_tesseract()
    monkeypatch.setenv("TESSERACT_CMD", pytesseract.pytesseract.tesseract_cmd)
    monkeypatch.setenv("PATH", "")
    pytesseract.pytesseract.tesseract_cmd = "tesseract"
    scan = Path(__file__).parent / "tests" / "fixtures" / "scanned_cbc.pdf"
    response = create_app(Config()).test_client().post("/analyze", json=_pdf_upload_payload(scan.read_bytes()))
    assert response.status_code == 200
    assert [row["value"] for row in response.get_json()["parameters"]] == [15.0, 4.72, 300000.0, 5.4]


def test_unavailable_ocr_is_not_an_unreadable_report(monkeypatch):
    monkeypatch.setenv("TESSERACT_CMD", "missing-tesseract-test-executable")
    client = create_app(Config()).test_client()
    response = client.post("/analyze", json=_pdf_upload_payload(_small_lab_pdf(text="")))
    assert response.status_code == 503
    assert response.get_json()["code"] == "OCR_UNAVAILABLE"
    assert client.post("/analyze", json=_pdf_upload_payload(_small_lab_pdf())).status_code == 200


def test_ml_upload_validation_accepts_pdf_and_rejects_malformed_or_spoofed_uploads():
    client = create_app(Config()).test_client()
    valid = client.post("/analyze", json=_pdf_upload_payload(_small_lab_pdf()))
    assert valid.status_code == 200
    row = valid.get_json()["parameters"][0]
    assert (row["value"], row["unit"], row["refMin"], row["refMax"]) == (15.0, "g/dL", 13.0, 17.0)

    malformed = _pdf_upload_payload(_small_lab_pdf())
    malformed["file"]["contentBase64"] = "%%%"
    assert client.post("/analyze", json=malformed).status_code == 400
    spoofed = _pdf_upload_payload(_small_lab_pdf(), "image/png")
    assert client.post("/analyze", json=spoofed).status_code == 415


def test_ml_upload_limits_reject_bytes_pdf_pages_and_image_pixels():
    import base64
    import io
    import fitz
    from PIL import Image

    class SmallLimitsConfig(Config):
        MAX_UPLOAD_BYTES = 100_000
        MAX_PDF_PAGES = 1
        MAX_IMAGE_PIXELS = 16

    client = create_app(SmallLimitsConfig()).test_client()
    too_many_pages = client.post("/analyze", json=_pdf_upload_payload(_small_lab_pdf(page_count=2)))
    assert too_many_pages.status_code == 413

    image_bytes = io.BytesIO()
    Image.new("RGB", (5, 5), "white").save(image_bytes, format="PNG")
    too_many_pixels = client.post("/analyze", json=_pdf_upload_payload(image_bytes.getvalue(), "image/png"))
    assert too_many_pixels.status_code == 413

    class SmallPdfRasterLimitConfig(Config):
        MAX_UPLOAD_BYTES = 100_000
        MAX_PDF_PAGES = 20
        MAX_IMAGE_PIXELS = 1_000

    wide_page_doc = fitz.open()
    wide_page_doc.new_page(width=20, height=20)
    wide_page_bytes = wide_page_doc.tobytes()
    wide_page_doc.close()
    raster_limited_client = create_app(SmallPdfRasterLimitConfig()).test_client()
    too_many_pdf_pixels = raster_limited_client.post("/analyze", json=_pdf_upload_payload(wide_page_bytes))
    assert too_many_pdf_pixels.status_code == 413

    oversized = _pdf_upload_payload(_small_lab_pdf())
    oversized["file"]["contentBase64"] = base64.b64encode(b"%PDF-" + b"x" * 120_000).decode("ascii")
    assert client.post("/analyze", json=oversized).status_code == 413


def test_internal_health_is_restricted_and_exposes_build_startup_identity():
    class RestrictedHealthConfig(Config):
        API_KEY = "internal-test-key"

    client = create_app(RestrictedHealthConfig()).test_client()
    assert client.get("/internal/health").status_code == 401
    response = client.get("/internal/health", headers={"Authorization": "Bearer internal-test-key"})
    assert response.status_code == 200
    payload = response.get_json()
    assert payload["version"] == RestrictedHealthConfig.SERVICE_VERSION
    assert payload["build_id"] and payload["startup_id"] and payload["started_at"]
    assert payload["process_id"] > 0


def test_ml_cors_only_allows_configured_frontend_origins():
    class TrustedOriginConfig(Config):
        CORS_ORIGINS = ("https://trusted.frontend.example",)

    client = create_app(TrustedOriginConfig()).test_client()
    allowed = client.options("/analyze", headers={
        "Origin": "https://trusted.frontend.example",
        "Access-Control-Request-Method": "POST",
    })
    assert allowed.headers.get("Access-Control-Allow-Origin") == "https://trusted.frontend.example"
    denied = client.options("/analyze", headers={
        "Origin": "https://untrusted.example",
        "Access-Control-Request-Method": "POST",
    })
    assert denied.headers.get("Access-Control-Allow-Origin") is None


def test_processing_budget_ocr_timeout_and_concurrency_limits(monkeypatch):
    import threading
    import time
    import pytesseract
    import routes.report as report_route
    real_report_analysis = report_route.run_report_analysis

    class ShortBudgetConfig(Config):
        PROCESSING_BUDGET_SECONDS = 0.01

    monkeypatch.setattr(report_route, "run_report_analysis", lambda _data: (time.sleep(0.03) or {"parameters": []}))
    timeout_client = create_app(ShortBudgetConfig()).test_client()
    timed_out = timeout_client.post("/analyze", json={"task": "medical_report", "extractedText": "report text"})
    assert timed_out.status_code == 504

    monkeypatch.setattr(report_route, "run_report_analysis", real_report_analysis)
    timeout_ocr = lambda *args, **kwargs: (_ for _ in ()).throw(RuntimeError("Tesseract process timeout"))
    monkeypatch.setattr(pytesseract, "image_to_data", timeout_ocr)
    monkeypatch.setattr(pytesseract, "image_to_string", timeout_ocr)
    ocr_client = create_app(Config()).test_client()
    ocr_timeout = ocr_client.post("/analyze", json=_pdf_upload_payload(_small_lab_pdf(text="")))
    assert ocr_timeout.status_code == 504

    class SingleSlotConfig(Config):
        MAX_CONCURRENT_REQUESTS = 1
        PROCESSING_BUDGET_SECONDS = 3

    entered, release = threading.Event(), threading.Event()
    def blocked_analysis(_data):
        entered.set()
        release.wait(2)
        return {"parameters": []}

    monkeypatch.setattr(report_route, "run_report_analysis", blocked_analysis)
    app = create_app(SingleSlotConfig())
    first_result = {}
    def first_request():
        with app.test_client() as client:
            first_result["response"] = client.post("/analyze", json={"task": "medical_report", "extractedText": "text"})

    thread = threading.Thread(target=first_request)
    thread.start()
    assert entered.wait(2)
    with app.test_client() as client:
        busy = client.post("/analyze", json={"task": "medical_report", "extractedText": "text"})
    release.set()
    thread.join(3)
    assert busy.status_code == 503
    assert busy.get_json()["code"] == "ML_BUSY"
    assert first_result["response"].status_code == 200


if __name__ == "__main__":
    import pytest
    raise SystemExit(pytest.main([__file__]))
