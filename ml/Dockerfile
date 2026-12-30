FROM python:3.11-slim

WORKDIR /app

# Install system dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libgomp1 \
    tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*

# Install python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy application files
COPY . .

ENV PYTHONUNBUFFERED=1
ENV ML_PORT=5001
ENV ML_HOST=0.0.0.0
ENV ML_ENVIRONMENT=production

EXPOSE 5001

CMD ["sh", "-c", "gunicorn --workers ${ML_GUNICORN_WORKERS:-1} --worker-class gthread --threads ${ML_GUNICORN_THREADS:-2} --bind ${ML_HOST:-0.0.0.0}:${ML_PORT:-5001} --timeout ${ML_GUNICORN_TIMEOUT_SECONDS:-65} app:app"]
