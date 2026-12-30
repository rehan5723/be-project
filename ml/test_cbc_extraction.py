"""Synthetic CBC, with no patient data. Exercise actual searchable PDF cell geometry."""
import base64
from pathlib import Path

import fitz
import pytest

from routes.report import run_report_analysis
from utils.preprocessing import canonicalise_parameter_name


TEXT = (Path(__file__).parent / "tests/fixtures/cbc_16.tsv").read_text(encoding="utf8")


def cbc_pdf():
    with fitz.open() as document:
        page = document.new_page()
        y = 30
        for line in TEXT.splitlines():
            for x, cell in zip((30, 225, 320, 420), line.split("\t")):
                page.insert_text((x, y), cell, fontsize=10)
            y += 14 if line.startswith(("MCV", "M.C.H.", "RDW")) else 22
        return {"mimeType": "application/pdf", "contentBase64": base64.b64encode(document.tobytes()).decode()}


@pytest.mark.parametrize("source", ["pdf", "text"])
def test_cbc_printed_ranges(source):
    result = run_report_analysis({"file": cbc_pdf()} if source == "pdf" else {"text": TEXT})
    rows = result["parameters"]
    assert len(rows) == 16
    for row, line in zip(rows, TEXT.splitlines()[1:17]):
        name, value, unit, limits = line.split("\t")
        assert (row["name"], row["rawValue"], row["unit"], row["rawReference"]) == (name, value, unit, limits)
        assert row["value"] == float(value)
        assert (row["refMin"], row["refMax"]) == tuple(map(float, limits.split(" - ")))
        expected = {"Hb": "low", "RBC": "low", "Platelet count": "unable_to_interpret"}
        assert row["status"] == expected.get(name, "normal"), name
    assert "unit" in rows[13]["uncertainFields"] and rows[13]["measurementUnverified"]
    assert result["morphology"] == ["RBC morphology: Normocytic, normochromic"]
    assert result["summary"] == dict(total=16, normal=13, low=2, high=0, unableToInterpret=1)


@pytest.mark.parametrize("line, key, status", [
    ("Mean corpuscular haemoglobin (MCH) 30 pg 27. - 34.", "mch", "normal"),
    ("Mean corpuscular haemoglobin concentration 31 gm/dL 32 - 36", "mchc", "low"),
    ("Total leucocyte count 6,600 cells/cmm 4 - 10 K/uL", "wbc", "normal"),
    ("Red cell count 4.43 mil. / cmm 4.7 - 6", "rbc", "low"),
    ("Mean platelet volume 12 fL 6.5 - 12.", "mpv", "normal"),
    ("Platelet distribution width 18 fL 9 - 17", "pdw", "high"),
    ("Platelet count 250000 /uL 150 - 450 K/uL", "platelets", "normal"),
    ("Platelets 2.5 lakhs/cmm 150000 - 450000 /uL", "platelets", "normal"),
    ("Platelets 250 lakhs/cmm 1.5 - 4.5", "platelets", "unable_to_interpret"),
    ("Platelets 2.5 /uL 150000 - 450000", "platelets", "unable_to_interpret"),
    ("PLT 275 mystery 150 - 450", "platelets", "unable_to_interpret"),
    ("Hb 12.5 gms/dl 13.. - 14", "hemoglobin", "unable_to_interpret"),
    ("MPV 9.1 fL", "mpv", "unable_to_interpret"),
    ("RDW-SD 44 fL 39 - 46", "rdw_sd", "normal"),
])
def test_cbc_aliases_and_ambiguity(line, key, status):
    from routes.report import _extract_parameters
    row, = _extract_parameters(None, direct_text=line)
    assert canonicalise_parameter_name(row["name"]) == key
    assert row["status"] == status
