# SwasthaSetu (Swasthya Setu) — System Architecture & Presentation Guide

> **Purpose:** Self-contained architecture reference for project presentation and viva preparation. Every file path, API route, schema table, and ML metric in this document is verified directly against the repository.

---

## 1. Project Overview

### Problem Statement
Everyday patients—especially in underserved communities—often receive blood/lab reports, X-ray/MRI scans, or skin-condition feedback filled with complex medical terminology. They struggle to know:
1. Whether a lab value or symptom is **low**, **moderate**, or **high** urgency.
2. What the findings mean in **plain language**.
3. Which **Indian government healthcare schemes** (such as Ayushman Bharat / state programmes) might support them.

### Proposed Solution
**SwasthaSetu** is an AI-assisted healthcare navigation web platform that acts as a **digital triage & guidance bridge**:
- Translates lab reports, medical scans, and skin concerns into plain-English summaries with urgency indicators and next-step guidance.
- Surfaces relevant central and state government healthcare schemes.
- Explicitly displays non-diagnostic disclaimers reminding users to consult a qualified healthcare professional.

### Major Features
| Feature | Route | Description |
| :--- | :--- | :--- |
| **User Auth & Profile** | `/login`, `/register`, `/forgot-password`, `/reset-password`, `/profile` | Account registration, email/mobile login, password reset via email, and personal/health profile management. |
| **Medical Report Analysis** | `/medical-reports` | Upload PDF or image (JPG/PNG) lab reports; extracts parameters, compares reference ranges, and summarizes urgency. |
| **X-Ray / MRI Imaging** | `/imaging` | Upload X-ray or MRI images; returns preliminary observations, confidence scores, and follow-up advice. |
| **Dermatology Analysis** | `/dermatology` | Upload a skin photo **or** describe symptoms in text; returns possible conditions, precautions, things to avoid, and urgent warning signs. |
| **Government Schemes** | `/government-schemes` | Lists and filters central (`All India`) and state-specific healthcare support schemes. |
| **Analysis History & Details** | `/history`, `/analysis/:id` | Chronological log of past analyses with detailed parameter/finding breakdowns. |

---

## 2. Technology Stack

| Layer | Technologies & Libraries | Purpose |
| :--- | :--- | :--- |
| **Frontend** | React 18, Vite 5, React Router v6, Tailwind CSS 3, Lucide React | Single-page UI, client-side routing, dev `/api` proxy, utility styling, and icons. |
| **Backend** | Node.js, Express 4, `multer`, `bcryptjs`, `jsonwebtoken`, `pg`, `pdf-parse`, `groq-sdk`, `cors`, `dotenv` | REST API server, file uploads (max 10 MB), password hashing, 7-day JWT auth, PostgreSQL queries, PDF text extraction, and Groq AI fallback. |
| **Database** | PostgreSQL (`backend/schema.sql`) | Relational storage for users, reset tokens, schemes, and flexible `JSONB` analysis results. *(Falls back to in-memory data if `DATABASE_URL` is unset.)* |
| **Email Service** | Brevo HTTP API (`backend/src/email.js`) | Sends password-reset links using `BREVO_API_KEY`. |
| **ML Microservice** | Python, Flask 3, `flask-cors`, PyTorch 2.3.1 (CPU), TorchVision 0.18.1, scikit-learn 1.4.2, `joblib`, PyMuPDF (`fitz`), `pytesseract`, Pillow, NumPy | Serves 3 custom-trained local ML/DL models over HTTP (`POST /analyze`, `GET /health`). |
| **External AI Fallback** | Groq Cloud API (`openai/gpt-oss-120b`, `qwen/qwen3.8-27b`) | Fallback text and vision inference when local ML is unconfigured, unreachable, or returns `503 model_not_ready`. |

---

## 3. High-Level Architecture

```mermaid
flowchart TD
    User["User Browser (React + Vite :3000)"] -->|"/api/* proxy (HTTP + JWT)"| Backend["Node.js + Express Backend (:4000)"]

    Backend -->|"pg Pool (SQL + JSONB)"| DB["PostgreSQL Database"]
    Backend -->|"Brevo v3 HTTP API"| Email["Password Reset Emails"]
    Backend -->|"1. POST /analyze (if ML_API_URL set)"| ML["Python Flask ML Service (:5001)"]

    subgraph ML_Models ["Local Custom-Trained Models (ml/saved_models)"]
        M1["report_classifier.pkl (RF + GB + Calibration)"]
        M2["xray_efficientnet.pth (EfficientNet-B0)"]
        M3["derm_resnet.pth (ResNet-50)"]
    end

    ML --> ML_Models
    Backend -->|"2. Fallback if ML unavailable / HTTP 503"| Groq["Groq Cloud API (GPT-OSS-120B / Qwen3.8-27B)"]
    Backend -->|"3. Fallback if GROQ_API_KEY unset"| Demo["Development Baseline (Demo JSON)"]
```

---

## 4. Frontend Architecture (`frontend/src/`)

### Routing & Layout
- Defined in `frontend/src/App.jsx` using `createBrowserRouter`.
- **Public routes:** `/`, `/login`, `/register`, `/forgot-password`, `/reset-password`.
- **App Shell routes (`AppShell.jsx` with `Sidebar.jsx` + `TopNav.jsx`):** `/dashboard`, `/medical-reports`, `/imaging`, `/dermatology`, `/government-schemes`, `/history`, `/analysis/:id`, `/profile`, `/settings`.

### State Management & Hooks
- **`AuthContext` (`frontend/src/context/AuthContext.jsx`):** Global authentication state wrapped around the entire app. Persists `{ user, token }` in `localStorage` under `swasthya_setu_session` so page refreshes do not log the user out.
- **`ToastProvider` (`frontend/src/components/common/Toast.jsx`):** Global notification alerts.
- **Component Hooks (`useState`, `useEffect`, `useRef`):** Each page manages local UI state (selected file, `processing` spinner, step progress timer, and `result` JSON).

### API Communication (`frontend/src/services/api.js`)
- All HTTP requests are centralized in `api.js` (never raw `fetch` inside page components).
- `request(path, options)` reads the JWT token from `localStorage`, attaches `Authorization: Bearer <token>`, and sends requests to `/api/...` (proxied by `frontend/vite.config.js` to `http://localhost:4000`).
- File uploads use `FormData`; JSON requests use `Content-Type: application/json`.

---

## 5. Backend Architecture (`backend/src/`)

### Entry Point & Middleware (`backend/src/index.js`)
- **`cors()`** and **`express.json()`** enable cross-origin requests and JSON body parsing.
- **`multer`** saves uploaded files to `backend/uploads/` with a **10 MB limit**, allowing only `application/pdf`, `image/jpeg`, `image/png`, and `image/webp`.
- **`requireAuth` middleware:** Verifies `Authorization: Bearer <token>` using `jsonwebtoken` (`JWT_SECRET`) when PostgreSQL (`DATABASE_URL`) is enabled, attaching `req.userId`.

### REST API Endpoints

| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | Validates fields, hashes password (`bcryptjs`, cost 12), creates user, returns 7-day JWT. |
| `POST` | `/api/auth/login` | Public | Authenticates by email or mobile (+ country code), verifies password hash, returns JWT. |
| `POST` | `/api/auth/forgot-password` | Public | Generates 32-byte token, stores SHA-256 hash (1-hr expiry), sends Brevo reset email. |
| `POST` | `/api/auth/reset-password` | Public | Verifies token hash & expiry (requires PostgreSQL), updates password hash. |
| `GET` / `PUT` | `/api/profile` | Protected | Reads or updates user profile fields (`name`, `mobile`, `state`, `district`, `dob`, `gender`, `bloodGroup`). |
| `POST` | `/api/analysis/report` | Protected | Accepts `file` via `multer`, runs `analyzeReport()`, saves to DB, returns `201`. |
| `POST` | `/api/analysis/imaging` | Protected | Accepts `file` + `type` (`xray` or `mri`), runs `analyzeImaging()`, saves to DB, returns `201`. |
| `POST` | `/api/analysis/dermatology` | Protected | Accepts `file` (`method='image'`) or `symptoms` (`method='symptoms'`), runs `analyzeDermatology()`, saves to DB. |
| `GET` | `/api/history` | Protected | Lists past analyses ordered by `analyzed_at DESC`. |
| `GET` | `/api/analysis/:id` | Protected | Fetches a single analysis result by ID (scoped to `user_id`). |
| `GET` | `/api/schemes` | Public | Returns schemes, optionally filtered by `?state=...` (`All India` + matching state). |
| `GET` | `/api/hello` | Public | Backend health check. |

---

## 6. Database Architecture (`backend/schema.sql` & `backend/src/db.js`)

PostgreSQL was chosen for **relational integrity** (users, reset tokens, foreign keys) combined with **`JSONB`** columns to store varying AI result structures without rigid schema migrations. *(When `DATABASE_URL` is unset, `index.js` falls back to in-memory arrays and `backend/src/data.js`.)*

```mermaid
erDiagram
    USERS {
        BIGSERIAL id PK
        TEXT name
        TEXT email UK
        TEXT mobile
        TEXT country
        TEXT password_hash
        TEXT state
        TEXT district
        DATE dob
        TEXT gender
        TEXT blood_group
        TIMESTAMPTZ created_at
    }

    ANALYSES {
        TEXT id PK
        BIGINT user_id FK
        TEXT type
        TEXT file_name
        TEXT status
        TIMESTAMPTZ analyzed_at
        JSONB result
    }

    PASSWORD_RESET_TOKENS {
        BIGSERIAL id PK
        BIGINT user_id FK
        TEXT token_hash UK
        TIMESTAMPTZ expires_at
        TIMESTAMPTZ used_at
    }

    SCHEMES {
        TEXT id PK
        TEXT name
        TEXT department
        TEXT states
        TEXT category
        JSONB details
    }

    USERS ||--o{ ANALYSES : "owns (ON DELETE CASCADE)"
    USERS ||--o{ PASSWORD_RESET_TOKENS : "requests (ON DELETE CASCADE)"
```

- **Performance Index:** `analyses_user_id_analyzed_at_idx` on `(user_id, analyzed_at DESC)` speeds up `/api/history`.

---

## 7. ML Architecture (`ml/` & `backend/src/ml/analyzer.js`)

### Distinguishing Model Types in SwasthaSetu
1. **Pretrained Backbones (Reused from `torchvision`):** ImageNet-trained `EfficientNet-B0` and `ResNet-50` feature extractors (frozen weights).
2. **Custom-Trained Models (`ml/saved_models/`):** Custom classification heads/ensembles trained via scripts in `ml/training/`.
3. **External AI APIs (Groq Cloud Fallback):** Hosted LLMs/VLMs called by Node.js when local ML is unavailable or cannot parse an input.

### Custom-Trained Models Summary

| Model | Weight File | Algorithm / Architecture | Dataset & Split | Preprocessing | Verified Metrics |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Medical Report Classifier** | `ml/saved_models/report_classifier.pkl` | `StandardScaler` + `VotingClassifier(RandomForest(200) + GradientBoosting(150), soft)` + `CalibratedClassifierCV(isotonic, cv=3)` | **Synthetic** (`train_report.py`): 8,000 samples (60% normal, 40% abnormal) across 25 lab features; 80/20 split (6,400 train / 1,600 test) | PDF text via `PyMuPDF` (`fitz`); image OCR via `pytesseract`; regex parameter parser; `StandardScaler` | **Test Accuracy:** `98.13%` (`0.98125`), **Test ROC-AUC:** `0.9984`, **5-Fold CV ROC-AUC:** `0.9978` |
| **X-Ray Classifier** | `ml/saved_models/xray_efficientnet.pth` | Frozen `EfficientNet-B0` (ImageNet) + `Dropout(0.3)` + `Linear(1280 → 2)` | **Kaggle Chest X-Ray** (`--mode kaggle`, `train_imaging.py`): 2 classes (`Normal`, `Pneumonia`), class-weighted `CrossEntropyLoss` | `Resize(224×224)` → `ToTensor()` → `Normalize(ImageNet mean/std)` | **30 epochs**, **Best Val Acc:** `1.0` (small Kaggle `val/`), **Test Accuracy:** `85.42%` (`0.8542`) |
| **Dermatology Classifier** | `ml/saved_models/derm_resnet.pth` | Frozen `ResNet-50` (ImageNet) + `Dropout(0.4)` + `Linear(2048 → 7)` | **ISIC 2018 / HAM10000** (`--mode isic`, `train_dermatology.py`): 7 classes, 70/15/15 split, inverse-frequency class weights | `Resize(224×224)` → `ToTensor()` → `Normalize(ImageNet mean/std)` | **30 epochs**, **Best Val Acc:** `74.1%` (`0.741`), **Test Accuracy:** `69.51%` (`0.6951`) |

*(Note: For text-only dermatology `method='symptoms'`, `ml/routes/dermatology.py` uses a keyword heuristic rather than a trained neural network.)*

### 3-Tier Execution & Groq Fallback Mechanism (`backend/src/ml/analyzer.js`)
1. **Tier 1 — Local Flask ML (`ML_API_URL`):** Node.js sends base64 file + task type to `POST /analyze` (`ml/app.py`).
2. **Tier 2 — Groq Cloud API (`GROQ_API_KEY`):** Triggered if `ML_API_URL` is unset, unreachable, or returns `HTTP 503 (model_not_ready)`:
   - **Text (`openai/gpt-oss-120b`):** PDF report text (via `pdf-parse`) and symptom descriptions.
   - **Vision (`qwen/qwen3.8-27b`):** Scanned report images, X-ray/MRI images, and skin photos.
3. **Tier 3 — Development Baseline:** Returns safe structured placeholder JSON (`provider: "development-baseline"`) if `GROQ_API_KEY` is also unset.

---

## 8. End-to-End Data Flow (Upload → Result)

```mermaid
sequenceDiagram
    actor User
    participant React as React Frontend (api.js)
    participant Express as Express Backend (index.js + analyzer.js)
    participant Flask as Flask ML Service (ml/app.py)
    participant Groq as Groq Cloud API
    participant PG as PostgreSQL (analyses)

    User->>React: Selects report / X-ray / skin image & clicks Analyze
    React->>Express: POST /api/analysis/{type} (FormData + Bearer JWT)
    Express->>Express: requireAuth verifies JWT; multer saves to uploads/

    alt ML_API_URL configured
        Express->>Flask: POST /analyze (task + base64 file)
        alt Model ready & input valid
            Flask-->>Express: 200 OK (Structured ML JSON)
        else Model missing or 0 params parsed
            Flask-->>Express: 503 model_not_ready
            Express->>Groq: Fallback request (GPT-OSS-120B or Qwen3.8-27B)
            Groq-->>Express: Structured JSON response
        end
    else ML_API_URL not set
        Express->>Groq: Direct request (if GROQ_API_KEY set)
        Groq-->>Express: Structured JSON response
    end

    Express->>PG: INSERT INTO analyses (id, user_id, result JSONB)
    Express-->>React: 201 Created (Analysis JSON)
    React-->>User: Renders urgency badge, findings & disclaimer
```

---

## 9. API Architecture (Inter-Service Communication)

- **Frontend ↔ Backend:** HTTP/JSON and `multipart/form-data` over Vite dev proxy (`/api` → `localhost:4000`).
- **Backend ↔ PostgreSQL:** Connection pool (`pg.Pool`) executing parameterized SQL queries (`$1, $2...`) to prevent SQL injection.
- **Backend ↔ Flask ML:** Synchronous HTTP `POST` (`ML_API_URL`) sending `{ task, file: { name, mimeType, contentBase64 }, modality, method, symptoms }`. Flask exposes `GET /health` (`ml/routes/health.py`) to report loaded model status.

---

## 10. Security Architecture

- **Password Storage:** `bcryptjs` with salt rounds `12` (`password_hash` only; plaintext is never persisted).
- **Session Tokens:** Signed 7-day JWTs (`jsonwebtoken`); verified by `requireAuth` on `/api/profile`, `/api/history`, and `/api/analysis/*`.
- **Password Reset Security:** 32-byte cryptographic random token (`crypto.randomBytes`), stored as a **SHA-256 hash** with a **1-hour expiration** and single-use `used_at` timestamp.
- **Upload Guardrails:** Frontend and `multer` enforce a **10 MB** size cap and MIME-type whitelist (PDF, JPEG, PNG, WebP).
- **SQL Injection Prevention:** All PostgreSQL queries use parameterized placeholders (`$1`, `$2`).
- **Graceful Error Handling:** Missing DB or AI keys degrade gracefully to in-memory/baseline modes rather than crashing the server.

---

## 11. Project Folder Structure

```text
SwasthaSetu/
├── frontend/                  # React 18 + Vite + Tailwind CSS client (:3000)
│   └── src/
│       ├── pages/             # Landing, Auth, Dashboard, MedicalReports, Imaging, Dermatology, Schemes, History, Profile, Settings
│       ├── components/common/ # Reusable Card, Button, Badge, Modal, Toast, Loading
│       ├── context/           # AuthContext (localStorage session persistence)
│       ├── layouts/           # AppShell, Sidebar, TopNav
│       └── services/api.js    # Centralized API client
├── backend/                   # Node.js + Express REST API (:4000)
│   ├── schema.sql             # PostgreSQL schema (users, analyses, schemes, password_reset_tokens)
│   └── src/
│       ├── index.js           # Express routes, multer uploads, JWT auth
│       ├── db.js              # pg Pool connection
│       ├── groq.js            # Groq SDK client
│       ├── email.js           # Brevo password-reset email sender
│       ├── data.js            # In-memory fallback data
│       └── ml/analyzer.js     # 3-tier AI/ML orchestration + Groq fallback
└── ml/                        # Python Flask ML Microservice (:5001)
    ├── app.py                 # Flask app & /analyze dispatcher
    ├── config.py              # Model paths, labels, thresholds
    ├── models/                # architectures.py (EfficientNet-B0, ResNet-50) & registry.py
    ├── routes/                # health.py, report.py, imaging.py, dermatology.py
    ├── saved_models/          # report_classifier.pkl, xray_efficientnet.pth, derm_resnet.pth + *_meta.json
    └── training/              # train_report.py, train_imaging.py, train_dermatology.py
```

---

## 12. Limitations & Future Scope

### Current Limitations
1. **Not a Medical Device:** Outputs are preliminary AI-assisted guidance only, not clinical diagnoses.
2. **Synthetic Report Training:** `report_classifier.pkl` was trained on synthetic reference-range data rather than real hospital EHRs; regex/OCR can struggle on complex multi-column PDFs.
3. **Scoped Imaging Model:** `xray_efficientnet.pth` only classifies `Normal` vs. `Pneumonia` on chest X-rays—MRI uploads routed to local ML hit the same binary model unless handled by Groq Vision.
4. **Dermatology Domain Shift & Imbalance:** Trained on clinical dermoscopy images (HAM10000, 58× class imbalance, `69.51%` accuracy) with a frozen backbone, whereas real users upload smartphone photos.
5. **No Out-of-Distribution Filter:** Local CNNs do not reject non-medical images before running `softmax`.

### Future Scope
- Fine-tune upper CNN layers with data augmentation and smartphone skin datasets (e.g., Fitzpatrick17k / PAD-UFES-20).
- Separate X-ray and MRI models, expand to multi-disease chest datasets (CheXpert / NIH ChestX-ray14), and add Grad-CAM visual heatmaps.
- Add an image-validity gate to reject non-medical uploads and replace the symptom text heuristic with a biomedical NLP model.
- Integrate regional Indian language translations and ABDM (Ayushman Bharat Digital Mission) health-record standards.
