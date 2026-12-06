# SwasthaSetu ML Microservice

A Python/Flask ML service that provides medical inference for the Node.js backend.

## Architecture

```
Node.js backend  →  POST http://localhost:5001/analyze  →  Flask ML service
                                                              ├── report.py     (sklearn)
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

```bash
python app.py
```

Service starts on **http://localhost:5001**

---

## Routes

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Service + model status |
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
| Medical Report (sklearn RF) | ⏳ Not trained | Phase 2 |
| X-ray EfficientNet-B0 | ⏳ Not trained | Phase 3 |
| Skin ResNet-50 | ⏳ Not trained | Phase 4 |

> Until models are trained, the Flask service returns **503** for vision/report tasks,  
> and the Node.js backend automatically falls back to **Groq LLM**.  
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
