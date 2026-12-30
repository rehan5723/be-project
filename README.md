# SwasthaSetu (Swasthya Setu)

> **AI-Assisted Healthcare Navigation, Report Analysis & Government Scheme Discovery Platform**

![React](https://img.shields.io/badge/Frontend-React%2018%20%2B%20Vite-61DAFB?style=flat-square&logo=react&logoColor=black)
![Node.js](https://img.shields.io/badge/Backend-Node.js%20%2B%20Express-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/Database-PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Python](https://img.shields.io/badge/ML%20Service-Flask%20%2B%20PyTorch%20%2B%20scikit--learn-3776AB?style=flat-square&logo=python&logoColor=white)
![Git LFS](https://img.shields.io/badge/Models-Git%20LFS-F64935?style=flat-square&logo=git&logoColor=white)

> **Medical Disclaimer:** SwasthaSetu provides **AI-assisted informational guidance only** and is **not** a medical diagnostic tool. Always consult a qualified healthcare professional for medical advice, diagnosis, or treatment.

---

## Problem Statement & Proposed Solution

### The Problem
Patients often receive blood/lab reports, X-ray/MRI scans, or skin-condition feedback filled with clinical jargon. Without immediate access to a specialist, it is difficult to tell whether a finding is **low**, **moderate**, or **high** urgency—or to discover which **Indian government healthcare schemes** can help cover treatment costs.

### The Solution
**SwasthaSetu** bridges this gap with a unified web application that:
- Parses and explains medical lab reports, chest X-rays/MRIs, and skin concerns in **plain language**.
- Highlights urgency levels (`low`, `moderate`, `high`) and actionable next steps.
- Surfaces relevant central (`All India`) and state-level government healthcare schemes.
- Combines **custom-trained local ML models** (Flask) with an automatic **Groq Cloud LLM/Vision fallback** for reliability.

---

## Key Features

- **Authentication & Security:** Email/mobile registration and login with `bcryptjs` password hashing, 7-day JWT sessions, owner-scoped record access, and password-reset links via Brevo HTTP API.
- **Medical Report Analysis (`/medical-reports`)** uses local PDF extraction and OCR, unit checks, printed or applicable profile-based reference ranges and rule-based suggestions in English and Hindi. Partial and complete reports follow the same workflow.
- **X-Ray / MRI Analysis (`/imaging`):** Upload medical scans for preliminary observations, confidence scores, and follow-up advice. Image uploads are checked with Groq Vision to confirm the requested modality before local or AI analysis; mismatches and uncertain checks are rejected.
- **Dermatology Analysis (`/dermatology`):** Upload a skin photo **or** describe symptoms in text to view possible conditions, precautions, things to avoid, and urgent warning signs. Image uploads are checked with Groq Vision to confirm they are skin photos before analysis.
- **Government Healthcare Schemes (`/government-schemes`):** Browse and filter central and state-specific healthcare support programmes.
- **History & Profile (`/history`, `/analysis/:id`, `/profile`):** View and delete only your own PostgreSQL `JSONB` analyses and update your own health profile. Original uploads are temporary and removed after processing.
- **Patient Profile Onboarding:** New and incomplete accounts must complete their name, date of birth, and an explicit biological-sex choice (including unknown/prefer-not-to-say) before using authenticated app features. Height, weight, blood group, conditions, medications, allergies, and pregnancy status remain optional; demographic values are used for backend reference-range interpretation, not sent to AI providers.
- **Graceful Fallbacks:** In-memory development mode still verifies JWTs and isolates each account's profile and analysis history. Production requires PostgreSQL, a JWT secret, and an ML API key whenever the Flask service is configured.

---

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, Vite 5, React Router v6, Tailwind CSS 3, Lucide React |
| **Backend** | Node.js, Express 4, `multer`, `bcryptjs`, `jsonwebtoken`, `pg`, `pdf-parse`, `groq-sdk`, `cors`, `dotenv` |
| **Database** | PostgreSQL (`JSONB` + relational foreign keys, including required analysis ownership) |
| **Email** | Brevo v3 SMTP HTTP API (`backend/src/email.js`) |
| **ML Microservice** | Python, Flask 3, PyTorch 2.3.1 (CPU), TorchVision 0.18.1, scikit-learn 1.4.2, `joblib`, PyMuPDF (`fitz`), `pytesseract`, Pillow |
| **External AI Fallback** | Groq Cloud API (`openai/gpt-oss-120b` for text, `qwen/qwen3.8-27b` for vision) |

---

## System Architecture

```mermaid
flowchart TD
    User["User Browser (React + Vite :3000)"] -->|"/api/* proxy (HTTP + JWT)"| Backend["Node.js + Express Backend (:4000)"]

    Backend -->|"pg Pool (SQL + JSONB)"| DB["PostgreSQL Database (:5432)"]
    Backend -->|"Brevo v3 HTTP API"| Email["Password Reset Emails"]
    Backend -->|"1. POST /analyze (if ML_API_URL set)"| ML["Python Flask ML Service (:5001)"]

    subgraph ML_Models ["Custom-Trained Models (ml/saved_models)"]
        M2["xray_efficientnet.pth (EfficientNet-B0)"]
        M3["derm_resnet.pth (ResNet-50)"]
    end

    ML -->|Reports| R["PDF and OCR extraction, unit and reference checks"]
    R --> Backend
    ML -->|Imaging and dermatology| ML_Models
    Backend -->|"2. Fallback if ML unavailable / HTTP 503"| Groq["Groq Cloud API (GPT-OSS-120B / Qwen3.8-27B)"]
    Backend -->|"3. Fallback if GROQ_API_KEY unset"| Demo["Development Baseline JSON"]
```

For a deeper breakdown including ER diagrams and sequence flows, see [PROJECT_ARCHITECTURE.md](./PROJECT_ARCHITECTURE.md).

---

## ML Models & Verified Metrics

All trained weights are stored in `ml/saved_models/` and tracked with **Git LFS**:

| Model | Weight File | Architecture / Algorithm | Dataset & Split | Verified Test Metrics |
| :--- | :--- | :--- | :--- | :--- |
| **Report classifier (offline research only)** | `ml/saved_models/report_classifier.pkl` | `StandardScaler` + `VotingClassifier(RandomForest + GradientBoosting, soft)` + `CalibratedClassifierCV` | Synthetic lab data (`train_report.py`): 8,000 samples, 25 features (6,400 train / 1,600 test) | **Accuracy:** `98.13%` (`0.98125`), **ROC-AUC:** `0.9984` |
| **X-Ray Classifier** | `ml/saved_models/xray_efficientnet.pth` | Frozen ImageNet `EfficientNet-B0` + `Dropout(0.3)` + `Linear(1280 → 2)` | Kaggle Chest X-Ray (`--mode kaggle`, `train_imaging.py`): `Normal` vs `Pneumonia` | **Accuracy:** `85.42%` (`0.8542`, 30 epochs) |
| **Dermatology Classifier** | `ml/saved_models/derm_resnet.pth` | Frozen ImageNet `ResNet-50` + `Dropout(0.4)` + `Linear(2048 → 7)` | ISIC 2018 / HAM10000 (`--mode isic`, `train_dermatology.py`): 7 skin lesion classes | **Accuracy:** `69.51%` (`0.6951`, 30 epochs) |

*(Text-only dermatology symptoms in `ml/routes/dermatology.py` use a keyword heuristic when running locally, or `openai/gpt-oss-120b` via Groq fallback.)*

### Dataset Sources (For Re-Training)
Raw datasets are excluded from Git (`ml/training/data/`). To re-train from scratch:
- **Experimental report classifier:** Generated offline by `ml/training/train_report.py`.
- **Chest X-Ray:** Kaggle Chest X-Ray Pneumonia (`paultimothymooney/chest-xray-pneumonia`) → extract to `ml/training/data/chest_xray/`.
- **Dermatology:** ISIC 2018 / HAM10000 (`HAM10000_metadata.csv` + image parts) → extract to `ml/training/data/isic2018/`.

---

## Project Folder Structure

```text
SwasthaSetu/
├── frontend/                  # React 18 + Vite + Tailwind CSS client (:3000)
│   └── src/
│       ├── pages/             # Landing, Auth, Dashboard, MedicalReports, Imaging, Dermatology, Schemes, History, Profile, Settings
│       ├── components/common/ # Card, Button, Badge, Modal, Toast, Loading, Input, ProtectedRoute
│       ├── context/           # AuthContext (localStorage session persistence)
│       ├── layouts/           # AppShell, Sidebar, TopNav
│       └── services/api.js    # Centralized API client
├── backend/                   # Node.js + Express REST API (:4000)
│   ├── schema.sql             # PostgreSQL schema (users, analyses, schemes, password_reset_tokens)
│   ├── test/api.test.js       # Backend API tests (node --test)
│   └── src/
│       ├── index.js           # Express server, routes, multer uploads, JWT auth
│       ├── db.js              # PostgreSQL connection pool
│       ├── groq.js            # Groq SDK client
│       ├── email.js           # Brevo password-reset email sender
│       ├── seed.js            # Seeds government schemes into PostgreSQL
│       └── ml/analyzer.js     # 3-tier ML/Groq/baseline orchestration
└── ml/                        # Python Flask ML Microservice (:5001)
    ├── app.py                 # Flask entrypoint & /analyze dispatcher
    ├── config.py              # Paths, labels, thresholds
    ├── models/                # architectures.py & registry.py
    ├── routes/                # health.py, report.py, imaging.py, dermatology.py
    ├── saved_models/          # .pkl, .pth weights (Git LFS) & *_meta.json
    └── training/              # train_report.py, train_imaging.py, train_dermatology.py
```

---

## Prerequisites & Installation

- **Node.js** 18+ and **npm**
- **Python** 3.10+
- **Git LFS** (`git lfs install` — required so `.pkl` and `.pth` model weights download after cloning)
- **PostgreSQL** 15+ *(required in production; optional isolated in-memory mode for local development)*
- **Tesseract OCR** *(optional — needed by `pytesseract` in `ml/` for image-based lab report OCR)*

### 1. Clone the Repository (with Git LFS)
```bash
git lfs install
git clone https://github.com/rehan5723/Swastha-Setu.git
cd Swastha-Setu
```

### 2. PostgreSQL Database Setup
Create a database named `swasthasetu`, apply the idempotent schema/migrations, and seed the government schemes:
```bash
psql -U postgres -c "CREATE DATABASE swasthasetu;"
psql -U postgres -d swasthasetu -f backend/schema.sql
```

### 3. Environment Configuration
Copy the example environment files and fill in your credentials:
- **Backend:** copy `backend/.env.example` → `backend/.env`
  - Set `DATABASE_URL`, a strong `JWT_SECRET`, `ML_API_URL=http://localhost:5001/analyze`, and the same `ML_API_KEY` configured for Flask. Optionally set `GROQ_API_KEY` and `BREVO_API_KEY` / `EMAIL_FROM`.
- **ML Service:** copy `ml/.env.example` → `ml/.env`
  - Set the same `ML_API_KEY` used by the backend; defaults to `ML_PORT=5001` and `ML_DEVICE=cpu`.

The schema creates `analyses.user_id` as required for new databases. For existing databases it adds an idempotent, non-destructive `NOT VALID` ownership constraint: legacy rows with unknown owners remain inaccessible through the API and are not deleted automatically. They must be reviewed and assigned an owner through an authorized data-recovery process before any migration can validate that constraint.

### 4. Install & Run All Services

Open three terminals:

**Terminal 1 — ML Service (Port 5001):**
```bash
cd ml
python -m venv venv
# Windows: venv\Scripts\activate  |  macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
python app.py
```

**Terminal 2 — Backend API (Port 4000):**
```bash
cd backend
npm install
npm run seed:schemes   # Only needed if PostgreSQL is configured
npm run dev
```

**Terminal 3 — Frontend (Port 3000):**
```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

---

## Limitations & Future Scope

### Limitations
- **Not a diagnostic medical device:** Provides preliminary AI-assisted guidance only.
- **Report limitations** include ambiguous layouts and OCR errors. Review extracted results against the original. The synthetic classifier runs only in offline research.
- **Scoped imaging:** `xray_efficientnet.pth` only classifies chest X-rays (`Normal` vs `Pneumonia`).
- **Dermatology domain shift:** Trained on clinical dermoscopy images (HAM10000) rather than smartphone camera photos, with a 58× class imbalance.

### Future Scope
- Fine-tune upper CNN layers with data augmentation and smartphone skin datasets (e.g., Fitzpatrick17k / PAD-UFES-20).
- Separate dedicated X-ray and MRI models with multi-disease labels and Grad-CAM heatmaps.
- Add out-of-distribution image rejection and regional Indian language support.
