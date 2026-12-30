"""Regression checks against the installed synthetic report pipeline."""
import json
from pathlib import Path
from unittest.mock import Mock

import numpy as np
import pytest

from models import registry
from training import report_experiment as report
from routes.report import _extract_parameters

# Independent of report.MODEL_FEATURES and report.MODEL_UNITS so ordering or scale drift fails.
PANEL = (Path(__file__).parent / "tests/fixtures/complete_panel.txt").read_text(encoding="utf8").strip()


@pytest.fixture(scope="module")
def model():
    loaded = registry.get_report_model(report._cfg)
    assert loaded is not None
    return loaded


@pytest.fixture
def panel():
    rows = _extract_parameters(None, direct_text=PANEL)
    assert len(rows) == 25
    return rows


def test_windows_pipeline_receives_training_order_once(model, monkeypatch):
    calibrated = model.named_steps["model"]
    assert calibrated.n_jobs == 1
    for fold in calibrated.calibrated_classifiers_:
        assert fold.estimator.n_jobs == fold.estimator.named_estimators_.rf.n_jobs == 1
    predict = Mock(wraps=model.predict_proba)
    monkeypatch.setattr(model, "predict_proba", predict)
    result = report.evaluate_report({"text": "\n".join(reversed(PANEL.splitlines()))})
    assert result["mlPredictionStatus"] == "available"
    assert result["mlPredictionReason"] is None
    assert "synthetic" in result["mlPrediction"]["validation"]
    predict.assert_called_once()
    expected = np.array([[14.5, 4.7, 7.2, 250, 90, .9, 14, 140, 4.1, 180, 120, 5.4,
                          88, 33, 29, 55, 35, 5, 4, 1, 25, 24, .8, 5.1, 2.2]], dtype=np.float32)
    np.testing.assert_array_equal(predict.call_args.args[0], expected)


@pytest.mark.parametrize("change,reason", [
    *[({"value": value}, "invalid_measurement") for value in
      (None, True, "abc", -1, np.nan, np.inf, -np.inf, 1e100, 1e-100)],
    *[({"valueOperator": op}, "ambiguous_measurement") for op in ("<", ">", "≤", "≥", "<=", ">=")],
    ({"rawValue": "<2.2"}, "ambiguous_measurement"),
    ({"rawValue": "2.2-3"}, "ambiguous_measurement"),
    ({"rawValue": "22"}, "ambiguous_measurement"),
    ({"isUncertain": True}, "ambiguous_measurement"),
    ({"measurementUnverified": True}, "ambiguous_measurement"),
    ({"originalExtraction": {"measurementConflict": True}}, "ambiguous_measurement"),
    ({"unit": "µIU/L"}, "incompatible_unit"),
    ({"unit": "mg/dL"}, "incompatible_unit"),
    ({"unit": ""}, "incompatible_unit"),
    ({"name": "unrelated TSH index"}, "insufficient_data"),
])
def test_unsafe_feature_never_calls_model(panel, model, monkeypatch, change, reason):
    predict = Mock()
    monkeypatch.setattr(model, "predict_proba", predict)
    panel[-1].update(change)
    assert report._predict_model_with_status(panel, model) == (None, reason)
    predict.assert_not_called()


@pytest.mark.parametrize("seed", [0, 42, 7319])
def test_training_labels_match_stored_values(seed):
    from training.report_samples import generate_dataset
    from utils.preprocessing import REFERENCE_RANGES

    ranges = {key: REFERENCE_RANGES[key] for key in report.MODEL_FEATURES}
    panels, labels = generate_dataset(ranges, 8000, .4, seed)
    lo, hi = np.array(list(ranges.values()), dtype=np.float32).T
    outside = (panels < lo) | (panels > hi)
    assert panels.shape == (8000, 25)
    assert np.isfinite(panels).all() and (panels >= 0).all()
    assert labels.sum() == 3200
    np.testing.assert_array_equal(labels, outside.any(axis=1))
    assert outside.sum(axis=1).max() == 4
    assert (panels > hi).any(axis=0).all()
    assert (panels < lo).any(axis=0)[lo > 0].all()


@pytest.mark.parametrize("value,status", [("11.99", "low"), ("17.01", "high"), ("14", "normal")])
@pytest.mark.parametrize("abnormal", [False, True])
def test_printed_ranges_take_priority(model, monkeypatch, value, status, abnormal):
    monkeypatch.setattr(report, "get_report_model", lambda cfg: model)
    output = [[.1, .9]] if abnormal else [[.9, .1]]
    monkeypatch.setattr(model, "predict_proba", Mock(return_value=output))
    result = report.evaluate_report({"text": PANEL.replace("14.5", value)})
    assert result["summary"][status] == (25 if status == "normal" else 1)
    if abnormal == (status != "normal"):
        assert result["mlPredictionStatus"] == "available"
        assert result["mlPrediction"]["abnormalProbability"] == output[0][1]
    else:
        assert result["mlPredictionStatus"] == "range_conflict"
        assert result["mlPrediction"] is None and result["mlPredictionReason"]


@pytest.mark.parametrize("index", range(25))
def test_every_required_feature_is_checked(panel, index):
    model = Mock()
    for mutation, expected in [
        ({"valueOperator": "<"}, "ambiguous_measurement"),
        ({"unit": "unknown"}, "incompatible_unit"),
        ({"value": float("nan")}, "invalid_measurement"),
        ({"name": "unknown"}, "insufficient_data"),
    ]:
        rows = panel.copy()
        rows[index] = {**panel[index], **mutation}
        assert report._predict_model_with_status(rows, model) == (None, expected)
    model.predict_proba.assert_not_called()


@pytest.mark.parametrize("replace,reason", [
    ("", "insufficient_data"),
    ("TSH <0.4 mIU/L 0.4-4", "ambiguous_measurement"),
    ("TSH 2.2 mIU/L 0.4-4\nTSH 3 mIU/L 0.4-4", "ambiguous_measurement"),
    ("TSH 2200 µIU/L 0.4-4 mIU/L", "incompatible_unit"),
])
def test_individual_comparisons_survive_unavailable_estimate(replace, reason):
    text = PANEL.rsplit("\n", 1)[0].replace("14.5 g/dL", "10 g/dL").replace("90 mg/dL", "110 mg/dL")
    result = report.evaluate_report({"text": text + "\n" + replace + "\nCRP 5 mg/L"})
    assert result["mlPrediction"] is None and result["mlPredictionReason"]
    assert result["mlPredictionStatus"] == reason
    statuses = {row["name"]: row["status"] for row in result["parameters"]}
    assert set(statuses.values()) == {"low", "normal", "high", "unable_to_interpret"}
    if "<0.4" in replace:
        assert statuses["TSH"] == "low"
    if "2200" in replace:
        assert statuses["TSH"] == "normal"


@pytest.mark.parametrize("output", [[[np.nan, .2]], [[1.1, -.1]], [[.6, .6]], [[1]], RuntimeError()])
def test_failed_inference_preserves_parameters(model, monkeypatch, output):
    predict = Mock(return_value=output)
    if isinstance(output, Exception):
        predict.side_effect = output
    monkeypatch.setattr(report, "get_report_model", lambda cfg: model)
    monkeypatch.setattr(model, "predict_proba", predict)
    result = report.evaluate_report({"text": PANEL})
    assert result["summary"]["normal"] == 25
    assert result["mlPrediction"] is None and result["mlPredictionReason"]
    assert result["mlPredictionStatus"] == ("prediction_failed" if predict.side_effect else "invalid_output")


def test_load_failure_is_retryable(model, monkeypatch):
    monkeypatch.setattr(registry, "_cache", {})
    monkeypatch.setattr(registry, "_load_sklearn_model", Mock(side_effect=[None, model]))
    result = report.evaluate_report({"text": PANEL})
    assert result["summary"]["normal"] == 25
    assert result["mlPrediction"] is None and result["mlPredictionStatus"] == "model_load_failed"
    assert report.evaluate_report({"text": PANEL})["mlPredictionStatus"] == "available"


def test_unreadable_or_reordered_metadata_blocks_inference(panel, model, tmp_path, monkeypatch):
    path = tmp_path / "report_classifier.pkl"
    meta = path.with_name("report_classifier_meta.json")
    original = report._cfg.REPORT_MODEL_PATH.with_name(meta.name)
    monkeypatch.setattr(report._cfg, "REPORT_MODEL_PATH", path)
    predict = Mock()
    monkeypatch.setattr(model, "predict_proba", predict)
    assert report._predict_model_with_status(panel, model) == (None, "metadata_unavailable")
    metadata = json.loads(original.read_text())
    metadata["feature_names"].reverse()
    meta.write_text(json.dumps(metadata))
    assert report._predict_model_with_status(panel, model) == (None, "model_mismatch")
    predict.assert_not_called()


def test_sparse_report_does_not_produce_an_unsupported_prediction():
    registry.clear_cache()
    model = registry.get_report_model(report._cfg)
    assert model is not None

    partial_params = [
        {"name": "Hemoglobin", "value": 14.2, "unit": "g/dL"},
        {"name": "WBC", "value": 6.8, "unit": "thousand/uL"},
        {"name": "Platelets", "value": 240.0, "unit": "thousand/uL"},
        {"name": "Glucose", "value": 92.0, "unit": "mg/dL"},
    ]
    assert report._predict_model(partial_params, model) is None


def test_restored_synthetic_model_metadata_and_feature_contract():
    registry.clear_cache()
    model = registry.get_report_model(report._cfg)
    assert model is not None
    assert model.n_features_in_ == len(report.MODEL_FEATURES)
    assert list(model.classes_) == [0, 1]
    metadata = json.loads((Path(__file__).parent / "saved_models/report_classifier_meta.json").read_text())
    assert metadata["n_training"] == 6400
    assert metadata["test_accuracy"] == 0.98125
    assert metadata["feature_names"] == report.MODEL_FEATURES


def test_complete_supported_report_parameters_produce_a_prediction():
    registry.clear_cache()
    model = registry.get_report_model(report._cfg)
    from utils.preprocessing import REFERENCE_RANGES
    params = [{"name": feature, "value": sum(REFERENCE_RANGES[feature]) / 2,
               "unit": next(iter(report.MODEL_UNITS[feature]))} for feature in report.MODEL_FEATURES]

    prediction = report._predict_model(params, model)
    assert prediction is not None
    assert prediction["prediction"] in {"normal", "abnormal"}
    assert 0.0 <= prediction["abnormalProbability"] <= 1.0
    assert prediction["trainingData"] == "8,000 synthetic lab records"

    params_without_one_feature = [dict(param) for param in params if param["name"] != "hemoglobin"]
    assert report._predict_model(params_without_one_feature, model) is None

    incompatible_units = [dict(param) for param in params]
    next(param for param in incompatible_units if param["name"] == "glucose")["unit"] = "mmol/L"
    assert report._predict_model(incompatible_units, model) is None


