# Stage 1: build the React frontend.
FROM node:22-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: the Python API, which also serves the built frontend.
FROM python:3.13-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    LEARNASSIST_DATA_DIR=/data FASTEMBED_CACHE_PATH=/models
COPY pyproject.toml ./
COPY learnassist/ learnassist/
RUN pip install --no-cache-dir -e .
# Download the embedding model at build time so the container starts offline.
RUN python -c "from learnassist.embeddings import embed_query; embed_query('warm up')"
COPY data/sample_courses/ data/sample_courses/
# Seed the sample courses and embed every quotable sentence now, so small servers start fast.
RUN python -m learnassist.warm
COPY evals/ evals/
COPY --from=frontend /app/frontend/dist frontend/dist
RUN useradd --create-home app && mkdir -p /data && chown -R app /data /models
USER app
EXPOSE 8000
# Hosts such as Render pass the port in $PORT; locally it defaults to 8000.
CMD ["sh", "-c", "exec uvicorn learnassist.api:app --host 0.0.0.0 --port ${PORT:-8000}"]
