"""Stress the installed model against synthetic intervals, never patient data."""
import numpy as np

from training.report_experiment import MODEL_FEATURES, _cfg, get_report_model
from utils.preprocessing import REFERENCE_RANGES


def mock_panels(seed=7319, repeats=100):
    rng = np.random.default_rng(seed)
    lo, hi = np.array([REFERENCE_RANGES[key] for key in MODEL_FEATURES]).T
    span = hi - lo
    # Test both sides of every feature where a nonnegative excursion exists.
    columns, signs = np.where(np.column_stack((lo > 0, hi > 0)))
    columns = np.repeat(columns, repeats)
    upper = np.repeat(signs.astype(bool), repeats)
    rows = np.arange(len(columns))
    base = rng.uniform(lo, hi, size=(len(rows), len(lo)))
    yield "within", base, 0
    for name, minimum, maximum in (("near", .001, .05), ("clear", .2, .8)):
        panel = base.copy()
        gap = rng.uniform(minimum, maximum, len(rows)) * span[columns]
        panel[rows, columns] = np.where(upper, hi[columns] + gap,
                                        np.maximum(0, lo[columns] - gap))
        yield name, panel, 1
    multi = base.copy()
    for row in multi:
        indices = rng.choice(len(lo), 3, replace=False)
        row[indices] = hi[indices] + rng.uniform(.2, .8, 3) * span[indices]
    yield "three high", multi, 1


if __name__ == "__main__":
    model = get_report_model(_cfg)
    for group, panels, expected in mock_panels():
        predicted = model.predict(panels.astype(np.float32))
        correct = np.count_nonzero(predicted == expected)
        print(f"{group}: {correct}/{len(panels)} agree with synthetic intervals")
