"""Prepare a local, version-pinned BRISC archive. No network access or training.

python -B ml/training/prepare_brisc.py D:/SwasthaSetu-data/mri/brisc2025/v6
Requires kaggle.json and brisc2025.zip. The input archive is never modified.
"""
import argparse
from collections import Counter, defaultdict
import csv
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import sys
from zipfile import ZipFile

os.environ["OPENBLAS_NUM_THREADS"] = "2"
os.environ["MKL_NUM_THREADS"] = "2"
import numpy as np
from PIL import Image, ImageOps, __version__ as pillow_version
import scipy
from scipy.fft import dctn

LABELS = ("glioma", "meningioma", "pituitary", "noTumour")
SIZE = 224
SEED = 42


def sha(data):
    return hashlib.sha256(data).hexdigest()


def write_csv(path, rows, fields=None):
    with path.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields or list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def write_json(path, data):
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False, sort_keys=True) + "\n", encoding="utf-8")


def letterbox(gray):
    resized = ImageOps.contain(gray, (SIZE, SIZE), method=Image.Resampling.LANCZOS)
    canvas = Image.new("L", (SIZE, SIZE), 0)
    canvas.paste(resized, ((SIZE - resized.width) // 2, (SIZE - resized.height) // 2))
    return canvas


def fingerprint(im):
    # The normalised views are used solely to detect similar images.
    gray = np.asarray(im, dtype=np.uint8)
    small = np.asarray(im.resize((32, 32), Image.Resampling.LANCZOS), dtype=np.float32)
    freq = dctn(small, norm="ortho")[:8, :8]
    phash = int.from_bytes(np.packbits(freq > np.median(freq)).tobytes())
    gradient = np.asarray(im.resize((9, 8), Image.Resampling.LANCZOS))
    dhash = int.from_bytes(np.packbits(gradient[:, 1:] > gradient[:, :-1]).tobytes())
    box = im.point(lambda x: 255 if x > 12 else 0).getbbox()
    views = []
    for view in (im, im.crop(box) if box else im):
        a = np.asarray(view.resize((48, 48), Image.Resampling.BILINEAR), dtype=np.float32)
        a = a - a.mean()
        views.append(a.ravel() / max(float(np.linalg.norm(a)), 1e-8))
    edge = np.concatenate([gray[:5].ravel(), gray[-5:].ravel(), gray[5:-5, :5].ravel(), gray[5:-5, -5:].ravel()])
    features = dict(phash=f"{phash:016x}", dhash=f"{dhash:016x}",
                    brightness=round(float(gray.mean()), 3), black_pct=round(float((gray < 10).mean()*100), 2),
                    bright_edge_pixels=int((edge >= 200).sum()))
    return features, views


def duplicate_groups(rows, views):
    """Blockwise all-pairs scan with transitive grouping, including mirrored copies."""
    parents = list(range(len(rows)))

    def find(i):
        while i != parents[i]:
            parents[i] = parents[parents[i]]
            i = parents[i]
        return i

    def link(i, j):
        a, b = sorted((find(i), find(j)))
        parents[b] = a

    edges = []
    ph, dh = (np.array([int(r[k], 16) for r in rows], dtype=np.uint64) for k in ("phash", "dhash"))
    full, crop = np.asarray(views, dtype=np.float32).transpose(1, 0, 2)
    mirrored = crop.reshape(-1, 48, 48)[:, :, ::-1].copy().reshape(-1, 48*48)
    for start in range(0, len(rows), 64):
        block = slice(start, start+64)
        a = full[block] @ full[start:].T
        b = crop[block] @ crop[start:].T
        c = mirrored[block] @ crop[start:].T
        sim = np.maximum(np.maximum(a, b), c)
        pd = np.bitwise_count(ph[block, None] ^ ph[None, start:])
        dd = np.bitwise_count(dh[block, None] ^ dh[None, start:])
        hits = (sim >= .985) | ((pd <= 6) & (dd <= 8) & (sim >= .90))
        for x, y in zip(*np.nonzero(np.triu(hits, k=1))):
            i, j = int(x+start), int(y+start)
            p, q = rows[i], rows[j]
            kind = next((k for k in ("file_sha256", "pixel_sha256", "input_sha256") if p[k] == q[k]), "near")
            link(i, j)
            edges.append(dict(left=p["source"], right=q["source"], kind=kind,
                              cross_split=p["published"] != q["published"], conflict=p["label"] != q["label"],
                              phash_distance=int(pd[x, y]), dhash_distance=int(dd[x, y]),
                              correlation=round(float(sim[x, y]), 6),
                              view=("full", "crop", "mirror")[int(np.argmax([a[x,y], b[x,y], c[x,y]]))]))
    groups = defaultdict(list)
    for i, row in enumerate(rows):
        row["group"] = f"g{find(i):05d}"
        groups[row["group"]].append(row)
    return edges, groups

def check_metadata(archive):
    """Validate both publisher sidecars and the ZIP members before processing."""
    for filename in ("manifest.csv", "manifest.json"):
        member = "brisc2025/" + filename
        if sha(archive.read(member)) != archive.read(member+".sha256").decode().split()[0]:
            raise ValueError("Publisher manifest checksum mismatch: "+filename)
    data = archive.read("brisc2025/manifest.csv").decode("utf-8-sig")
    files = {}
    for record in csv.DictReader(io.StringIO(data)):
        name = "brisc2025/" + record["relative_path"].replace("\\", "/")
        if name in files or archive.getinfo(name).file_size != int(record["file_size_bytes"]):
            raise ValueError("Duplicate metadata key or size mismatch: "+name)
        if sha(archive.read(name)) != record["sha256"]:
            raise ValueError("Publisher file checksum mismatch: "+name)
        files[name] = record
    expected = {n for n in archive.namelist() if "/classification_task/" in n or "/segmentation_task/" in n}
    if set(files) != expected:
        raise ValueError("Publisher manifest coverage mismatch")
    print("Verified", len(files), "member checksums", flush=True)
    return files


def inspect(archive, output):
    records = check_metadata(archive)
    rows, views, issues = [], [], []
    names = set(archive.namelist())
    if len(names) != len(archive.infolist()):
        raise ValueError("ZIP has duplicate paths")
    codes = {"glioma": "gl", "meningioma": "me", "pituitary": "pi", "no_tumor": "no"}
    pattern = re.compile(r"brisc2025_(train|test)_(\d+)_(\w+?)_(ax|co|sa)_(t1)\.jpg")
    for source in sorted(names):
        if "/classification_task/" not in source or source.endswith("/"):
            continue
        file = PurePosixPath(source)
        folder, published = file.parent.name, file.parent.parent.name
        match = pattern.fullmatch(file.name)
        if not match or folder not in codes or match[1] != published or match[3] != codes[folder]:
            issues.append(dict(source=source, reason="path_label_plane_or_format"))
            continue
        record = records[source]
        if (record["tumor_label"] != folder or record["split"] != published or record["task"] != "classification"
                or record["plane_code"] != match[4] or record["tumor_code"] != match[3]
                or record["sequence"].lower() != match[5] or record["filename"] != file.name):
            issues.append(dict(source=source, reason="publisher_label_mismatch"))
            continue
        try:
            data = archive.read(source)
            with Image.open(io.BytesIO(data)) as image:
                if image.format != "JPEG" or getattr(image, "n_frames", 1) != 1 or not data.endswith(b"\xff\xd9"):
                    raise ValueError("invalid JPEG")
                image.load()
                mode = image.mode
                gray = ImageOps.exif_transpose(image).convert("L")
            width, height = gray.size
            if (int(record["width"]), int(record["height"])) != gray.size:
                raise ValueError("publisher dimension mismatch")
            if gray.getextrema()[0] == gray.getextrema()[1]:
                raise ValueError("constant image")
        except (ValueError, OSError) as error:
            issues.append(dict(source=source, reason=str(error)))
            continue
        label = "noTumour" if folder == "no_tumor" else folder
        seg = f"brisc2025/segmentation_task/{published}"
        mask = f"{seg}/masks/{file.stem}.png"
        twin = f"{seg}/images/{file.name}"
        mask_flag = "absent"
        if mask in names:
            with Image.open(io.BytesIO(archive.read(mask))) as annotation:
                if annotation.format != "PNG" or annotation.size != gray.size:
                    mask_flag = "bad_dimensions_or_format"
                else:
                    mask_flag = "nonempty" if annotation.convert("L").getbbox() else "empty"
        twin_flag = "absent"
        if twin in names:
            pair = archive.read(twin)
            if pair == data:
                twin_flag = "identical"
            else:
                with Image.open(io.BytesIO(pair)) as image:
                    twin_flag = "pixels_match" if image.size == gray.size and image.convert("L").tobytes() == gray.tobytes() else "differs"
        result = letterbox(gray)
        features, vectors = fingerprint(result)
        row = dict(source=source, published=published, label=label, plane=match[4], sequence=match[5],
                   width=width, height=height, mode=mode, segmentation_image=twin_flag, mask=mask_flag,
                   file_sha256=sha(data), pixel_sha256=sha(f"{width}x{height}:".encode()+gray.tobytes()),
                   input_sha256=sha(result.tobytes()), **features, split="excluded", reason="", path="")
        if (mask_flag == "bad_dimensions_or_format" or twin_flag == "differs" or
                (label != "noTumour" and (mask_flag == "absent" or twin_flag == "absent")) or
                (label == "noTumour" and mask_flag == "nonempty") or
                (label != "noTumour" and mask_flag == "empty")):
            row["reason"] = "annotation_review"
        rows.append(row)
        views.append(vectors)
        if len(rows) % 1000 == 0:
            print("Decoded", len(rows), flush=True)
    write_csv(output/"invalid.csv", issues, ["source", "reason"])
    return rows, views, issues

def assign(groups):
    strata = defaultdict(list)
    for members in groups.values():
        if len({r["label"] for r in members}) > 1:
            for row in members:
                row["reason"] = "label_conflict"
            continue
        if any(r["reason"] for r in members):
            for row in members:
                row["reason"] = "annotation_review"
            continue
        # Never put a test example in development. Keep one test representative
        # per component and exclude every linked development example.
        keep = min(members, key=lambda r: (r["published"] != "test", r["source"]))
        for row in members:
            if row is not keep:
                row["reason"] = "test_overlap" if row["published"] != keep["published"] else "duplicate"
        if keep["published"] == "test":
            keep["split"] = "test"
        else:
            strata[keep["label"], keep["plane"]].append(keep)
    for items in strata.values():
        items.sort(key=lambda r: sha(f"{SEED}:{r['source']}".encode()))
        n = round(len(items) * .2)
        for i, row in enumerate(items):
            row["split"] = "validation" if i < n else "train"


def counts(rows, key):
    return dict(sorted(Counter(str(r[key]) for r in rows).items()))


def describe(rows):
    return {label: {
        "n": len(items), "plane": counts(items, "plane"), "mode": counts(items, "mode"),
        "width_range": [min(r["width"] for r in items), max(r["width"] for r in items)],
        "height_range": [min(r["height"] for r in items), max(r["height"] for r in items)],
        "dimensions_top": Counter(f"{r['width']}x{r['height']}" for r in items).most_common(6),
        "mean_black_pct": round(float(np.mean([r["black_pct"] for r in items])), 2),
        "mean_brightness": round(float(np.mean([r["brightness"] for r in items])), 2),
        "bright_edge_ge10": sum(r["bright_edge_pixels"] >= 10 for r in items),
    } for label in LABELS if (items := [r for r in rows if r["label"] == label])}


def prepare(root):
    info = json.loads((root/"kaggle.json").read_text(encoding="utf-8-sig"))
    if info["ref"] != "briscdataset/brisc2025" or info["currentVersionNumber"] != 6:
        raise ValueError("Expected BRISC 2025 v6")
    source = root/"brisc2025.zip"
    with source.open("rb") as stream:
        md5 = hashlib.file_digest(stream, "md5").hexdigest()
    if md5 != "542b481f8a3db268c9afb7eca497b2a5":
        raise ValueError("BRISC archive differs from Kaggle's storage checksum")
    with source.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    output = root/"prepared"
    if (output/"test.csv").exists():
        raise FileExistsError("Refusing to overwrite the frozen test set")
    output.mkdir(exist_ok=True)
    with ZipFile(source) as archive:
        if sum(i.file_size for i in archive.infolist()) != info["totalBytes"]:
            raise ValueError("Uncompressed size mismatch")
        damaged = archive.testzip()
        if damaged:
            raise ValueError("Bad ZIP member: "+damaged)
        rows, views, issues = inspect(archive, output)
        if len(rows) + len(issues) != 6000 or len(rows) < 5000:
            raise ValueError("Unexpected dataset layout; inspect invalid.csv")
        edges, groups = duplicate_groups(rows, views)
        del views
        assign(groups)
        write_csv(output/"pairs.csv", edges, ["left", "right", "kind", "cross_split", "conflict",
                                             "phash_distance", "dhash_distance", "correlation", "view"])
        for name in ("train", "validation", "test"):
            (output/"images"/name).mkdir(parents=True, exist_ok=True)
        retained = [r for r in rows if r["split"] != "excluded"]
        for key in ("group", "input_sha256", "file_sha256", "pixel_sha256"):
            if len({r[key] for r in retained}) != len(retained):
                raise ValueError("Duplicate retained: "+key)
        for r in retained:
            if (r["split"] == "test") != (r["published"] == "test"):
                raise ValueError("Test boundary violation")
            relative = f"images/{r['split']}/{r['input_sha256']}.png"
            with Image.open(io.BytesIO(archive.read(r["source"]))) as image:
                result = letterbox(ImageOps.exif_transpose(image).convert("L"))
            result.save(output/relative, compress_level=1)
            r["path"] = relative
    write_csv(output/"inventory.csv", rows)
    write_csv(output/"exclusions.csv", [r for r in rows if r["reason"]], list(rows[0]))
    summary = dict(archive_sha256=digest, versions=dict(python=sys.version.split()[0], pillow=pillow_version,
                   numpy=np.__version__, scipy=scipy.__version__),
                   inventory=describe(rows), invalid=len(issues), segmentation=counts(rows, "segmentation_image"),
                   mask=counts(rows, "mask"), exclusions=counts([r for r in rows if r["reason"]], "reason"),
                   published={s:counts([r for r in rows if r["published"] == s],"label") for s in ("train","test")},
                   pair_types=counts(edges, "kind"), cross_pairs=sum(e["cross_split"] for e in edges),
                   cross_groups=sum(len({r["published"] for r in g}) > 1 for g in groups.values()),
                   conflict_groups=sum(len({r["label"] for r in g}) > 1 for g in groups.values()),
                   multi_groups=sum(len(g)>1 for g in groups.values()), max_group=max(map(len,groups.values())),
                   redundant={k:len(rows)-len({r[k] for r in rows}) for k in ("file_sha256","pixel_sha256","input_sha256")},
                   final={}, manifests={})
    for split in ("train","validation","test"):
        part = [r for r in retained if r["split"] == split]
        if set(counts(part, "label")) != set(LABELS):
            raise ValueError("Missing class: "+split)
        csv_path = output/(split+".csv")
        write_csv(csv_path, part)
        summary["final"][split] = counts(part,"label")
        summary["manifests"][split] = sha(csv_path.read_bytes())
    write_json(output/"preprocessing.json", {
        "dataset": info["ref"], "version": 6, "archive_sha256": digest, "classes": LABELS,
        "split": {"seed": SEED, "validation_fraction": .20, "stratify": ["label","plane"],
                  "ordering":"SHA256 of UTF-8 seed:source, ascending; round validation count per stratum"},
        "offline": ["EXIF transpose", "PIL convert L", "contain Lanczos", "center on black, odd extra bottom/right"],
        "format":"PNG", "size":[SIZE,SIZE], "mode":"L",
        "loader": {"channels":"repeat L three times", "scale":"float32 / 255", "mean":[.485,.456,.406],
                   "std":[.229,.224,.225],"augmentation":None},
        "patient_ids":False, "evaluation_unit":"image", "sequence":"T1 (filename); contrast not individually verified",
    })
    write_json(output/"summary.json", summary)
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    prepare(parser.parse_args().root.resolve())
