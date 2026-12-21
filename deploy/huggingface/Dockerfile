# Hugging Face Space for the read-only LearnAssist demo.
# The Space holds only this file and README.md; the code comes from the public GitHub repo.
# Set GITHUB_REPO below, then upload both files to a Docker Space.
ARG GITHUB_REPO=arai37ASU/learnassist-ai

# Stage 1: fetch the code. Kept as its own stage so a local test can swap in a folder.
FROM alpine/git AS clone
ARG GITHUB_REPO
RUN git clone --depth 1 "https://github.com/${GITHUB_REPO}.git" /src

FROM scratch AS source
COPY --from=clone /src /

# Stage 2: build the React frontend.
FROM node:22-slim AS frontend
WORKDIR /app/frontend
COPY --from=source /frontend/package.json /frontend/package-lock.json ./
RUN npm ci
COPY --from=source /frontend/ ./
RUN npm run build

# Stage 3: the Python app in read-only demo mode.
FROM python:3.13-slim
ARG GITHUB_REPO
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    LEARNASSIST_DATA_DIR=/data FASTEMBED_CACHE_PATH=/models \
    DEMO_MODE=1 LEARNASSIST_ALLOWED_HOSTS=*.hf.space \
    LEARNASSIST_REPO_URL=https://github.com/${GITHUB_REPO}
COPY --from=source /pyproject.toml ./
COPY --from=source /learnassist/ learnassist/
RUN pip install --no-cache-dir -e .
RUN python -c "from learnassist.embeddings import embed_query; embed_query('warm up')"
COPY --from=source /data/sample_courses/ data/sample_courses/
COPY --from=source /evals/ evals/
COPY --from=frontend /app/frontend/dist frontend/dist
# Hugging Face runs Spaces as user 1000.
RUN useradd --create-home --uid 1000 app && mkdir -p /data && chown -R app /data /models
USER app
EXPOSE 8000
CMD ["uvicorn", "learnassist.api:app", "--host", "0.0.0.0", "--port", "8000"]
