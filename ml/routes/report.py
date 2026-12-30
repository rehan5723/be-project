"""Extract and interpret individual lab results using deterministic interval comparisons."""

import re
import logging
from statistics import median
from typing import Optional

from flask import Blueprint, current_app, g, has_app_context, has_request_context
from config import Config
from utils.lab_values import (
    BOUND, MEASUREMENT, NUMBER, OPERATOR, UNIT, number, parse_reference,
    comparison_identity, comparison_scales, unit_scale,
)
from utils.preprocessing import (
    classify_parameter,
    canonicalise_parameter_name,
    normalize_lab_name,
    decode_image,
    decode_pdf_text,
    run_image_ocr,
    _ALIAS_MAP,
)
from service_errors import ProcessingTimeoutError, ServiceRequestError

logger = logging.getLogger(__name__)
report_bp = Blueprint("report", __name__)

DISCLAIMER = (
    "AI-assisted information only. "
    "This is not a medical diagnosis — always consult a qualified healthcare professional."
)


class ReportTextUnreadableError(Exception):
    """Raised when OCR/text extraction produces no interpretable lab parameters."""


# ── Core logic (called from app.py dispatch) ──────────────────────────────────


def run_report_analysis(data: dict) -> dict:
    """Compare every readable result independently against its printed interval."""
    file_payload = data.get("file")
    direct_text = data.get("extractedText") or data.get("text")
    morphology = []
    parameters = _extract_parameters(file_payload, direct_text=direct_text, morphology=morphology)

    if not parameters:
        logger.warning("[report] No parameters extracted by ML/OCR")
        raise ReportTextUnreadableError("No laboratory parameters could be read from this report.")

    high   = [p for p in parameters if p["status"] == "high"]
    low    = [p for p in parameters if p["status"] == "low"]
    normal = [p for p in parameters if p["status"] == "normal"]
    unable = [p for p in parameters if p["status"] == "unable_to_interpret"]

    simple_explanation = _build_explanation(high, low, normal, unable)
    return {
        "type": "medical_report",
        "provider": "ml-service",
        "urgencyLevel": "unknown",
        "summary": {
            "total":       len(parameters),
            "normal":      len(normal),
            "low":         len(low),
            "high":        len(high),
            "unableToInterpret": len(unable),
        },
        "parameters": parameters,
        "morphology": morphology,
        "explanation": {"simple": simple_explanation},
        "nextStep": "Urgency was not assessed. Follow any urgent instructions on the original report "
                    "and review the results with a qualified healthcare professional.",
        "disclaimer": DISCLAIMER,
    }


# ── Helpers ───────────────────────────────────────────────────────────────────

def _collect_morphology(text, findings):
    if findings is None:
        return
    for line in text.splitlines():
        match = re.fullmatch(
            r"\s*((?:(?:RBCs?|WBCs?|platelets?|red cells?|white cells?)\s+)?morphology|peripheral (?:blood )?smear"
            r"|(?:RBCs?|WBCs?|platelets?)(?=\s*[:|]))"
            r"(?:\s*[:|=-]\s*|\s+)([a-z].*)", line, re.I)
        if match:
            finding = f"{match[1]}: {match[2].strip()}"
            if finding not in findings:
                findings.append(finding)


def _extract_parameters(file_payload: Optional[dict], *, direct_text: Optional[str] = None, morphology=None) -> list:
    """
    Extract numeric lab values from the report (PDF or image, or direct extractedText) and classify each one.
    """
    extracted_items: list[dict] = []

    if direct_text:
        _collect_morphology(direct_text, morphology)
        extracted_items = _parse_text_parameters(direct_text)
    elif file_payload:
        mime = file_payload.get("mimeType", "")
        if mime == "application/pdf":
            import base64
            import fitz

            try:
                pdf_bytes = base64.b64decode(file_payload["contentBase64"])
                with fitz.open(stream=pdf_bytes, filetype="pdf") as document:
                    logger.info("[report] PDF received: bytes=%d pages=%d", len(pdf_bytes), len(document))
                    extracted_items = _parse_pdf_document(document, morphology)
            except ServiceRequestError:
                raise
            except Exception:
                logger.exception("[report] Coordinate PDF extraction failed; using text fallback")
            if not extracted_items:
                fallback_text = decode_pdf_text(
                    file_payload,
                    ocr_timeout_seconds=_ocr_timeout_seconds(),
                )
                logger.info("[report] PDF text fallback: chars=%d", len(fallback_text))
                _collect_morphology(fallback_text, morphology)
                extracted_items = _parse_text_parameters(fallback_text)
        elif mime.startswith("image/"):
            # Image-based report: run OCR at full resolution
            logger.info("[report] Image report received — running Tesseract OCR")
            pil_img, _ = decode_image(file_payload, target_size=None)
            if pil_img:
                with pil_img:
                    extracted_items = _parse_tesseract_image(pil_img, morphology)
                    if not extracted_items:
                        text = run_image_ocr(pil_img, timeout_seconds=_ocr_timeout_seconds())
                        _collect_morphology(text, morphology)
                        extracted_items = _parse_text_parameters(text)
        elif file_payload.get("text") or file_payload.get("content"):
            text = file_payload.get("text") or file_payload.get("content")
            _collect_morphology(text, morphology)
            extracted_items = _parse_text_parameters(text)
        else:
            logger.warning("[report] Unsupported mime type for report: %s", mime)
            return []
    else:
        return []

    extracted_items = _merge_parameter_extractions(extracted_items)
    if not extracted_items:
        logger.warning("[report] Extraction stage produced zero parameter rows")
        return []
    logger.info("[report] Raw extraction produced %d candidate rows", len(extracted_items))

    # Classify each extracted parameter
    classified = []
    for item in extracted_items:
        canon = _measurement_key(item)

        param = classify_parameter(
            name=item["name"],
            value=item["value"],
            unit=item.get("unit", ""),
            ref_min=item.get("refMin"),
            ref_max=item.get("refMax"),
            value_operator=item.get("valueOperator", "="),
            ref_min_operator=item.get("refMinOperator") or "≥",
            ref_max_operator=item.get("refMaxOperator") or "≤",
            reference_unit=item.get("referenceUnit"),
        )
        param["rawValue"] = item.get("rawValue", str(item["value"]))
        param["rawReference"] = item.get("rawReference", "")
        original = {
            "name": item["name"], "value": item["value"], "unit": item.get("unit", ""),
            "refMin": item.get("refMin"), "refMax": item.get("refMax"),
            "confidence": item.get("confidence"),
            "fieldConfidence": item.get("fieldConfidence"),
            **({"initialOcrScores": item["initialOcrScores"]} if item.get("initialOcrScores") else {}),
            **({"initialOcrUnit": item["initialOcrUnit"]} if item.get("initialOcrUnit") else {}),
            **({"initialOcrName": item["initialOcrName"]} if item.get("initialOcrName") else {}),
            **({"initialOcrReference": item["initialOcrReference"]} if item.get("initialOcrReference") else {}),
            "associationConflict": item.get("associationConflict", False),
            "conflictingFields": item.get("conflictingFields", []),
            "conflictingExtractions": item.get("conflictingExtractions", []),
            "measurementConflict": item.get("measurementConflict", False),
            "candidateValues": item.get("candidateValues", []),
        }
        for field in ("rawValue", "rawReference", "valueOperator", "refMinOperator", "refMaxOperator", "referenceUnit"):
            original[field] = param[field]
        param["originalExtraction"] = original
        uncertain_fields = _uncertain_fields_for_item(item)
        scales = comparison_scales(canon, param["unit"], param["referenceUnit"])
        if not scales or param.get("unitScaleConflict"):
            uncertain_fields.add("unit")
        if param["status"] == "unable_to_interpret" and not uncertain_fields:
            uncertain_fields.add("comparison")
        param["uncertainFields"] = sorted(uncertain_fields)
        param["isUncertain"] = bool(uncertain_fields)
        param["measurementUnverified"] = param["valueOperator"] != "=" or item["value"] < 0 or bool(
            uncertain_fields.intersection({"name", "value", "unit"})
        )
        if param["isUncertain"]:
            param["status"] = "unable_to_interpret"
            if item.get("associationConflict"):
                param["reasonCode"] = "CONFLICTING_EXTRACTIONS"
            elif item.get("measurementConflict") or item.get("ambiguousDecimal"):
                param["reasonCode"] = "AMBIGUOUS_MEASUREMENT"
            elif item.get("malformedRange"):
                param["reasonCode"] = "INVALID_REFERENCE_RANGE"
            elif not param["reasonCode"]:
                param["reasonCode"] = ("LOW_OCR_CONFIDENCE" if item.get("extractionSource") == "tesseract_ocr"
                                       else "UNCERTAIN_EXTRACTION")
        classified.append(param)

    logger.info("[report] Parameter recognition retained %d unique rows", len(classified))
    return classified


OCR_FIELD_UNCERTAIN_THRESHOLD = 75
DECIMAL_SCALE_UNCERTAINTY_FACTOR = 5


def _remaining_processing_seconds() -> float:
    if has_request_context():
        deadline = getattr(g, "ml_processing_deadline", None)
        if deadline is not None:
            import time
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise ProcessingTimeoutError()
            return remaining
    if has_app_context():
        return float(current_app.config.get("PROCESSING_BUDGET_SECONDS", 55))
    return float(Config.PROCESSING_BUDGET_SECONDS)


def _ocr_timeout_seconds() -> float:
    if has_app_context():
        configured = float(current_app.config.get("OCR_TIMEOUT_SECONDS", 20))
    else:
        configured = float(Config.OCR_TIMEOUT_SECONDS)
    return min(configured, _remaining_processing_seconds())


def _uncertain_fields_for_item(item: dict) -> set[str]:
    """Return fields whose OCR or structure is not reliable enough to interpret."""
    uncertain_fields = set(item.get("uncertainFields", []))
    field_targets = {
        "parameterName": "name", "measuredValue": "value", "unit": "unit",
        "referenceMin": "refMin", "referenceMax": "refMax",
    }
    if item.get("extractionSource") == "tesseract_ocr":
        for source_field, target_field in field_targets.items():
            confidence = (item.get("fieldConfidence") or {}).get(source_field)
            if confidence is not None and confidence < OCR_FIELD_UNCERTAIN_THRESHOLD:
                uncertain_fields.add(target_field)
    if item.get("measurementConflict") or item.get("ambiguousDecimal"):
        uncertain_fields.add("value")
    if item.get("associationConflict"):
        uncertain_fields.update(item.get("conflictingFields", []))
    has_complete_reported_range = (
        item.get("refMin") is not None
        and item.get("refMax") is not None
        and item["refMin"] <= item["refMax"]
    )
    if item.get("malformedRange") and not has_complete_reported_range:
        uncertain_fields.update(("refMin", "refMax"))
    if item.get("refMin") is not None and item.get("refMax") is not None and not has_complete_reported_range:
        uncertain_fields.update(("refMin", "refMax"))
    if not item.get("unit"):
        uncertain_fields.add("unit")
    if item.get("refMin") is None and item.get("refMax") is None:
        uncertain_fields.update(("refMin", "refMax"))
    return uncertain_fields


def _parse_pdf_document(document, morphology=None) -> list[dict]:
    """Extract tabular rows by page coordinates; OCR sparse/scanned pages as needed."""
    import io

    extracted = []
    searchable_backgrounds = set()
    for page in document:
        words = page.get_text("words")
        page_text = page.get_text()
        logger.info("[report] PDF page words=%d", len(words))
        if len(words) >= 8:
            page_items = _parse_spatial_rows([
                (w[0], w[1], w[2], w[3], w[4], None) for w in words
            ], morphology)
        else:
            page_items = []
            _collect_morphology(page_text, morphology)
        text_items = _parse_text_parameters(page_text)
        # A page can contain selectable headings but a scanned table body.
        # Repeated letterhead on a searchable explanatory page is not a
        # scanned table. New images, inline images and sparse pages still
        # require OCR, even if the document already yielded measurements.
        background = None
        if len(words) >= 8:
            images = page.get_image_info(xrefs=True)
            if all(image["xref"] for image in images):
                background = tuple((image["xref"], tuple(image["bbox"])) for image in images)
        if page_items or text_items:
            if background is not None:
                searchable_backgrounds.add(background)
        elif background not in searchable_backgrounds:
            from PIL import Image

            pix = page.get_pixmap(dpi=250, alpha=False)
            with Image.open(io.BytesIO(pix.tobytes("png"))) as image:
                page_items = _parse_tesseract_image(image, morphology)
        # Always inspect PyMuPDF's plain text as an independent fallback. The
        # final merge detects disagreement instead of silently preferring one
        # extraction strategy.
        merged = _merge_parameter_extractions(page_items + text_items)
        logger.info("[report] PDF page retained rows=%d (coordinates=%d text=%d)", len(merged), len(page_items), len(text_items))
        extracted.extend(merged)
    return _merge_parameter_extractions(extracted)


def _measurement_key(item):
    name = item.get("name", "")
    return comparison_identity(canonicalise_parameter_name(name), name, item.get("unit"))


def _merge_parameter_extractions(items: list[dict]) -> list[dict]:
    """Merge duplicate analytes while retaining conflicting candidates as uncertain."""
    merged = {}
    numeric_fields = ("value", "refMin", "refMax")
    field_names = {"value": "value", "unit": "unit", "refMin": "refMin", "refMax": "refMax"}

    def same(field, left, right):
        if field == "unit":
            left_scale, right_scale = unit_scale(key, left), unit_scale(key, right)
            if left_scale and right_scale:
                return comparison_scales(key, left, right) is not None and left_scale[1] == right_scale[1]
            return str(left or "").strip() == str(right or "").strip()
        try:
            return float(left) == float(right)
        except (TypeError, ValueError):
            return left == right

    for item in items:
        key = _measurement_key(item)
        if not key:
            continue
        current = merged.get(key)
        if current is None:
            merged[key] = dict(item)
            continue

        conflicts = set(current.get("conflictingFields", []))
        alternatives = current.setdefault("conflictingExtractions", [])
        differing = []
        for field, op_key, default in (("value", "valueOperator", "="), ("refMin", "refMinOperator", "≥"),
                                       ("refMax", "refMaxOperator", "≤")):
            if item.get(field) is None:
                continue
            if current.get(field) is None:
                current[op_key] = item.get(op_key, default)
                if item.get("rawReference"):
                    current["rawReference"] = item["rawReference"]
            elif current.get(op_key, default) != item.get(op_key, default):
                differing.append(field)
        if current.get("referenceUnit") and item.get("referenceUnit") and not same(
            "unit", current["referenceUnit"], item["referenceUnit"]
        ):
            differing.append("unit")
        if item.get("referenceUnit") and not current.get("referenceUnit"):
            current["referenceUnit"] = item["referenceUnit"]
        for field in (*numeric_fields, "unit"):
            left, right = current.get(field), item.get(field)
            left_missing = left in (None, "")
            right_missing = right in (None, "")
            if left_missing and not right_missing:
                current[field] = right
            elif not left_missing and not right_missing and not same(field, left, right):
                differing.append(field_names[field])
        if differing:
            conflicts.update(differing)
            current["associationConflict"] = True
            current["conflictingFields"] = sorted(conflicts)
            alternative = {
                "name": item.get("name"), "value": item.get("value"),
                "unit": item.get("unit", ""), "refMin": item.get("refMin"),
                "refMax": item.get("refMax"), "extractionSource": item.get("extractionSource"),
            }
            for field in ("rawValue", "rawReference", "valueOperator", "refMinOperator", "refMaxOperator", "referenceUnit"):
                if field in item:
                    alternative[field] = item[field]
            if alternative not in alternatives:
                alternatives.append(alternative)
        # Retain the least certain observed OCR score for each field so a
        # duplicate high-scoring or searchable extraction cannot mask it.
        current_conf = current.get("fieldConfidence") or {}
        incoming_conf = item.get("fieldConfidence") or {}
        if current_conf or incoming_conf:
            fields = set(current_conf) | set(incoming_conf)
            current["fieldConfidence"] = {}
            for field in fields:
                scores = [score for score in (current_conf.get(field), incoming_conf.get(field)) if score is not None]
                current["fieldConfidence"][field] = min(scores) if scores else None
        source_priority = {"plain_text": 0, "searchable_pdf": 1, "tesseract_ocr": 2}
        if source_priority.get(item.get("extractionSource"), -1) > source_priority.get(current.get("extractionSource"), -1):
            current["extractionSource"] = item.get("extractionSource")
        if item.get("associationConflict"):
            current["associationConflict"] = True
            current["conflictingFields"] = sorted(
                set(current.get("conflictingFields", [])) | set(item.get("conflictingFields", []))
            )
            for alternative in item.get("conflictingExtractions", []):
                if alternative not in alternatives:
                    alternatives.append(alternative)
        for flag in ("malformedRange", "ambiguousDecimal", "measurementConflict"):
            current[flag] = bool(current.get(flag) or item.get(flag))
    return list(merged.values())


def _parse_tesseract_image(image, morphology=None) -> list[dict]:
    incomplete = []
    rows, text_height = _ocr_rows(image, morphology, incomplete)
    # Re-read only when the processing budget allows. Never fill missing
    # measurements or reconcile different results by choosing a higher score.
    # Enlarging already large glyphs can make Tesseract merge adjacent
    # limits. Use text size, independent of page format or analyte.
    scale = 0.75 if text_height > 32 else 1.28
    if 0 < text_height <= 15:
        # Small table text needs enough pixels to distinguish narrow unit glyphs.
        scale = 2.5
    size = tuple(max(1, round(side * scale)) for side in image.size)
    if (size[0] * size[1] <= Config.MAX_IMAGE_PIXELS
            and (incomplete or any(_needs_confirmation(row) for row in rows))
            and _remaining_processing_seconds() > _ocr_timeout_seconds() + 2):
        try:
            with image.resize(size) as resized:
                second, _ = _ocr_rows(resized)
                _confirm_ocr_fields(rows, second)
                if text_height <= 15:
                    _confirm_table_cells(image, rows, second, scale, text_height)
                _recover_skipped_rows(image, rows, incomplete, second, scale, text_height)
        except ServiceRequestError:
            logger.warning("[report] OCR confirmation unavailable; retaining uncertainty")
    return rows


def _recover_skipped_rows(image, rows, incomplete, second, scale, height):
    """Recover values missed by page segmentation only with matching cell OCR."""
    for name, y, unit, limits, displaced in incomplete[:4]:
        if _remaining_processing_seconds() < 4:
            break
        if any(row["name"] == name for row in rows):
            continue
        candidates = [r for r in second if r["name"] == name and r.get("_boxes", {}).get("value")]
        if len(candidates) != 1:
            continue
        candidate = candidates[0]
        box = tuple(round(v / scale) for v in candidate["_boxes"]["value"])
        if (abs((box[1] + box[3])/2 - y) > height / 2 or candidate["unit"] != unit
                or candidate.get("measurementConflict") or candidate.get("ambiguousDecimal")
                or not candidate.get("rawReference")):
            continue
        if displaced and displaced != candidate["rawValue"]:
            continue
        if limits:
            prior = parse_reference(limits)
            if any(prior.get(k) != candidate.get(k) for k in
                   ("refMin", "refMax", "refMinOperator", "refMaxOperator", "referenceUnit")):
                continue
        measured = _read_cell(image, box, round(height / 2), single_line=True)
        if not measured or measured[0] != candidate["rawValue"]:
            continue
        recovered = dict(candidate)
        score = candidate["fieldConfidence"].get("measuredValue")
        if score is not None and score < OCR_FIELD_UNCERTAIN_THRESHOLD:
            recovered["initialOcrScores"] = {"measuredValue": score}
            recovered["fieldConfidence"] = dict(candidate["fieldConfidence"], measuredValue=measured[1])
        recovered["_boxes"] = {key: tuple(round(v / scale) for v in bounds)
                               for key, bounds in candidate["_boxes"].items()}
        rows.append(recovered)
    if incomplete:
        rows.sort(key=lambda r: r.get("_boxes", {}).get("value", (0, 0))[1])


def _read_cell(image, box, padding, *, single_line=False):
    left, top, right, bottom = box
    bounds = (max(0, left-padding), max(0, top-padding),
              min(image.width, right+padding), min(image.height, bottom+padding))
    with image.crop(bounds) as cell:
        if 4 * cell.width * cell.height > Config.MAX_IMAGE_PIXELS:
            return None
        with cell.resize((2 * cell.width, 2 * cell.height)) as enlarged:
            data = run_image_ocr(enlarged, timeout_seconds=_ocr_timeout_seconds(), coordinates=True,
                                 single_line=single_line)
    tokens = [(word.strip(), float(score)) for word, score in zip(data["text"], data["conf"])
              if word.strip()]
    if not tokens or min(score for _, score in tokens) < OCR_FIELD_UNCERTAIN_THRESHOLD:
        return None
    return " ".join(word for word, _ in tokens), min(score for _, score in tokens)


def _confirm_table_cells(image, rows, second, scale, height):
    """Use local OCR to confirm a second reading of the same physical table row."""
    if not height:
        return
    attempts = 0
    for row in rows:
        box = row.get("_boxes", {}).get("value")
        if not box or row.get("measurementConflict"):
            continue
        matches = [other for other in second if other.get("_boxes", {}).get("value")
                   and all(abs(a - b / scale) < height / 2 for a, b in zip(box, other["_boxes"]["value"]))
                   and row["rawValue"] == other["rawValue"] and not _uncertain_fields_for_item(other)]
        if len(matches) != 1:
            continue
        other = matches[0]
        if attempts >= 3 or _remaining_processing_seconds() < 4:
            break
        if row["name"] != other["name"]:
            if row.get("ambiguousDecimal"):
                continue
            # Never replace a recognized test with another one.
            if (normalize_lab_name(row["name"]) in _ALIAS_MAP
                    or normalize_lab_name(other["name"]) not in _ALIAS_MAP
                    or any(row.get(k) != other.get(k) for k in
                           ("unit", "refMin", "refMax", "refMinOperator", "refMaxOperator", "referenceUnit"))):
                continue
            attempts += 1
            name = _read_cell(image, row["_boxes"]["name"], round(height))
            if name and name[0] == other["name"]:
                row["initialOcrName"] = row["name"]
                row["name"] = name[0]
                row["fieldConfidence"]["parameterName"] = name[1]
            continue
        # A wrapped unit and a dropped range must each have independent support.
        weak_range = row["rawReference"] and all(
            row["fieldConfidence"].get(k) is not None and row["fieldConfidence"][k] < 35
            for k in ("referenceMin", "referenceMax"))
        if ((row["rawReference"] and not weak_range) or not other.get("rawReference") or " " not in row["unit"]
                or "unit" not in _uncertain_fields_for_item(row)
                or not other["_boxes"].get("range") or not row["_boxes"].get("unit")):
            continue
        attempts += 1
        unit = _read_cell(image, row["_boxes"]["unit"], round(height))
        if not unit or "- " not in unit[0]:
            continue
        joined = unit[0].replace("- ", "")
        if (not unit_scale(_measurement_key(row), joined) or not other["unit"]
                or other["unit"] not in (joined, unit[0].split("- ")[-1])):
            continue
        bounds = tuple(round(v / scale) for v in other["_boxes"]["range"])
        limits = _read_cell(image, bounds, round(height))
        if not limits or parse_reference(limits[0]) != parse_reference(other["rawReference"]):
            continue
        if weak_range:
            if (other.get("ambiguousDecimal") or row.get("malformedRange")
                    or re.sub(r"[.\s]", "", limits[0]) != re.sub(r"[.\s]", "", row["rawReference"])):
                continue
            row["initialOcrReference"] = row["rawReference"]
            row["ambiguousDecimal"] = False
            row["uncertainFields"] = [k for k in row["uncertainFields"] if k != "value"]
        row["initialOcrUnit"] = row["unit"]
        row.setdefault("initialOcrScores", {})["unit"] = row["fieldConfidence"]["unit"]
        row.update(parse_reference(limits[0]), unit=joined)
        row["fieldConfidence"].update(unit=unit[1], referenceMin=limits[1], referenceMax=limits[1])


def _needs_confirmation(row):
    return any(score is not None and score < OCR_FIELD_UNCERTAIN_THRESHOLD
               for score in (row.get("fieldConfidence") or {}).values())


def _confirm_ocr_fields(rows, second):
    keys = ("name", "value", "valueOperator", "refMin", "refMax",
            "refMinOperator", "refMaxOperator", "referenceUnit")
    for row in rows:
        if not _needs_confirmation(row):
            continue
        matches = [other for other in second if _measurement_key(other) == _measurement_key(row)]
        if len(matches) != 1 or any(row.get(k) != matches[0].get(k) for k in keys):
            continue
        other = matches[0]
        if _uncertain_fields_for_item(other):
            continue
        if row.get("unit") != other.get("unit"):
            # Only accept a better-scored case correction for the same
            # explicitly supported unit. Never infer a unit or change scale.
            first, second_unit = row.get("unit") or "", other.get("unit") or ""
            key = _measurement_key(row)
            score = (other.get("fieldConfidence") or {}).get("unit")
            previous = row["fieldConfidence"].get("unit")
            case_correction = (first and first[0].isupper() and first[0].lower() + first[1:] == second_unit)
            litre_case = first.endswith("l") and first[:-1] + "L" == second_unit
            if (not (case_correction or litre_case)
                    or not unit_scale(key, first)
                    or unit_scale(key, first) != unit_scale(key, second_unit)
                    or score is None or previous is None or score <= previous
                    or score < OCR_FIELD_UNCERTAIN_THRESHOLD):
                continue
            row["initialOcrUnit"] = first
            row.setdefault("initialOcrScores", {})["unit"] = previous
            row["unit"] = second_unit
            row["fieldConfidence"]["unit"] = score
        for field, score in row["fieldConfidence"].items():
            confirmed = (other.get("fieldConfidence") or {}).get(field)
            if (score is not None and score < OCR_FIELD_UNCERTAIN_THRESHOLD
                    and confirmed is not None and confirmed >= OCR_FIELD_UNCERTAIN_THRESHOLD):
                row.setdefault("initialOcrScores", {})[field] = score
                row["fieldConfidence"][field] = confirmed


def _ocr_rows(image, morphology=None, incomplete=None):
    data = run_image_ocr(image, timeout_seconds=_ocr_timeout_seconds(), coordinates=True)
    words = []
    for i, value in enumerate(data["text"]):
        token = str(value).strip()
        if token:
            x, y, w, h = (data[key][i] for key in ("left", "top", "width", "height"))
            words.append((x, y, x+w, y+h, token, float(data["conf"][i])))
    heights = [w[3] - w[1] for w in words if any(c.isalnum() for c in w[4])]
    return _parse_spatial_rows(words, morphology, incomplete), median(heights) if heights else 0


def _header_roles_for_row(row: list[tuple]) -> dict:
    """Find common laboratory column labels and their coordinate spans."""
    import re

    aliases = {
        "name": (
            "investigation name", "parameter name", "test name", "investigation",
            "parameter", "analyte", "test",
        ),
        "value": (
            "observed value", "measured value", "result value", "observed",
            "measured", "result", "value",
        ),
        "unit": ("units", "unit"),
        "range": (
            "biological reference interval", "reference interval", "reference range",
            "normal range", "reference limits", "reference limit", "normal limits",
            "normal limit", "interval", "range", "reference", "normal",
        ),
    }
    flattened = []
    for word in sorted(row, key=lambda item: item[0]):
        parts = re.sub(r"[^a-z0-9]+", " ", str(word[4]).casefold()).split()
        flattened.extend((part, word) for part in parts)
    roles = {}
    role_counts = {}
    i = 0
    while i < len(flattened):
        matched = None
        for role, phrases in aliases.items():
            for phrase in sorted(phrases, key=lambda value: len(value.split()), reverse=True):
                pieces = phrase.split()
                if [entry[0] for entry in flattened[i:i + len(pieces)]] == pieces:
                    matched = (role, len(pieces))
                    break
            if matched:
                break
        if not matched:
            i += 1
            continue
        role, width = matched
        matched_words = [entry[1] for entry in flattened[i:i + width]]
        box = [
            min(word[0] for word in matched_words), min(word[1] for word in matched_words),
            max(word[2] for word in matched_words), max(word[3] for word in matched_words),
        ]
        if role not in roles:
            roles[role] = box
        else:
            # Duplicate labels for a role are not enough information to infer
            # which is the result column; treat the header as ambiguous.
            role_counts[role] = role_counts.get(role, 1) + 1
        i += width
    return {} if role_counts else roles


def _infer_spatial_row(row: list[tuple]) -> Optional[dict]:
    """Conservatively parse one headerless table row from semantic tokens."""
    import re

    ordered = sorted(row, key=lambda word: word[0])
    if not ordered:
        return None
    text_parts, spans = [], []
    offset = 0
    for word in ordered:
        token = str(word[4]).strip()
        if not token:
            continue
        if text_parts:
            offset += 1
        start = offset
        text_parts.append(token)
        offset += len(token)
        spans.append((start, offset, word))
    line = " ".join(text_parts)
    if not line:
        return None

    # Match only exact known analyte aliases. canonicalise_parameter_name also
    # supports substring matches, which are too broad for headerless inference.
    normalize = normalize_lab_name
    alias_map = {normalize(alias): canonical for alias, canonical in _ALIAS_MAP.items()}
    name_matches = []
    for first in range(len(spans)):
        for last in range(first + 1, min(len(spans), first + 7) + 1):
            start, end = spans[first][0], spans[last - 1][1]
            phrase = normalize(line[start:end])
            canonical = alias_map.get(phrase)
            if canonical:
                name_matches.append((first, last, start, end, canonical))
    if not name_matches:
        # A complete, ordered row can stand on its own without an alias.
        parsed = _parse_text_parameters(line)
        if not parsed or not parsed[0]["rawReference"] or parsed[0].get("malformedRange"):
            return None
        item = parsed[0]
        scores = [word[5] for word in ordered if word[5] is not None]
        if scores:
            item["extractionSource"] = "tesseract_ocr"
            item["fieldConfidence"] = {"measuredValue": min(scores)}
            lo, hi = item["refMin"], item["refMax"]
            item["ambiguousDecimal"] = ((lo is not None and item["value"] < lo / DECIMAL_SCALE_UNCERTAINTY_FACTOR)
                                        or (hi is not None and item["value"] > hi * DECIMAL_SCALE_UNCERTAINTY_FACTOR))
        else:
            item["extractionSource"] = "searchable_pdf"
        return item
    max_words = max(match[1] - match[0] for match in name_matches)
    longest = [match for match in name_matches if match[1] - match[0] == max_words]
    canonical_names = {match[4] for match in longest}
    if len(canonical_names) != 1:
        return None
    name_match = max(longest, key=lambda match: match[3] - match[2])
    name_start, name_end = name_match[2], name_match[3]
    name = line[name_start:name_end].strip(" :|=\t")

    if name_start == 0:
        parsed = _parse_text_parameters(line)
        if parsed and (parsed[0]["valueOperator"] != "=" or parsed[0].get("referenceUnit")
                       or (all(w[5] is None for w in ordered) and parsed[0]["rawReference"]
                           and unit_scale(name_match[4], parsed[0]["unit"]))
                       or re.search(r"[<>≤≥]", line)) and not parsed[0].get("malformedRange"):
            item = parsed[0]
            scores = [word[5] for word in ordered if word[5] is not None]
            if scores:
                item["extractionSource"] = "tesseract_ocr"
                item["fieldConfidence"] = {"measuredValue": min(scores)}
            else:
                item["extractionSource"] = "searchable_pdf"
            return item

    number = NUMBER
    numeric = re.compile(rf"(?<![\w.])({number})(?![\w.])")
    range_pattern = re.compile(
        rf"(?<![\w.])({BOUND})\s*(?:[-‐‑‒–—−]|\bto\b)\s*({BOUND})(?![\w.])",
        re.I,
    )
    single_limit_pattern = re.compile(rf"({OPERATOR})\s*({number})")
    unit_pattern = re.compile(
        r"(?i)^(?:%|/?(?:10\^?\d+|10\*\*\d+)(?:/[a-z\u00b5\u03bc]+)?|/?[a-z\u00b5\u03bc]+(?:/[a-z\u00b5\u03bc]+)+|/(?:[a-z\u00b5\u03bc]+)|fl|pg|mg|g|mmol|miu|iu|u|mmhg|sec|seconds|cells?)$"
    )

    ranges = list(range_pattern.finditer(line))
    single_limits = list(single_limit_pattern.finditer(line))
    if len(ranges) + len(single_limits) > 1:
        range_ambiguous = True
        ref_min = ref_max = None
        range_spans = [(match.start(), match.end()) for match in ranges + single_limits]
    else:
        range_ambiguous = False
        range_spans = []
        ref_min = ref_max = None
        if ranges:
            matched_range = ranges[0]
            try:
                ref_min, ref_max = (
                    float(matched_range.group(1).replace(",", "")),
                    float(matched_range.group(2).replace(",", "")),
                )
                range_spans.append((matched_range.start(), matched_range.end()))
            except ValueError:
                range_ambiguous = True
        elif single_limits:
            limit = single_limits[0]
            try:
                bound = float(limit.group(2).replace(",", ""))
                if limit.group(1) in ("<", "<=", "\u2264"):
                    ref_max = bound
                else:
                    ref_min = bound
                range_spans.append((limit.start(), limit.end()))
            except ValueError:
                range_ambiguous = True

    def inside(pos, intervals):
        return any(start <= pos < end for start, end in intervals)

    name_spans = [(name_start, name_end)]
    values = []
    for match in numeric.finditer(line):
        if inside(match.start(), name_spans) or inside(match.start(), range_spans):
            continue
        # Exponent-form units may contain digits; exclude their complete OCR/PDF token.
        source_word = next((word for start, end, word in spans if start <= match.start() < end), None)
        if source_word and unit_pattern.fullmatch(str(source_word[4]).strip()):
            continue
        values.append(match)
    if not values:
        return None
    value_match = values[0]
    try:
        value = float(value_match.group(1).replace(",", ""))
    except ValueError:
        return None

    unit_words = []
    for start, end, word in spans:
        token = str(word[4]).strip()
        if inside(start, name_spans) or inside(start, range_spans):
            continue
        if unit_pattern.fullmatch(token):
            unit_words.append(word)
    unit_words.sort(key=lambda word: word[0])
    unit = " ".join(str(word[4]).strip() for word in unit_words)

    def confidence_for(intervals, fallback_words=()):
        matched = [word for start, end, word in spans if any(start < right and end > left for left, right in intervals)]
        if not intervals:
            matched = list(fallback_words)
        scores = [word[5] for word in matched if word[5] is not None]
        return min(scores) if scores else None

    value_conf = confidence_for([(value_match.start(), value_match.end())])
    range_nums = [match for match in numeric.finditer(line) if inside(match.start(), range_spans)]
    min_conf = max_conf = None
    if len(range_nums) >= 2:
        min_conf = confidence_for([(range_nums[0].start(), range_nums[0].end())])
        max_conf = confidence_for([(range_nums[1].start(), range_nums[1].end())])
    elif len(range_nums) == 1:
        min_conf = max_conf = confidence_for([(range_nums[0].start(), range_nums[0].end())])
    name_words = [word for start, end, word in spans if start < name_end and end > name_start]
    source = "tesseract_ocr" if any(word[5] is not None for word in ordered) else "searchable_pdf"
    measurement_conflict = len(values) > 1
    malformed_range = range_ambiguous or (
        not range_spans and (
            len(values) > 1 or len(numeric.findall(line)) > len(values) + len(range_nums)
        )
    )
    ambiguous_decimal = source == "tesseract_ocr" and bool(
        (ref_min is not None and value < ref_min / DECIMAL_SCALE_UNCERTAINTY_FACTOR)
        or (ref_max is not None and value > ref_max * DECIMAL_SCALE_UNCERTAINTY_FACTOR)
    )
    return {
        "name": name, "value": value, "unit": unit,
        "rawValue": value_match.group(1),
        **parse_reference(" ".join(line[left:right] for left, right in range_spans)),
        "extractionSource": source,
        "fieldConfidence": {
            "parameterName": confidence_for([(name_start, name_end)], name_words),
            "measuredValue": value_conf,
            "unit": confidence_for([(start, end) for start, end, word in spans if word in unit_words]),
            "referenceMin": min_conf, "referenceMax": max_conf,
        },
        "malformedRange": malformed_range,
        "ambiguousDecimal": ambiguous_decimal,
        "measurementConflict": measurement_conflict,
        "candidateValues": [match.group(1) for match in values] if measurement_conflict else [],
        "uncertainFields": (
            (["refMin", "refMax"] if malformed_range else [])
            + (["value"] if measurement_conflict else [])
        ),
    }


def _parse_spatial_rows(words: list[tuple], morphology=None, incomplete=None) -> list[dict]:
    """Reconstruct table columns from header x positions and parse data rows."""
    import re
    if not words:
        return []
    # A weak comparator must trigger review, never silently become equality.
    # Dropping a faint number can turn a printed range into an apparently empty
    # cell and incorrectly enable a profile fallback. Retain its low confidence.
    words = [w for w in words if w[5] is None or w[5] >= 35 or re.search(r"[0-9<>≤≥]", str(w[4]))]
    words.sort(key=lambda w: (w[1], w[0]))
    # A bounding box can include a horizontal rule above the first data row.
    # Cap its influence so that a tall label cannot join the column headers.
    heights = [w[3] - w[1] for w in words if w[5] is not None and any(c.isalnum() for c in w[4])]
    typical_height = median(heights) if heights else 0
    rows = []
    for word in words:
        mid_y = (word[1] + word[3]) / 2
        height = word[3] - word[1]
        tolerance = max(2, height * 0.45) if word[5] is None else max(16, min(height * 1.1, typical_height * 1.5))
        row = next((r for r in rows if abs(r[0] - mid_y) <= tolerance), None)
        if row is None:
            row = [mid_y, []]
            rows.append(row)
        row[1].append(word)
        row[0] = sum((w[1]+w[3])/2 for w in row[1]) / len(row[1])
    rows.sort(key=lambda r: r[0])
    for _, row in rows:
        row.sort(key=lambda w: w[0])
        _collect_morphology(" ".join(w[4] for w in row), morphology)

    header_idx = None
    centers = {}
    header_number = re.compile(r"^[+-]?(?:\d{1,2}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$")
    for start_idx in range(len(rows)):
        combined_header_words = []
        previous_y = None
        for end_idx in range(start_idx, min(start_idx + 3, len(rows))):
            y, row = rows[end_idx]
            if previous_y is not None:
                row_height = max((word[3] - word[1] for word in row), default=8)
                if y - previous_y > max(24, row_height * 2.5):
                    break
            if any(header_number.fullmatch(str(word[4]).strip()) for word in row):
                break
            combined_header_words.extend(row)
            header_boxes = _header_roles_for_row(combined_header_words)
            if {"name", "value", "range"}.issubset(header_boxes):
                header_idx = end_idx
                centers = {key: (box[0] + box[2]) / 2 for key, box in header_boxes.items()}
                break
            previous_y = y
        if header_idx is not None:
            break
    if header_idx is None or not {"name", "value", "range"}.issubset(centers):
        # First use row positions and known analyte semantics. Only a single
        # unambiguous name, measured number, and explicit reference expression
        # can be assigned. Text parsing remains the fallback for prose layouts.
        inferred = [item for _, row in rows if (item := _infer_spatial_row(row))]
        fallback = _parse_text_parameters("\n".join(" ".join(w[4] for w in row) for _, row in rows))
        return _merge_parameter_extractions(inferred + fallback)

    ordered = sorted((x, key) for key, x in centers.items())
    boundaries = [(ordered[i][0]+ordered[i+1][0])/2 for i in range(len(ordered)-1)]
    columns = [key for _, key in ordered]
    value_index = columns.index("value")
    following = columns[value_index + 1] if value_index + 1 < len(columns) else None
    output = []
    for row_y, row in rows[header_idx+1:]:
        cell_words = {key: [] for key in columns}
        for w in sorted(row, key=lambda token: token[0]):
            x = (w[0]+w[2])/2
            col_idx = sum(x > bound for bound in boundaries)
            cell_words[columns[min(col_idx, len(columns)-1)]].append(w)
        # A right-aligned result can cross the midpoint between two left-aligned
        # headings. Require a separate, intact next cell beyond the number.
        adjacent = cell_words.get(following, [])
        if not cell_words["value"] and adjacent:
            candidate = adjacent[0]
            remainder = " ".join(token[4] for token in adjacent[1:])
            interval = parse_reference(remainder) if following == "range" else {}
            if (MEASUREMENT.fullmatch(candidate[4])
                    and candidate[2] < header_boxes[following][0]
                    and (len(adjacent) == 1 or candidate[2] < adjacent[1][0])
                    and ((following == "unit" and (not remainder or re.fullmatch(UNIT, remainder)))
                         or (following == "range" and interval.get("refMin") is not None
                             and interval.get("refMax") is not None and not interval.get("malformedRange"))
                         or (following == "name" and normalize_lab_name(remainder) in _ALIAS_MAP))):
                cell_words["value"].append(adjacent.pop(0))
        # A left-aligned test label can extend past the midpoint between
        # headings. Recover its suffix without moving numbers or comparators.
        if columns.index("value") == columns.index("name") + 1 and cell_words["name"]:
            tokens = cell_words["value"]
            while len(tokens) > 1 and tokens[0][2] < header_boxes["value"][0]:
                if not re.fullmatch(r"[A-Za-z()./-]+", tokens[0][4]) or not re.search(r"[A-Za-z]", tokens[0][4]):
                    break
                cell_words["name"].append(tokens.pop(0))
        # If a range's lower bound (and/or dash) fell slightly left of the range boundary
        # (e.g. unit="g/dl 12 -" range="16", or unit="g/dl 12" range="- 16"), recover it.
        range_list = cell_words.get("range", [])
        if range_list and "range" in columns:
            dash_re = re.compile(r"^(?:[-‐‑‒–—−]|to)$", re.I)
            pure_num = re.compile(r"^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$")
            for prev_col in reversed(columns[:columns.index("range")]):
                prev_tokens = cell_words.get(prev_col, [])
                if prev_tokens and dash_re.fullmatch(str(prev_tokens[-1][4]).strip()):
                    if prev_col != "value" or len(prev_tokens) > 2:
                        range_list.insert(0, prev_tokens.pop())
                if range_list and re.match(r"^(?:[-‐‑‒–—−]|to\b)", str(range_list[0][4]).strip(), re.I):
                    if prev_col == "value" and len(prev_tokens) <= 1:
                        continue
                    if prev_tokens and pure_num.fullmatch(str(prev_tokens[-1][4]).strip()):
                        range_list.insert(0, prev_tokens.pop())
                        break
                if range_list and re.match(r"^\d", str(range_list[0][4]).strip()):
                    break

        cells = {key: [w[4] for w in values] for key, values in cell_words.items()}
        name = " ".join(cells.get("name", []))
        vals = cells.get("value", [])
        raw_value = " ".join(vals).strip()
        measured = MEASUREMENT.match(raw_value)
        if not name or not measured:
            if (incomplete is not None and not raw_value and normalize_lab_name(name) in _ALIAS_MAP
                    and cells.get("unit") and all(w[5] is not None and w[5] >= OCR_FIELD_UNCERTAIN_THRESHOLD
                                                  for w in cell_words["name"] + cell_words["unit"])):
                limits = " ".join(cells.get("range", []))
                displaced = None
                if (following == "range" and len(adjacent) == 1 and MEASUREMENT.fullmatch(limits)
                        and adjacent[0][2] < header_boxes["range"][0]):
                    # Only a matching second reading plus a cell crop can confirm this number.
                    displaced, limits = limits, ""
                incomplete.append((name, row_y, " ".join(cells["unit"]), limits, displaced))
            continue
        try:
            value = number(measured["num"])
        except ValueError:
            continue
        unit = " ".join(cells.get("unit", []))
        range_text = " ".join(cells.get("range", []))
        reference = parse_reference(range_text)
        ref_min, ref_max = reference["refMin"], reference["refMax"]
        malformed_range = reference.get("malformedRange", False)
        value_op = measured["op"] or "="
        extra = raw_value[measured.end():].strip()
        if not unit and extra.upper() not in ("", "H", "L", "*") and re.fullmatch(UNIT, extra):
            unit = extra
            extra = ""
        measurement_conflict = extra.upper() not in ("", "H", "L", "*")
        range_numbers = re.findall(r"\d+(?:,\d+)*(?:\.\d+)?", range_text)

        def field_confidence(tokens):
            scores = [token[5] for token in tokens if token[5] is not None]
            return min(scores) if scores else None

        value_tokens = cell_words.get("value", [])
        unit_tokens = cell_words.get("unit", [])
        range_tokens = cell_words.get("range", [])
        min_tokens = max_tokens = []
        if len(range_numbers) == 1:
            min_tokens = max_tokens = [w for w in range_tokens if range_numbers[0] in w[4]]
        elif len(range_numbers) >= 2:
            min_tokens = [w for w in range_tokens if range_numbers[0] in w[4]]
            max_tokens = [w for w in range_tokens if range_numbers[1] in w[4]]
        for token in range_tokens:
            if re.search(r"[<>≤≥]", token[4]):
                min_tokens = min_tokens + [token]
                max_tokens = max_tokens + [token]
        source = "tesseract_ocr" if any(w[5] is not None for w in row) else "searchable_pdf"
        field_conf = {
            "parameterName": field_confidence(cell_words.get("name", [])),
            "measuredValue": field_confidence(value_tokens),
            "unit": field_confidence(unit_tokens),
            "referenceMin": field_confidence(min_tokens),
            "referenceMax": field_confidence(max_tokens),
        }
        ambiguous_decimal = (
            source == "tesseract_ocr" and value_op == "=" and not reference.get("referenceUnit")
            and ((ref_min is not None and value < ref_min / DECIMAL_SCALE_UNCERTAINTY_FACTOR)
                 or (ref_max is not None and value > ref_max * DECIMAL_SCALE_UNCERTAINTY_FACTOR))
        )
        initial_uncertainty = []
        if malformed_range:
            initial_uncertainty.extend(("refMin", "refMax"))
        if ambiguous_decimal:
            initial_uncertainty.append("value")
        if measurement_conflict:
            initial_uncertainty.append("value")
        output.append({
            "name": name, "value": value, "unit": unit,
            **reference, "rawValue": raw_value, "valueOperator": value_op,
            "extractionSource": source, "fieldConfidence": field_conf,
            "_boxes": {key: (min(t[0] for t in tokens), min(t[1] for t in tokens),
                             max(t[2] for t in tokens), max(t[3] for t in tokens))
                       for key, tokens in cell_words.items() if tokens and source == "tesseract_ocr"},
            "uncertainFields": initial_uncertainty, "malformedRange": malformed_range,
            "ambiguousDecimal": ambiguous_decimal, "measurementConflict": measurement_conflict,
        })
    return output


def _parse_text_parameters(text: str) -> list[dict]:
    """
    Line-by-line lab report parser that extracts test name, numerical result,
    optional unit, and printed reference range.
    Handles colons, dots, tabs, commas in numbers (e.g. 7,500), and various layouts.
    """
    import re
    if not text:
        return []

    results: list[dict] = []
    lines = text.splitlines()

    val_pattern = re.compile(
        r"^([A-Za-z][A-Za-z0-9.\s\-/()&]*?)(?:\s+|\s*[:|=—]\s*|\.{2,}\s*)"
        rf"({OPERATOR}?\s*{NUMBER})(?![\d.])\s*({UNIT})?(.*)$"
    )

    skip_words = {
        "page", "date", "dr", "doctor", "hospital", "laboratory", "patient", "name",
        "gender", "age", "male", "female", "sample", "collected", "reported", "test",
        "investigation", "result", "reference", "interval", "units", "status",
        "department", "signature", "end of report", "method", "specimen", "clinical",
        "interpretation", "comments", "biochemistry", "hematology", "pathology"
    }

    for raw_line in lines:
        line = raw_line.strip()
        if not line or len(line) < 3:
            continue

        # Skip obvious headers or metadata lines
        lower_line = line.lower()
        if any(lower_line.startswith(sw + ":") or lower_line == sw for sw in skip_words):
            continue

        match = val_pattern.fullmatch(line)
        if not match:
            continue
        name, raw_value, unit, rest = match.groups()
        name = name.strip()
        canon = canonicalise_parameter_name(name)
        if canon in skip_words:
            continue
        measured = MEASUREMENT.fullmatch(raw_value.strip())
        if not measured:
            continue
        try:
            value = number(measured["num"])
        except ValueError:
            continue
        reference = parse_reference(rest.strip())
        if canon not in _ALIAS_MAP.values() and reference["refMin"] is None and reference["refMax"] is None:
            continue
        results.append({
            "name": name, "value": value, "unit": unit or "",
            "rawValue": raw_value.strip(), "valueOperator": measured["op"] or "=",
            "extractionSource": "plain_text", **reference,
            "ambiguousDecimal": bool(re.match(r"^\s*[,.]\s*\d", rest)),
        })

    return results


def _build_explanation(high: list, low: list, normal: list, unable: list) -> str:
    if not high and not low and not normal and not unable:
        return "Could not extract parameters from this report."
    parts = []
    if high:
        names = ", ".join(p["name"] for p in high[:3])
        parts.append(f"The following values are above the reference ranges printed on the report: {names}.")
    if low:
        names = ", ".join(p["name"] for p in low[:3])
        parts.append(f"These values are below the reference ranges printed on the report: {names}.")
    if normal:
        parts.append(f"{len(normal)} parameter(s) are within the reference ranges printed on the report.")
    if unable:
        parts.append(f"A reliable comparison was not possible for {len(unable)} parameter(s).")
    return " ".join(parts)
