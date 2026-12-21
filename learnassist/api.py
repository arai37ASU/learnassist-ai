"""REST API for the web app. Run with: uvicorn learnassist.api:app --reload"""

import json
import logging
import os
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, HTTPException, Request, UploadFile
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
FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"


class CourseIn(BaseModel):
    code: str = Field(min_length=2, max_length=20, pattern=r"^[A-Za-z0-9_-]+$")
    title: str = Field(min_length=2, max_length=120)
    description: str = Field(default="", max_length=500)


class SearchIn(BaseModel):
    query: str = Field(min_length=2, max_length=1000)
    course_id: int | None = None
    k: int = Field(default=5, ge=1, le=20)


class AskIn(BaseModel):
    question: str = Field(min_length=2, max_length=2000)
    course_id: int | None = None
    provider: str | None = None


class AgentIn(BaseModel):
    message: str = Field(min_length=2, max_length=2000)
    course_id: int
    provider: str | None = None


class ToolIn(BaseModel):
    course_id: int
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

    @app.post("/api/ask")
    def ask(body: AskIn):
        return assistant.answer(body.question, body.course_id, body.provider).to_dict()

    @app.post("/api/agent")
    def run_agent(body: AgentIn):
        library.get_course(body.course_id)
        return agent.run(body.message, body.course_id, body.provider)

    def provider_for(body: ToolIn):
        library.get_course(body.course_id)
        return providers.get(body.provider or providers.default_name())

    @app.post("/api/tools/summary")
    def summary(body: ToolIn):
        return tools.summarize(provider_for(body), body.course_id, body.document_id, body.topic)

    @app.post("/api/tools/flashcards")
    def flashcards(body: ToolIn):
        return tools.flashcards(provider_for(body), body.course_id, body.topic, body.count)

    @app.post("/api/tools/quiz")
    def quiz(body: ToolIn):
        return tools.quiz(provider_for(body), body.course_id, body.topic, body.difficulty, body.count)

    @app.post("/api/tools/explain")
    def explain(body: ToolIn):
        if not body.topic or not body.topic.strip():
            raise HTTPException(422, "Name the concept to explain.")
        return tools.explain(provider_for(body), body.course_id, body.topic)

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
            return FileResponse(FRONTEND_DIST / "index.html")

    return app


def __getattr__(name: str):
    # `uvicorn learnassist.api:app` builds the app on first access, not at import time,
    # so tests can import create_app without touching the real data directory.
    if name == "app":
        logging.basicConfig(level=logging.INFO)
        globals()["app"] = create_app()
        return globals()["app"]
    raise AttributeError(name)
