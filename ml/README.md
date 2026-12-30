# SwasthaSetu ML Microservice

A Python/Flask ML service that provides medical inference for the Node.js backend.

## Architecture

```
Node.js backend  →  POST http://localhost:5001/analyze  →  Flask ML service
                                                              ├── report.py     (PDF/OCR and intervals)
                                                              ├── imaging.py    (EfficientNet-B0)
                                                              └── dermatology.py(ResNet-50 + text)
```

## Quick Start

### 1. Create virtual environment

```bash
cd ml
python -m venv venv
# Windows
venv\Scripts\activate
# macOS / Linux
source venv/bin/activate
```

### 2. Install CPU-only PyTorch first

```bash
pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
```

### 3. Install remaining dependencies

```bash
pip install -r requirements.txt
```

### 4. Configure environment

```bash
cp .env.example .env
# Edit .env as needed
```

### 5. Run the service

For local development, run `python app.py` from the `ml` directory. It binds to `127.0.0.1:5001` by default; override `ML_HOST` and `ML_PORT` if needed.

Production containers run the Flask app through Gunicorn. The Docker image binds inside its container network and requires `ML_API_KEY`; do not publish port 5001 to an untrusted host interface. Keep the backend and ML service on a private network and configure matching `ML_API_KEY` values.

---

## Routes

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Public liveness and model readiness only |
| GET | `/internal/health` | API-key-protected version, build, startup, and model metadata |
| POST | `/analyze` | Dispatch: `task` = `medical_report` / `medical_imaging` / `dermatology` |

### `/analyze` request body

```json
{
  "task": "medical_report",
  "file": {
    "name": "report.pdf",
    "mimeType": "application/pdf",
    "contentBase64": "<base64>"
  }
}
```

---

## Model Status

| Model | Status | Phase |
|-------|--------|-------|
| Report classifier | Offline experiment only | Disabled in service |
| X-ray EfficientNet-B0 | ⏳ Not trained | Phase 3 |
| Skin ResNet-50 | ⏳ Not trained | Phase 4 |

> Report uploads always require the local extraction service. Other tasks may use their configured Groq fallback. When the ML service is configured but unavailable, the backend returns the service error instead of hiding it with a fallback.
> The **symptom-text dermatology path** works immediately without any model.

---

## Training

Training scripts live in `training/`:

```
training/
  train_report.py       ← Phase 2: sklearn Random Forest on blood-test features
  train_imaging.py      ← Phase 3: fine-tune EfficientNet-B0 on Chest X-Ray dataset
  train_dermatology.py  ← Phase 4: fine-tune ResNet-50 on ISIC dataset

Dermatology training also writes:

- `saved_models/derm_resnet_curves.png` — training/validation loss and accuracy curves
- `saved_models/derm_resnet_confusion_matrix.png` — test-set confusion matrix
```

### Report interpretation and reference ranges

Python compares reliable measurements against printed intervals. When the reference cell is explicitly empty and the measurement is reliable, Node can apply a supported profile-based range. The final assessment identifies whether this happened. Missing tests are never filled in. Ambiguous results remain **Unable to Interpret**.

The report page and saved details use the final range assessment for new reports. It covers extracted rows only, including partial panels. Out-of-range results remain visible on the dashboard. The app does not infer urgency from interval deviations. Existing saved records are unchanged.

Partial and complete reports follow one path. The service never imports the classifier experiment or reads its weights or metadata. Health responses expose `report_analysis` as `deterministic`. The backend generates suggestions from the final comparisons and profile using local rules. New results omit prediction fields. Existing records remain readable without reanalysis.

Run `python check_report_uploads.py` from this directory with the existing Python environment, backend dependencies and Tesseract. It starts isolated local Flask and Express servers and checks multipart PDF uploads and in-memory history.

Run `python -m pytest -q test_report_layouts.py` to compare generated searchable PDFs against expected names, values, units, limits and statuses for all 24 column orders across four layouts. Run `python check_report_uploads.py --layouts` to send generated PNGs, JPEGs and image-only PDFs through the same local servers. This check counts unresolved rows separately and rejects missing rows or incorrect comparisons. The examples are synthetic layout tests, not a measure of clinical accuracy.

#### Offline research only

The saved classifier, metadata and training scripts are separate from the application. Explicitly call `training.report_experiment.evaluate_report(data)` for the original 25-feature experiment. The recorded 98.125% accuracy applies only to the original held-out synthetic data.

#### Reproducing the synthetic stress test

From `ml`, run `python benchmark_report.py` in the service environment. This tests the research model directly. Seed 7319 produces 100 examples per feasible feature and direction. The four groups share baselines to isolate the effect of changing measurements.

| Mock panel | Installed model agreement with the generator |
| --- | ---: |
| All within the configured intervals | 4,431 / 4,700 |
| One deviation of 0.1–5% of interval width | 405 / 4,700 |
| One deviation of 20–80% of interval width, floored at zero | 4,607 / 4,700 |
| Three high values | 4,700 / 4,700 |

These groups test numerical behavior. They do not model patient populations or physiological correlations. The generator in `training/report_samples.py` derives labels from the final float32 values for future training runs. Running the benchmark leaves the saved model untouched.

Run `python training/train_report.py --candidate` to train and benchmark a separate model under `saved_models/candidates`. This mode uses a held-out split and skips outer cross-validation. The corrected generator improved near-boundary detection to 4,539/4,700, but agreement on in-range panels fell to 3,881/4,700. The installed artifact was retained.

### Service security and resource limits

The detailed `/internal/health` route requires `Authorization: Bearer <ML_HEALTH_API_KEY>` or the service `ML_API_KEY`. It reports `version`, `build_id`, `startup_id`, `started_at`, process ID, and readiness so a deployment monitor can detect an old process. `ML_BUILD_ID` should be set to the release or commit identifier; otherwise the service hashes its parser and service entrypoint files at startup.

Configure these variables in `ml/.env` (the examples provide local defaults):

| Variable | Default | Purpose |
|---|---:|---|
| `ML_API_KEY` | empty in development; required in production | Authenticates backend-to-ML requests |
| `ML_HEALTH_API_KEY` | falls back to `ML_API_KEY` | Protects detailed operational health |
| `ML_SERVICE_VERSION`, `ML_BUILD_ID` | `1.0.0`, source hash | Release identity exposed on internal health |
| `ML_HOST`, `ML_PORT` | `127.0.0.1`, `5001` | Local bind address and port |
| `ML_MAX_UPLOAD_BYTES` | `10485760` | Raw upload size; keep aligned with backend `UPLOAD_MAX_BYTES` |
| `ML_MAX_PDF_PAGES` | `20` | Maximum PDF pages |
| `ML_MAX_IMAGE_PIXELS` | `25000000` | Maximum decoded image pixels and rasterized PDF page pixels |
| `ML_OCR_TIMEOUT_SECONDS` | `20` | Per OCR operation timeout, bounded by the request budget |
| `ML_PROCESSING_BUDGET_SECONDS` | `55` | Cooperative per-request processing budget |
| `ML_MAX_CONCURRENT_REQUESTS` | `2` | In-process inference concurrency cap |
| `ML_CORS_ORIGINS` | empty | Optional comma-separated browser origins; normal service calls are server-to-server |

The backend accepts only configured frontend origins from `FRONTEND_ORIGINS`; in development it permits localhost ports 3000 and 5173. Set production origins explicitly. Set `ML_API_URL` and the matching `ML_API_KEY` for backend-to-ML calls; tune `ML_PROVIDER_TIMEOUT_MS` to the request path. Backend upload limits are `UPLOAD_MAX_BYTES`, `UPLOAD_MAX_PDF_PAGES`, `UPLOAD_MAX_IMAGE_PIXELS`, and `UPLOAD_VALIDATION_TIMEOUT_MS`; `JSON_BODY_LIMIT` bounds non-multipart request bodies. Per-user analysis throttling is configured with `ANALYSIS_RATE_LIMIT_MAX` and `ANALYSIS_RATE_LIMIT_WINDOW_MS`; the in-memory limiter is per backend process, so multi-instance deployments should also enforce a shared edge or gateway limit.

The ML Docker image uses Gunicorn with one worker and two threads by default to limit duplicated model memory. Tune `ML_GUNICORN_WORKERS`, `ML_GUNICORN_THREADS`, and `ML_GUNICORN_TIMEOUT_SECONDS` together with the concurrency and processing budgets. Local Windows development continues to use Flask's built-in server; Gunicorn is used by the Linux container.

Report demographics are used transiently by the backend reference interpreter and are not added to AI prompts or saved as exact values. The saved interpretation includes the selected reference population, range, status, and source, which can indicate an age band or sex-specific category. Report, imaging, and skin-analysis submissions require explicit consent before provider processing. File contents may be sent to the configured provider after consent, but original filenames are not sent as metadata; temporary uploads are removed after processing. Analysis results remain in the authenticated user's history. Configure the same `ML_API_KEY` in the backend and Flask service to authenticate `/analyze` requests; production startup requires this key when the service is configured.

---

## Folder Structure

```
ml/
├── app.py                  Main Flask application
├── config.py               Environment-based configuration
├── requirements.txt        Python dependencies
├── .env.example            Environment template
├── models/
│   ├── architectures.py    EfficientNet + ResNet definitions
│   └── registry.py         Lazy model loader / cache
├── routes/
│   ├── health.py           GET /health
│   ├── report.py           medical_report task
│   ├── imaging.py          medical_imaging task
│   └── dermatology.py      dermatology task
├── utils/
│   └── preprocessing.py    Image decode, PDF extract, parameter parsing
├── training/               Training scripts (added in Phases 2–4)
└── saved_models/           Trained weight files (.pkl, .pth) — gitignored
```
