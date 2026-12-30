"""Report-only numeric parsing and interval comparisons. No model inputs or population ranges."""
import math
import re
from decimal import Decimal

NUMBER = r"[+-]?(?:(?:\d{1,2}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?"
OPERATOR = r"(?:<=|>=|[<>≤≥])"
UNIT = (r"(?:[x×]?\s*10(?:\^|\*\*)\d+\s*/\s*\w+|%|"
        r"(?:[A-Za-zµμ]+\.?)?\s*/\s*(?:[A-Za-zµμ]+(?:\^?3|³)?)|[A-Za-zµμ][A-Za-z0-9µμ/%^³]*)")
MEASUREMENT = re.compile(rf"(?P<op>{OPERATOR})?\s*(?P<num>{NUMBER})")
# A printed bound may end in a decimal point. Keep measured-value parsing strict.
BOUND = rf"(?:[+-]?\d+\.(?![\d.])|{NUMBER})"
_PAIR = re.compile(
    rf"(?P<lower>>=|>|≥)?\s*(?P<min>{BOUND})\s*"
    rf"(?:[-‐‑‒–—−]|\bto\b|(?:and|,)?\s*(?=[<≤]))\s*(?P<upper><=|<|≤)?\s*(?P<max>{BOUND})",
    re.I,
)


def number(text):
    value = float(text.replace(",", ""))
    if not math.isfinite(value):
        raise ValueError("Non-finite measurement")
    return value


def parse_reference(raw):
    """Read the entire reference cell; extra thresholds or broken delimiters are ambiguous."""
    result = {"rawReference": raw, "refMin": None, "refMax": None}
    text = raw.strip().strip("()[] ").strip()
    if not text:
        return result
    text = re.sub(r"^(?:ref(?:erence)?(?: range)?|normal(?: range)?|range)\b\.?\s*:?\s*", "", text, flags=re.I)
    # A unit may touch its upper limit (20-40%, ≤5mg/L). Do not
    # split a scientific exponent or infer a unit from unrelated prose.
    suffix = None
    if not _PAIR.fullmatch(text) and not re.fullmatch(rf"{OPERATOR}\s*{BOUND}", text):
        suffix = re.search(rf"(?<=[\d.)\]])\s*((?![eE]\d){UNIT})$", text)
    if suffix:
        result["referenceUnit"] = suffix[1]
        text = text[:suffix.start()].strip().strip("()[] ")
        repeated = re.fullmatch(rf"((?:>=|>|≥)?\s*{BOUND})\s*({UNIT})\s*([-‐‑‒–—−]|to)\s*(.+)", text, re.I)
        if repeated and normalized_unit(repeated[2]) == normalized_unit(suffix[1]):
            text = repeated[1] + " " + repeated[3] + " " + repeated[4]
    pair = _PAIR.fullmatch(text)
    limit = re.fullmatch(rf"(?P<op>{OPERATOR})\s*(?P<num>{BOUND})", text)
    try:
        if pair:
            low, high = number(pair["min"]), number(pair["max"])
            result.update(refMin=low, refMax=high, refMinOperator=pair["lower"] or "≥",
                          refMaxOperator=pair["upper"] or "≤")
            if low > high or (low == high and (pair["lower"] == ">" or pair["upper"] == "<")):
                result["malformedRange"] = True
        elif limit and limit["op"]:
            bound = "refMax" if limit["op"].startswith(("<", "≤")) else "refMin"
            result[bound] = number(limit["num"])
            result[bound + "Operator"] = limit["op"]
        else:
            result["malformedRange"] = True
    except ValueError:
        result["malformedRange"] = True
    return result


# Multipliers to a common scale per analyte, never applied to stored measurements.
# Glucose: ADA laboratory guidelines (10.2337/dci23-0036), conventional factor 18.
# TSH: 1 µIU/mL = 1 mIU/L. Do not equate µIU/L or mIU/mL with either.
_COUNTS = {"k/ul": 1000, "thousand/ul": 1000, "10^3/ul": 1000, "10^9/l": 1000,
           "/ul": 1, "/mm3": 1, "cells/ul": 1, "cells/mm3": 1}
_SCALES = {
    "tsh": {"miu/l": 1000, "uiu/ml": 1000, "uiu/l": 1, "miu/ml": 1000000, "iu/l": 1000000},
    "glucose": {"mg/dl": 1, "mmol/l": 18},
    "hemoglobin": {"g/l": 1, "g/dl": 10},
    "creatinine": {"mg/dl": 88.4, "umol/l": 1},
    "hematocrit": {"%": 1, "l/l": 100},
    "rbc": {"m/ul": 1, "million/ul": 1, "10^6/ul": 1, "10^12/l": 1},
    "wbc": _COUNTS, "platelets": {**_COUNTS, "lakh/ul": 100000},
}
for _key in ("glucose_pp", "glucose_random"):
    _SCALES[_key] = _SCALES["glucose"]
for _key in ("mchc", "total_protein", "albumin", "globulin"):
    _SCALES[_key] = _SCALES["hemoglobin"]

# Different unit systems in this list are only accepted for like-for-like comparisons.
_SAME_UNIT_ONLY = set()
for _names, _units in (
    ("mcv mpv rdw_sd", "fl"), ("pdw", "fl %"), ("mch", "pg"),
    ("rdw neutrophils lymphocytes monocytes eosinophils basophils", "%"),
    ("hba1c", "% mmol/mol"), ("sodium potassium chloride", "mmol/l meq/l"),
    ("cholesterol triglycerides hdl ldl vldl urea calcium", "mg/dl mmol/l"),
    ("uric_acid bilirubin direct_bilirubin indirect_bilirubin", "mg/dl umol/l"),
    ("alt ast alkaline_phosphatase", "u/l iu/l"), ("esr", "mm/hr mm/h"),
    ("t3", "ng/ml ng/dl nmol/l"), ("t4", "ug/dl nmol/l"),
    ("free_t3", "pg/ml pmol/l"), ("free_t4", "ng/dl pmol/l"),
    ("vitamin_d", "ng/ml nmol/l"), ("vitamin_b12", "pg/ml pmol/l"), ("crp", "mg/l mg/dl"),
):
    for _key in _names.split():
        _SAME_UNIT_ONLY.add(_key)
        _SCALES[_key] = dict.fromkeys(_units.split(), 1)


def normalized_unit(unit):
    if not isinstance(unit, str) or unit.strip().startswith(("MIU", "Mmol", "Mg/")):
        return None
    key = re.sub(r"\s+", "", unit.casefold()).replace("μ", "u").replace("³", "3").replace("**", "^")
    key = re.sub(r"^[x×](?=10\^)", "", key)
    key = re.sub(r"^gms?\.?/", "g/", key)
    key = re.sub(r"^mil(?:lion)?s?\.?/", "million/", key)
    key = re.sub(r"^la(?:c|kh)s?\.?/", "lakh/", key)
    return re.sub(r"/(?:cu\.?mm|cmm|mm\^?3)$", "/ul", key)


def unit_scale(canonical, unit):
    # Model inputs still require the feature's explicit training unit.
    key = normalized_unit(unit)
    factor = _SCALES.get(canonical, {}).get(key)
    return (key, factor) if factor else None


def inconsistent_platelet_scale(value, lower, upper, scales):
    """Flag scale conflicts, never apply a speculative correction."""
    if not scales or lower is None or upper is None or lower <= 0 or upper <= lower:
        return False
    # A range already expressed in whole thousands conflicts with a
    # thousands-per-microlitre (or larger) multiplier, even for an in-range value.
    if scales[1] >= 1000 and lower >= 1000:
        return True
    point = Decimal(str(value)) * scales[0]
    lo, hi = Decimal(str(lower)) * scales[1], Decimal(str(upper)) * scales[1]
    # Absolute counts and thousands/lakhs must not share an unmarked scale.
    return any(lo <= candidate <= hi for factor in (100, 1000, 100000)
               for candidate in (point * factor, point / factor)) and not lo <= point <= hi


# A printed interval needs no analyte-specific conversion when both
# sides use the same recognized unit. Do not accept arbitrary OCR words.
_LAB_UNITS = frozenset(key for scales in _SCALES.values() for key in scales)
_DIFFERENTIALS = {"neutrophils", "lymphocytes", "eosinophils", "monocytes", "basophils"}


def comparison_identity(canonical, name, unit):
    # Differential fractions and counts describe different quantities.
    if canonical in _DIFFERENTIALS and (
        re.search(r"\b(?:absolute|abs)\b", name, re.I) or normalized_unit(unit) in _COUNTS
    ):
        return "absolute_" + canonical
    return canonical


def comparison_scales(canonical, unit, reference_unit):
    left, right = normalized_unit(unit), normalized_unit(reference_unit)
    if not left or not right:
        return None
    if canonical.startswith("absolute_") and canonical[9:] in _DIFFERENTIALS:
        if left in _COUNTS and right in _COUNTS:
            return Decimal(_COUNTS[left]), Decimal(_COUNTS[right])
        return None
    if canonical not in _SCALES:
        if left in _COUNTS and right in _COUNTS:
            return Decimal(_COUNTS[left]), Decimal(_COUNTS[right])
        if left == right and (left in _LAB_UNITS or re.fullmatch(
            r"(?:[fpnumdk]?(?:g|l|mol|iu|u|eq)(?:/[fpnumd]?l)?|mmhg|mm|cm|s|sec|min|h|ratio)", left
        )):
            return Decimal(1), Decimal(1)
        return None
    measured = unit_scale(canonical, unit)
    reference = unit_scale(canonical, reference_unit)
    if not measured or not reference:
        return None
    if measured[0] != reference[0] and canonical in _SAME_UNIT_ONLY:
        return None
    return Decimal(str(measured[1])), Decimal(str(reference[1]))


def compare_limits(value, operator, lower, upper, lower_op, upper_op, scales):
    """Classify only if every possible measured value has the same status."""
    unknown = "unable_to_interpret"
    if not scales or (lower is None and upper is None):
        return unknown
    if operator not in ("=", "<", "<=", "≤", ">", ">=", "≥"):
        return unknown
    if lower_op not in (">", ">=", "≥") or upper_op not in ("<", "<=", "≤"):
        return unknown
    if any(isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or v < 0
           for v in (value, lower, upper) if v is not None) or value is None:
        return unknown
    if lower is not None and upper is not None:
        if lower > upper or (lower == upper and (lower_op == ">" or upper_op == "<")):
            return unknown
    point = Decimal(str(value)) * scales[0]
    lo = Decimal(str(lower)) * scales[1] if lower is not None else None
    hi = Decimal(str(upper)) * scales[1] if upper is not None else None
    below = operator in ("<", "<=", "≤")
    above = operator in (">", ">=", "≥")
    if not above and lo is not None and (point < lo or (point == lo and (operator == "<" or lower_op == ">"))):
        return "low"
    if not below and hi is not None and (point > hi or (point == hi and (operator == ">" or upper_op == "<"))):
        return "high"
    if below and (lo is not None or point > hi or (point == hi and upper_op == "<" and operator != "<")):
        return unknown
    if above and (hi is not None or point < lo or (point == lo and lower_op == ">" and operator != ">")):
        return unknown
    return "normal"
