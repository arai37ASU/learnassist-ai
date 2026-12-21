"""Settings read from environment variables. Nothing secret is ever written to disk."""

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent.parent


def _int(name: str, default: int) -> int:
    return int(os.environ.get(name, default))


def _float(name: str, default: float) -> float:
    return float(os.environ.get(name, default))


@dataclass(frozen=True)
class Settings:
    data_dir: Path = field(default_factory=lambda: Path(os.environ.get("LEARNASSIST_DATA_DIR", PROJECT_ROOT / "data" / "runtime")))
    default_provider: str = field(default_factory=lambda: os.environ.get("LLM_PROVIDER", "extractive"))
    anthropic_model: str = field(default_factory=lambda: os.environ.get("ANTHROPIC_MODEL", "claude-opus-5-5"))
    ollama_url: str = field(default_factory=lambda: os.environ.get("OLLAMA_URL", "http://localhost:11434"))
    ollama_model: str = field(default_factory=lambda: os.environ.get("OLLAMA_MODEL", "llama3.2"))
    max_upload_bytes: int = field(default_factory=lambda: _int("MAX_UPLOAD_MB", 10) * 1024 * 1024)
    max_pdf_pages: int = field(default_factory=lambda: _int("MAX_PDF_PAGES", 300))
    top_k: int = field(default_factory=lambda: _int("RETRIEVAL_TOP_K", 5))
    # Below this cosine similarity the best chunk is treated as "not about the question".
    # Chosen on the dev split of the golden set; see docs/evaluation.md.
    min_relevance: float = field(default_factory=lambda: _float("MIN_RELEVANCE", 0.64))
    llm_timeout_seconds: float = field(default_factory=lambda: _float("LLM_TIMEOUT_SECONDS", 60))
    # Public read-only demo: no uploads or deletes, no language models, rate-limited questions.
    demo_mode: bool = field(default_factory=lambda: os.environ.get("DEMO_MODE", "0") == "1")
    repo_url: str = field(default_factory=lambda: os.environ.get("LEARNASSIST_REPO_URL", ""))
    # Re-read for API keys while the app runs, so adding a key needs no restart. Tests set this to None.
    env_file: Path | None = PROJECT_ROOT / ".env"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "learnassist.db"

    @property
    def index_path(self) -> Path:
        return self.data_dir / "chunks.faiss"


def get_settings() -> Settings:
    """Settings for the running app. Values already in the environment win over .env."""
    load_dotenv(PROJECT_ROOT / ".env", override=False)
    return Settings()
