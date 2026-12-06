# SwasthaSetu Project Explanation

A presentation and viva guide for explaining the architecture, technology choices, workflow, algorithms, limitations, and future improvements of SwasthaSetu.

## 1. One-Minute Introduction

SwasthaSetu is a healthcare companion platform that allows a user to register, upload medical reports or medical images, receive AI-assisted analysis, view the result in a patient-friendly format, and access relevant government health schemes. It also stores the user's profile and analysis history.

The system is divided into three main services:

1. A React frontend for the user interface.
2. A Node.js and Express backend for authentication, uploads, API orchestration, and persistence.
3. A Python and Flask ML microservice for document processing and model inference.

PostgreSQL is used for durable storage. When a model is not available, the backend can use Groq as an external AI provider. The application always presents the output as assistance, not as a medical diagnosis.

## Actual Technology Stack

This is the technology stack implemented in the current project, rather than the list of possible alternatives:

- **Frontend:** React 18 with JSX, React Router 6, Vite 5, Tailwind CSS, custom CSS, Recharts, Framer Motion, and Lucide React icons.
- **Backend:** Node.js with Express 4, REST APIs, Multer for multipart file uploads, `pg` for PostgreSQL access, `bcryptjs` for password hashing, and `jsonwebtoken` for JWT authentication.
- **Database:** PostgreSQL 15. The schema uses relational tables for users, analyses, health schemes, and password reset tokens. Analysis results are stored as PostgreSQL `JSONB`. The backend also has an in-memory fallback for development when `DATABASE_URL` is not configured.
- **Document processing and OCR:** PyMuPDF for selectable PDF text, Tesseract through `pytesseract` for scanned documents and image reports, regular expressions for lab-value extraction, and Pillow for image decoding.
- **Machine learning:** Python 3 with Flask 3, PyTorch 2.3, TorchVision 0.18, scikit-learn 1.4, NumPy, and Joblib.
- **ML models:** A Random Forest and Gradient Boosting soft-voting ensemble for structured lab data, EfficientNet-B0 for two-class chest X-ray classification, ResNet-50 for seven-class dermatology image classification, and a keyword-based symptom matcher for text-only dermatology input.
- **External services:** Groq is an optional fallback for AI-assisted analysis, and Brevo is an optional provider for password-reset emails.
- **Deployment and orchestration:** Dockerfiles for the backend and ML service, Docker Compose for PostgreSQL, the Flask ML service, and the Express backend, with the Vite frontend run separately during development.
- **Security currently implemented:** JWT authentication, bcrypt password hashing, expiring hashed password-reset tokens, CORS, environment-based secrets, upload MIME-type filtering, and a 10 MB upload limit.
- **Security still recommended for production:** HTTPS/TLS, encrypted object storage, malware scanning, rate limiting, audit logs, and role-based access control. The current project does not implement a full RBAC system.

## 2. High-Level Architecture

```text
+---------------------------+
| Browser                   |
| React + React Router      |
| Vite on port 3000         |
+-------------+-------------+
              |
              | REST / JSON and multipart file upload
              | /api is proxied by Vite
              v
+-------------+-------------+
| Node.js + Express        |
| port 4000                |
| - Authentication         |
| - JWT validation         |
| - Upload validation      |
| - Analysis orchestration |
| - History and schemes    |
+------+-------------------+
       |                         
       | SQL                     | HTTP POST /analyze
       v                         v
+------+---------+       +-------+----------------+
| PostgreSQL     |       | Python + Flask ML     |
| users          |       | port 5001            |
| analyses       |       | - PDF/OCR parsing    |
| schemes        |       | - Report classifier  |
| reset tokens   |       | - EfficientNet       |
+----------------+       | - ResNet-50          |
                         +-------+----------------+
                                 |
                                 | fallback when local model
                                 | is unavailable or not ready
                                 v
                         +-------+----------------+
                         | Groq API (optional)  |
                         +----------------------+
```

### Why a microservice architecture?

The frontend, API, and ML workloads have different responsibilities and dependencies. Node.js is convenient for web APIs and file uploads, while Python has the strongest ecosystem for machine learning and medical image processing. Keeping ML in a separate Flask service avoids installing PyTorch and scientific Python packages inside the Node.js backend. Each part can also be scaled or replaced independently.

## 3. End-to-End Request Flow

### Example: medical report upload

1. The user opens the React medical reports page and selects a PDF or image.
2. React sends a `multipart/form-data` request to `POST /api/analysis/report`.
3. Express and Multer validate the file type and enforce the 10 MB size limit.
4. The backend stores the temporary upload and converts the file to a base64 payload for the analysis provider.
5. The backend first tries the configured ML service at `ML_API_URL`.
6. The Flask service determines the task from the `task` field.
7. For a PDF, PyMuPDF extracts text. If the PDF is scanned or contains very little text, Tesseract OCR is used.
8. The parser identifies test names, numerical values, units, and reference ranges.
9. Known aliases are converted to canonical names such as `hgb` to `hemoglobin`.
10. Reference-range logic classifies each value as normal, attention, or high.
11. If the trained report model exists, it can add a model-based abnormality signal.
12. If the ML service returns `503 model_not_ready`, the backend falls back to Groq when `GROQ_API_KEY` is configured.
13. The backend adds an ID, file metadata, and timestamp.
14. With PostgreSQL enabled, the result is saved in the `analyses` table.
15. The structured JSON response is returned to React, which renders the summary, urgency, explanation, and next step.

### Example: image analysis

1. React sends an X-ray, MRI, or skin image to the relevant backend endpoint.
2. The backend validates the MIME type and forwards the file to the ML service.
3. The ML service decodes the base64 image with Pillow.
4. The image is resized to 224 by 224 pixels and normalized using ImageNet mean and standard deviation.
5. The selected neural network produces logits.
6. Softmax converts logits into class probabilities.
7. The highest-probability class becomes the primary finding.
8. Confidence thresholds map the result to a low, moderate, or high urgency level.
9. The backend stores and returns the result.

## 4. Frontend Technologies

### React

React is used to build the interface from reusable components. It is a good fit because the application has many pages with shared behavior: authentication, dashboard, profile, history, analysis details, and settings.

### React Router

React Router provides client-side navigation without reloading the whole page. Protected application pages are placed inside the shared `AppShell` layout.

### Vite

Vite provides a fast development server and production build system. It also proxies `/api` calls from port 3000 to the Express server on port 4000, avoiding hard-coded cross-origin URLs during development.

### Tailwind CSS and CSS

Tailwind provides utility classes for consistent spacing, color, responsive layouts, and states. The project also has custom CSS for the visual identity and application-wide styles.

### Recharts

Recharts is used for health-related visualizations and dashboard charts. It is preferable to drawing charts manually because it provides reusable axes, tooltips, and responsive chart primitives.

### Framer Motion

Framer Motion provides controlled page and component transitions. It improves feedback without moving business logic into animation code.

### Better alternatives and tradeoffs

- **Next.js** could provide server-side rendering, routing, and a more integrated full-stack setup. Vite was simpler for this client-heavy application and keeps the API independently deployable.
- **Angular** would provide stronger built-in structure and dependency injection, but React is lighter and has a larger component ecosystem for this project.
- **TanStack Query** could improve server-state caching, retries, and invalidation as the application grows. The current application uses direct API/service calls, which is sufficient for the current scope.
- **TypeScript** would improve type safety across API payloads and frontend state. The current codebase uses JavaScript and JSX for faster iteration, but TypeScript is a strong future improvement.

## 5. Backend Technologies

### Node.js and Express

Node.js handles I/O-heavy work well: HTTP requests, file uploads, database calls, and calls to external AI services. Express is intentionally small and makes route ownership clear.

### REST API

The frontend and backend communicate through resource-oriented endpoints such as:

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/analysis/report`
- `POST /api/analysis/imaging`
- `POST /api/analysis/dermatology`
- `GET /api/history`
- `GET /api/schemes`

REST is appropriate here because the frontend performs standard create, read, and update operations and the payloads are naturally represented as JSON or multipart form data.

### JWT authentication

After registration or login, the backend creates a signed JSON Web Token with a seven-day expiry. The frontend sends it as `Authorization: Bearer <token>`. The backend verifies the signature before allowing access to profile, history, and analysis details.

JWT was selected because it is stateless and works well for a separate frontend and backend. A production system should consider short-lived access tokens with refresh-token rotation and secure HTTP-only cookies to reduce token exposure in browser storage.

### bcryptjs

Passwords are hashed with bcrypt before being stored in PostgreSQL. The backend never needs to store or compare plain-text passwords in the database. Bcrypt is intentionally slow and salted, which makes brute-force attacks more expensive.

### Multer

Multer parses `multipart/form-data` uploads and writes files to the upload directory. The backend restricts uploads to PDF, JPEG, PNG, and WebP and caps each file at 10 MB.

A production deployment should add malware scanning, content-signature validation, object storage, retention policies, and stricter per-user quotas.

### PostgreSQL

PostgreSQL stores relational and structured data:

- `users`: account and profile data
- `analyses`: analysis metadata and JSONB results
- `schemes`: government scheme data
- `password_reset_tokens`: hashed, expiring reset tokens

PostgreSQL was chosen because users, ownership, timestamps, and history have relational relationships, while JSONB allows analysis results to vary by modality.

MongoDB could also store flexible analysis results, but PostgreSQL gives stronger relational constraints and is a natural fit for user ownership and indexed history queries.

### Database fallback

If `DATABASE_URL` is absent, the backend uses in-memory sample data. This makes UI development easier, but it is not durable, not suitable for multiple processes, and should not be used in production.

## 6. ML Service Technologies

### Flask

Flask exposes a small HTTP service with `/health` and `/analyze`. It is appropriate because the service needs a few focused endpoints and does not require a large web framework.

FastAPI would be a strong alternative because it provides automatic OpenAPI documentation, request validation, and asynchronous support. Flask remains adequate for the current compact service.

### Pillow and PyTorch preprocessing

Pillow decodes uploaded images. Images are converted to RGB, resized to 224 by 224, converted to tensors, and normalized with ImageNet statistics before entering the vision models.

### PyMuPDF and Tesseract

PyMuPDF extracts selectable text from digital PDFs. Tesseract OCR handles scanned PDFs and image-based reports where no text layer exists. This two-stage approach is faster and usually cleaner than applying OCR to every PDF page unnecessarily.

## 7. Algorithms Used

### 7.1 Medical report parsing and classification

The report pipeline is hybrid rather than purely neural:

1. **Text extraction:** PyMuPDF for digital PDFs; Tesseract for scans and images.
2. **Pattern matching:** regular expressions find test names, numeric values, units, and ranges.
3. **Name normalization:** aliases are mapped to canonical names, for example `Hb`, `Hgb`, and `Haemoglobin` become `hemoglobin`.
4. **Reference-range classification:** values are compared with known normal ranges.
5. **Optional statistical model:** the trained scikit-learn pipeline can classify a complete feature vector as normal or abnormal and provide calibrated probabilities.

The training script uses:

- Random Forest: an ensemble of decision trees using bootstrapped samples and random feature subsets.
- Gradient Boosting: sequential trees that focus on errors made by earlier trees.
- Soft voting: combines the RF and Gradient Boosting probability outputs.
- StandardScaler: standardizes the feature vector inside the pipeline.
- CalibratedClassifierCV with isotonic calibration: improves how model probabilities correspond to observed confidence.
- Stratified train/test split and five-fold cross-validation: keeps class proportions stable while evaluating generalization.

Important limitation: the included report training script generates synthetic lab data from reference ranges. This is useful for demonstrating the pipeline, but real clinical use requires a clinically curated, representative, de-identified dataset and medical validation.

### 7.2 X-ray imaging: EfficientNet-B0

The imaging model uses an ImageNet-pretrained EfficientNet-B0 backbone with a custom two-class head:

```text
EfficientNet-B0 features -> Dropout(0.3) -> Linear(1280, 2)
```

The classes are `Normal` and `Pneumonia`. During training, the backbone is used as a frozen feature extractor and a small classifier head is trained. This is transfer learning: knowledge learned from a large general image dataset is reused for a smaller medical dataset.

At inference time:

- The network returns two logits.
- Softmax turns them into probabilities.
- The largest probability selects the predicted class.
- Confidence is used with the label to assign urgency.

The training script supports a demo dataset and a Kaggle chest X-ray dataset. Synthetic demo images are useful for testing the workflow but cannot establish medical performance.

### 7.3 Dermatology: ResNet-50

The image-based dermatology model uses an ImageNet-pretrained ResNet-50 backbone with a seven-class output head:

```text
ResNet-50 features -> Dropout(0.4) -> Linear(2048, 7)
```

The seven target classes are Melanoma, Melanocytic Nevus, Basal Cell Carcinoma, Actinic Keratosis, Benign Keratosis, Dermatofibroma, and Vascular Lesion.

The training script can load HAM10000/ISIC-style metadata and also supports a synthetic demo mode. The inference route returns the top three classes and their probabilities.

### 7.4 Dermatology symptom text: keyword scoring

The symptom-only path is a deterministic heuristic, not a trained neural model. It checks symptom text against condition-specific keyword lists. Each matched keyword contributes to a simple confidence score:

```text
confidence = min(0.30 + 0.12 * number_of_matches, 0.88)
```

The results are sorted by score and the top three are returned. This is fast and works without model weights, but it is not a substitute for clinical NLP or medical assessment.

### 7.5 Fallback strategy

The backend uses a provider chain:

```text
Local ML service -> Groq API -> development baseline response
```

This improves availability during development. A `503 model_not_ready` or network failure from the ML service causes the backend to try Groq. If no Groq key exists, a clearly labelled baseline response is returned instead of pretending that an analysis was completed.

## 8. Why These Algorithms?

| Problem | Current approach | Reason |
| --- | --- | --- |
| Digital/scanned reports | PDF extraction plus OCR fallback | Combines speed for digital documents with support for scans |
| Lab value interpretation | Reference ranges plus classifier | Rules are explainable; ML can capture combinations of abnormalities |
| Chest X-ray classification | EfficientNet-B0 transfer learning | Good accuracy-to-compute balance for image classification |
| Skin image classification | ResNet-50 transfer learning | Mature architecture with strong visual feature extraction |
| Symptom text | Keyword scoring | Very fast, deterministic, and works without model weights |
| Provider failure | ML to Groq fallback | Keeps the user flow available while exposing provider status |

## 9. Better Options and Future Improvements

These alternatives may be better depending on the final product requirements:

### For medical reports

- Replace synthetic training data with a de-identified clinical dataset.
- Use a medical NER model or LayoutLM-style document model to preserve table layout and context.
- Use unit conversion and patient-specific ranges for age, sex, pregnancy status, and laboratory reference ranges.
- Add clinician review and confidence thresholds before displaying high-risk guidance.

### For medical images

- Fine-tune the backbone on a large, representative, clinically labelled dataset instead of relying on a frozen backbone only.
- Use data augmentation, class-balanced sampling, and calibration for class imbalance.
- Report sensitivity, specificity, ROC-AUC, PR-AUC, and calibration, not accuracy alone.
- Add explainability such as Grad-CAM, with careful clinical review of whether highlighted regions are meaningful.
- Consider DICOM support for real radiology workflows; the current service handles ordinary image uploads.

### For symptom analysis

- Replace keyword matching with a validated clinical NLP classifier or retrieval-assisted medical model.
- Handle negation, severity, duration, body location, and patient context.
- Keep a conservative triage policy because keyword matches can be ambiguous.

### For deployment and security

- Use HTTPS and secure HTTP-only cookies or a carefully designed access/refresh token system.
- Store uploads in encrypted object storage rather than the local filesystem.
- Add antivirus scanning, rate limiting, audit logs, role-based access, and deletion controls.
- Use a production WSGI server such as Gunicorn for Flask and a reverse proxy such as Nginx.
- Add observability for latency, model version, provider used, and error rate.
- Use versioned model artifacts and reproducible training metadata.

## 10. Strengths and Limitations

### Strengths

- Clear separation between UI, API, persistence, and ML inference.
- Multiple analysis modalities in one workflow.
- Explainable report parsing through aliases and reference ranges.
- Graceful fallback when local model weights are unavailable.
- PostgreSQL persistence with structured JSONB result storage.
- Health endpoints and tests for important backend flows.

### Limitations to state honestly

- The project is an assistive prototype, not a certified diagnostic system.
- Model weights may be absent from `ml/saved_models/`, so the application can fall back to Groq or a development baseline.
- Demo training modes use synthetic data and are not evidence of clinical accuracy.
- The local development authentication fallback stores users in memory.
- Keyword symptom matching can produce false positives and false negatives.
- File storage and default Compose secrets need production hardening.

## 11. Typical Viva Questions and Answers

### Q1. What problem does SwasthaSetu solve?

It provides one place for users to upload health reports or images, receive understandable AI-assisted summaries, maintain analysis history, and discover government health schemes. It improves access to preliminary information while clearly directing users to qualified professionals for diagnosis.

### Q2. Why did you divide the system into frontend, backend, and ML services?

They have different responsibilities and technology needs. React is suited to the interface, Node.js handles APIs and I/O, and Python provides the ML ecosystem. Separation improves maintainability, independent deployment, and future scaling.

### Q3. Why did you choose React?

The application has multiple interactive pages and repeated UI elements. React supports reusable components, state management, and client-side routing, making it suitable for a dashboard-style application.

### Q4. Why Node.js for the backend?

The backend is I/O-heavy: it receives uploads, calls PostgreSQL, communicates with the ML service, and optionally calls Groq. Node.js handles these asynchronous operations efficiently and allows the web API to remain lightweight.

### Q5. Why Python for ML instead of JavaScript?

Python has mature libraries for PyTorch, scikit-learn, Pillow, OCR, and medical data processing. Keeping these dependencies in a Flask service avoids coupling the Node.js API to the Python ML runtime.

### Q6. Why PostgreSQL?

Users, analyses, ownership, schemes, and reset tokens have relational relationships and require constraints and indexes. PostgreSQL also supports JSONB, so each analysis type can store a different structured result without creating a separate table for every response shape.

### Q7. What happens if PostgreSQL is unavailable?

If `DATABASE_URL` is absent, the backend uses in-memory development data. This allows a UI demo, but data is lost on restart and it is not suitable for production.

### Q8. How is authentication implemented?

Registration hashes the password with bcrypt. Login verifies the hash and returns a signed JWT. Protected requests send the token in the Authorization header, and middleware verifies it before allowing access to user-specific resources.

### Q9. Why use JWT?

JWT allows the API to validate a signed user identity without storing a session for every request. It works well when the frontend and backend are separate. For a production security review, short-lived tokens, refresh rotation, secure cookies, and revocation would be considered.

### Q10. How are uploaded files protected?

The backend limits file size to 10 MB, accepts only PDF and common image MIME types, stores files in an upload directory, and passes only expected payloads to analysis providers. More production controls are still needed, including content inspection, malware scanning, object-storage permissions, and retention policies.

### Q11. What is OCR and why is it needed?

OCR means Optical Character Recognition. It converts text visible in an image into machine-readable text. It is needed for scanned reports and image-only PDFs because those files do not contain a selectable text layer.

### Q12. How does report analysis classify a lab value?

The system extracts the test name and numeric value, normalizes aliases, obtains a reference range from the report or internal reference table, and classifies the value as normal, attention, or high. A trained classifier can additionally use the complete feature vector to estimate whether the overall report is abnormal.

### Q13. What model is used for the report classifier?

The training pipeline combines Random Forest and Gradient Boosting with soft voting, then calibrates probabilities using isotonic calibration. It also includes scaling, stratified splitting, and cross-validation.

### Q14. Why combine Random Forest and Gradient Boosting?

They make errors differently. Random Forest reduces variance through many randomized trees, while Gradient Boosting builds trees sequentially to correct earlier errors. Soft voting can combine their probability estimates for a more stable prediction.

### Q15. What is transfer learning?

Transfer learning starts with a model trained on a large dataset such as ImageNet and reuses its learned visual features. A smaller task-specific classifier head is then trained for X-ray or skin classes. This reduces training time and data requirements compared with training from random initialization.

### Q16. Why EfficientNet-B0 for X-rays?

EfficientNet-B0 gives a useful balance between accuracy, parameter count, and CPU inference cost. It is smaller and faster than many larger CNNs, which is valuable for a demonstration or resource-limited deployment.

### Q17. Why ResNet-50 for dermatology?

ResNet-50 is a well-tested convolutional architecture with residual connections. Residual connections help deeper networks learn by allowing information and gradients to pass through shortcut paths. It is a reasonable baseline for multi-class skin-image classification.

### Q18. What is softmax?

Softmax converts a vector of model logits into probabilities that sum to one. For a class logit $z_i$, the probability is:

$$
P(y=i) = \frac{e^{z_i}}{\sum_j e^{z_j}}
$$

The class with the largest probability is selected as the primary prediction.

### Q19. What is the dermatology symptom algorithm?

It is a deterministic keyword matcher. It checks the lowercased symptom description against condition-specific terms, assigns a bounded score based on the number of matches, sorts conditions by score, and returns up to three possibilities. It is fast but less reliable than a validated clinical NLP model.

### Q20. What happens when the ML model is not trained?

The Flask service returns `503 model_not_ready`. The Node.js backend then attempts Groq if configured. Without Groq, it returns a development baseline that says the file was received but not clinically interpreted.

### Q21. How do you evaluate a medical classifier?

Accuracy alone is insufficient. I would report sensitivity/recall, specificity, precision, F1-score, ROC-AUC, PR-AUC, confusion matrix, calibration, and subgroup performance. For healthcare, false negatives can be especially important, so the evaluation must reflect the risk of missing a condition.

### Q22. What is the biggest limitation of the current ML setup?

The demo training paths can use synthetic data, and model weights may not be present. Synthetic data can validate code flow but does not represent the complexity of real patients or clinical imaging. A real deployment requires representative labelled data, external validation, clinician oversight, and regulatory review.

### Q23. How would you improve the project next?

I would prioritize real de-identified datasets, model calibration and external validation, secure object storage, stronger upload security, TypeScript API contracts, rate limiting, audit logs, model versioning, and clinician review workflows.

### Q24. Is this system a medical diagnosis tool?

No. It is an AI-assisted information and triage prototype. Its output can help organize information and suggest a next step, but it cannot replace a doctor, diagnostic testing, or emergency care.

### Q25. How would you scale the system?

I would containerize each service, place the frontend behind a CDN, run multiple backend instances behind a load balancer, use managed PostgreSQL, store uploads in object storage, queue long-running ML jobs, and scale ML workers independently. Caching and observability would be added based on measured bottlenecks.

## 12. Suggested Closing Statement

SwasthaSetu demonstrates how a modern healthcare application can combine a responsive web interface, secure API orchestration, relational persistence, document processing, computer vision, and external AI fallback. The most important engineering principle is that the system communicates uncertainty and keeps a medical professional in the decision loop rather than presenting model output as a diagnosis.
