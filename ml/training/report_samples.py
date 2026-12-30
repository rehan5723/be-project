"""Synthetic training panels. Labels refer only to the supplied intervals."""
import numpy as np


def generate_dataset(ranges, n_samples, abnormal_ratio, seed):
    rng = np.random.default_rng(seed)
    lo, hi = np.asarray(list(ranges.values()), dtype=np.float32).T
    span = hi - lo
    shape = (n_samples, len(lo))
    # Resample tails instead of piling up observations at the endpoints.
    z = rng.normal(size=shape)
    while (outside := np.abs(z) > 2.5).any():
        z[outside] = rng.normal(size=outside.sum())
    panels = ((hi + lo) / 2 + z * span / 5).astype(np.float32)
    panels = np.clip(panels, lo, hi)
    count = int(n_samples * abnormal_ratio)
    for row in panels[:count]:
        indices = rng.choice(len(lo), rng.integers(1, 5), replace=False)
        for i in indices:
            # Include subtle deviations and avoid impossible lows below zero.
            if lo[i] > 0 and rng.random() < .5:
                row[i] = lo[i] - rng.uniform(.001, .8) * min(span[i], lo[i])
            else:
                row[i] = hi[i] + rng.uniform(.001, .8) * span[i]

    labels = np.any((panels < lo) | (panels > hi), axis=1).astype(np.int32)
    if labels.sum() != count:
        raise ValueError("Synthetic deviations did not survive float32 conversion")
    order = rng.permutation(n_samples)
    return panels[order], labels[order]
