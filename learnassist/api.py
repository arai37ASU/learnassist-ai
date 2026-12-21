"""REST API for the web app. Run with: uvicorn learnassist.api:app --reload"""

import json
import logging
import os
import time
from pathlib import Path
from typing import Literal
from urllib.parse import urlparse

from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from learnassist.agent import StudyAgent
from learnassist.config import PROJECT_ROOT, Settings, get_settings
from learnassist.ingest import InvalidDocument
from learnassist.library import Conflict, CourseLibrary, NotFound
from learnassist.llm import ProviderOutputError, ProviderRegistry, ProviderUnavailable
from learnassist.rag import Assistant
from learnassist.seed import seed
from learnassist.study_tools import StudyTools

logger = logging.getLogger(__name__)
EVAL_RESULTS_DIR = PROJECT_ROOT / "evals" / "results"

# The app has no login, so it only answers requests addressed to this computer. Checking the Host
# header stops DNS-rebinding attacks; checking Origin on writes stops other websites you visit
# from sending requests to your local server. Add names with LEARNASSIST_ALLOWED_HOSTS if needed.
LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]", "::1", "testserver"]


def allowed_hosts() -> list[str]:
    extra = [h.strip() for h in os.environ.get("LEARNASSIST_ALLOWED_HOSTS", "").split(",") if h.strip()]
    return LOCAL_HOSTS + extra


def host_allowed(hostname: str, hosts: list[str]) -> bool:
    """Exact names, or "*.example.com" patterns (used for the Hugging Face Space domain)."""
    return any(hostname == h or (h.startswith("*.") and hostname.endswith(h[1:])) for h in hosts)


# In the public demo these are the only requests that may change state or do work.
DEMO_ALLOWED_POSTS = ("/api/ask", "/api/agent", "/api/search", "/api/tools/")
DEMO_READ_ONLY = "This is a read-only public demo. Run LearnAssist locally to upload notes or change courses."
DEMO_RATE_LIMIT = 20  # questions per client per minute
DEMO_GLOBAL_LIMIT = 120  # questions per minute across all clients, so faked addresses can't overload the server
DEMO_NO_MODEL = ("The public demo has no language model, so any-topic answers are off here. "
                 "Run LearnAssist locally with Ollama to use them.")


def client_key(request: Request) -> str:
    """Best guess at the real visitor address behind the host's proxy.

    The first X-Forwarded-For entry is written by the client and can be faked, so it is never used.
    Headers set by the edge network come first, then the entry the nearest proxy appended."""
    for header in ("cf-connecting-ip", "true-client-ip"):
        if request.headers.get(header):
            return request.headers[header].strip()
    forwarded = [part.strip() for part in request.headers.get("x-forwarded-for", "").split(",") if part.strip()]
    if forwarded:
        return forwarded[-1]
    return request.client.host if request.client else "?"


class RateLimiter:
    """A small in-memory sliding window, enough to stop one visitor from hogging a free CPU."""

    def __init__(self, limit: int, window_seconds: float = 60.0):
        self.limit = limit
        self.window = window_seconds
        self.hits: dict[str, list[float]] = {}

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        recent = [t for t in self.hits.get(key, []) if now - t < self.window]
        if len(recent) >= self.limit:
            self.hits[key] = recent
            return False
        recent.append(now)
        self.hits[key] = recent
        if len(self.hits) > 10_000:  # forget old visitors so memory stays bounded
            self.hits = {k: v for k, v in self.hits.items() if v and now - v[-1] < self.window}
        return True
FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"


class CourseIn(BaseModel):
    code: str = Field(min_length=2, max_length=20, pattern=r"^[A-Za-z0-9_-]+$")
    title: str = Field(min_length=2, max_length=120)
    description: str = Field(default="", max_length=500)


class SearchIn(BaseModel):
    query: str = Field(min_length=2, max_length=1000)
    course_id: int | None = None
    k: int = Field(default=5, ge=1, le=20)


Scope = Literal["course", "general"]


class AskIn(BaseModel):
    question: str = Field(min_length=2, max_length=2000)
    course_id: int | None = None
    provider: str | None = None
    scope: Scope = "course"


class AgentIn(BaseModel):
    message: str = Field(min_length=2, max_length=2000)
    course_id: int | None = None
    provider: str | None = None
    scope: Scope = "course"


class NotesIn(BaseModel):
    title: str = Field(min_length=2, max_length=80)
    text: str = Field(min_length=40, max_length=200_000)


class ToolIn(BaseModel):
    course_id: int | None = None
    scope: Scope = "course"
    provider: str | None = None
    topic: str | None = Field(default=None, max_length=300)
    document_id: int | None = None
    count: int = Field(default=5, ge=1, le=15)
    difficulty: Literal["easy", "medium", "hard"] = "medium"


def create_app(settings: Settings | None = None, library: CourseLibrary | None = None,
               providers: ProviderRegistry | None = None, seed_samples: bool | None = None,
               eval_dir: Path = EVAL_RESULTS_DIR) -> FastAPI:
    settings = settings or get_settings()
    library = library or CourseLibrary(settings)
    providers = providers or ProviderRegistry(settings)
    assistant = Assistant(library, providers)
    tools = StudyTools(library)
    agent = StudyAgent(assistant, tools, providers)

    if seed_samples is None:
        seed_samples = os.environ.get("SEED_SAMPLE_COURSES", "1") == "1"
    if seed_samples and not library.list_courses():
        seed(library)

    app = FastAPI(title="LearnAssist AI", version="1.0.0")
    hosts = allowed_hosts()
    limiter = RateLimiter(DEMO_RATE_LIMIT)
    global_limiter = RateLimiter(DEMO_GLOBAL_LIMIT)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=hosts)

    @app.middleware("http")
    async def reject_cross_site_writes(request: Request, call_next):
        origin = request.headers.get("origin")
        if request.method not in ("GET", "HEAD", "OPTIONS") and origin:
            if not host_allowed(urlparse(origin).hostname or "", hosts):
                return JSONResponse({"detail": "Requests from other websites are not allowed."}, status_code=403)
        if settings.demo_mode and request.method not in ("GET", "HEAD", "OPTIONS"):
            path = request.url.path
            if request.method != "POST" or not path.startswith(DEMO_ALLOWED_POSTS):
                return JSONResponse({"detail": DEMO_READ_ONLY}, status_code=403)
            if not limiter.allow(client_key(request)) or not global_limiter.allow("all"):
                return JSONResponse({"detail": "Too many questions at once. Try again in a minute."}, status_code=429)
        return await call_next(request)
    app.state.library = library
    app.state.providers = providers

    @app.exception_handler(NotFound)
    async def not_found(_: Request, error: NotFound):
        return JSONResponse({"detail": str(error)}, status_code=404)

    @app.exception_handler(Conflict)
    async def conflict(_: Request, error: Conflict):
        return JSONResponse({"detail": str(error)}, status_code=409)

    @app.exception_handler(InvalidDocument)
    async def invalid_document(_: Request, error: InvalidDocument):
        return JSONResponse({"detail": str(error)}, status_code=400)

    @app.exception_handler(ProviderUnavailable)
    async def unavailable(_: Request, error: ProviderUnavailable):
        return JSONResponse({"detail": str(error)}, status_code=503)

    @app.exception_handler(ProviderOutputError)
    async def bad_output(_: Request, error: ProviderOutputError):
        return JSONResponse({"detail": str(error)}, status_code=502)

    @app.get("/api/health")
    def health():
        return {"status": "ok", "chunks_indexed": library.vectors.size}

    @app.get("/api/config")
    def config():
        return {"demo": settings.demo_mode, "repo_url": settings.repo_url or None}

    @app.get("/api/providers")
    def list_providers():
        return {"default": providers.default_name(), "providers": providers.status()}

    @app.get("/api/courses")
    def list_courses():
        return library.list_courses()

    @app.post("/api/courses", status_code=201)
    def create_course(body: CourseIn):
        return library.create_course(body.code, body.title, body.description)

    @app.delete("/api/courses/{course_id}", status_code=204)
    def delete_course(course_id: int):
        library.delete_course(course_id)

    @app.get("/api/courses/{course_id}/documents")
    def list_documents(course_id: int):
        return library.list_documents(course_id)

    @app.post("/api/courses/{course_id}/documents", status_code=201)
    async def upload_document(course_id: int, file: UploadFile = File(...)):
        data = await file.read(settings.max_upload_bytes + 1)
        return library.add_document(course_id, file.filename or "document", data)

    @app.get("/api/documents/{document_id}")
    def get_document(document_id: int, page: int | None = None, section: str | None = None):
        return library.get_document(document_id) | {"chunks": library.document_chunks(document_id, page, section)}

    @app.delete("/api/documents/{document_id}", status_code=204)
    def delete_document(document_id: int):
        library.delete_document(document_id)

    @app.get("/api/chunks/{chunk_id}")
    def get_chunk(chunk_id: int):
        chunk = library.get_chunk(chunk_id)
        if chunk is None:
            raise HTTPException(404, f"Chunk {chunk_id} does not exist.")
        return chunk.to_dict()

    @app.post("/api/search")
    def search(body: SearchIn):
        return [c.to_dict() for c in library.search(body.query, body.course_id, body.k)]

    @app.post("/api/courses/{course_id}/notes", status_code=201)
    def add_notes(course_id: int, body: NotesIn):
        """Typed or pasted notes become a Markdown document, so any topic can become a course."""
        return library.add_document(course_id, f"{body.title.strip()}.md", body.text.encode("utf-8"))

    @app.post("/api/ask")
    def ask(body: AskIn):
        if body.scope == "general" and settings.demo_mode:
            raise ProviderUnavailable(DEMO_NO_MODEL)
        if body.scope == "general":
            return assistant.answer_general(body.question, body.provider).to_dict()
        return assistant.answer(body.question, body.course_id, body.provider).to_dict()

    @app.post("/api/agent")
    def run_agent(body: AgentIn):
        if body.scope == "general" and settings.demo_mode:
            raise ProviderUnavailable(DEMO_NO_MODEL)
        if body.scope == "course":
            if body.course_id is None:
                raise HTTPException(422, "Choose a course, or switch to any-topic mode.")
            library.get_course(body.course_id)
        return agent.run(body.message, body.course_id, body.provider, body.scope)

    def course_for(body: ToolIn) -> int | None:
        if body.scope == "general":
            if not body.topic or not body.topic.strip():
                raise HTTPException(422, "Name a topic to study.")
            return None
        if body.course_id is None:
            raise HTTPException(422, "Choose a course, or switch to any-topic mode.")
        library.get_course(body.course_id)
        return body.course_id

    def provider_for(body: ToolIn):
        return providers.get(body.provider or providers.default_name())

    @app.post("/api/tools/summary")
    def summary(body: ToolIn):
        course_id = course_for(body)
        return tools.summarize(provider_for(body), course_id, body.document_id if course_id else None, body.topic)

    @app.post("/api/tools/flashcards")
    def flashcards(body: ToolIn):
        course_id = course_for(body)
        return tools.flashcards(provider_for(body), course_id, body.topic, body.count)

    @app.post("/api/tools/quiz")
    def quiz(body: ToolIn):
        course_id = course_for(body)
        return tools.quiz(provider_for(body), course_id, body.topic, body.difficulty, body.count)

    @app.post("/api/tools/explain")
    def explain(body: ToolIn):
        if not body.topic or not body.topic.strip():
            raise HTTPException(422, "Name the concept to explain.")
        course_id = course_for(body)
        return tools.explain(provider_for(body), course_id, body.topic)

    @app.get("/api/evals")
    def list_eval_runs():
        runs = []
        for path in sorted(eval_dir.glob("*.json"), reverse=True):
            data = json.loads(path.read_text())
            runs.append({"run_id": path.stem, **{k: data[k] for k in ("started_at", "provider", "model", "split", "summary")}})
        return runs

    @app.get("/api/evals/{run_id}")
    def get_eval_run(run_id: str):
        path = eval_dir / f"{Path(run_id).name}.json"
        if not path.exists():
            raise HTTPException(404, f"Evaluation run '{run_id}' does not exist.")
        return json.loads(path.read_text())

    if FRONTEND_DIST.exists():
        app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        def spa(path: str):
            if path.startswith("api/"):
                raise HTTPException(404, "Not found.")
            # Real files from the build (favicon.svg) are served as themselves; everything else is the app.
            candidate = (FRONTEND_DIST / path).resolve()
            if path and candidate.is_file() and FRONTEND_DIST.resolve() in candidate.parents:
                return FileResponse(candidate)
            return FileResponse(FRONTEND_DIST / "index.html")

    return app


def __getattr__(name: str):
    # `uvicorn learnassist.api:app` builds the app on first access, not at import time,
    # so tests can import create_app without touching the real data directory.
    if name == "app":
        logging.basicConfig(level=logging.INFO)
        globals()["app"] = create_app()
        from learnassist import embeddings
        embeddings.embed_query("warm up")  # load the model now, not on the first visitor's question
        return globals()["app"]
    raise AttributeError(name)
