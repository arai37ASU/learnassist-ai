import json

import pytest
from fastapi.testclient import TestClient

from learnassist.api import create_app
from learnassist.llm import ProviderRegistry
from learnassist.study_tools import QuizQuestion
from tests.conftest import FakeProvider


@pytest.fixture
def registry(library, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    registry = ProviderRegistry(library.settings)
    registry._ollama_checked_at = float("inf")  # never probe a real Ollama server in tests
    return registry


@pytest.fixture
def client(library, registry, tmp_path):
    eval_dir = tmp_path / "evals"
    eval_dir.mkdir()
    (eval_dir / "20260101-000000_extractive_test.json").write_text(json.dumps(
        {"started_at": "2026-01-01T00:00:00+00:00", "provider": "extractive", "model": None, "split": "test",
         "summary": {"cases": 1}, "cases": []}))
    app = create_app(library.settings, library, registry, seed_samples=True, eval_dir=eval_dir)
    return TestClient(app)


def course_id(client, code="DSA101"):
    return next(c["id"] for c in client.get("/api/courses").json() if c["code"] == code)


def test_health_and_seeded_courses(client):
    assert client.get("/api/health").json()["chunks_indexed"] > 0
    assert [c["code"] for c in client.get("/api/courses").json()] == ["DSA101", "ML201"]


def test_providers_lists_what_is_available(client):
    data = client.get("/api/providers").json()
    assert data["default"] == "extractive"
    assert {p["name"]: p["available"] for p in data["providers"]} == {"extractive": True, "anthropic": False, "ollama": False}


def test_course_validation(client):
    assert client.post("/api/courses", json={"code": "bad code!", "title": "x"}).status_code == 422
    assert client.post("/api/courses", json={"code": "NEW1", "title": "New"}).status_code == 201
    assert client.post("/api/courses", json={"code": "NEW1", "title": "Again"}).status_code == 409
    assert client.get("/api/courses/999/documents").status_code == 404


def test_upload_validation(client):
    cid = course_id(client)
    ok = client.post(f"/api/courses/{cid}/documents",
                     files={"file": ("notes.md", b"# Tries\n\nA trie stores strings by their prefixes, one level per character.")})
    assert ok.status_code == 201 and ok.json()["chunk_count"] == 1
    dup = client.post(f"/api/courses/{cid}/documents",
                      files={"file": ("again.md", b"# Tries\n\nA trie stores strings by their prefixes, one level per character.")})
    assert dup.status_code == 409
    bad_type = client.post(f"/api/courses/{cid}/documents", files={"file": ("virus.exe", b"MZ....")})
    assert bad_type.status_code == 400 and "Unsupported file type" in bad_type.json()["detail"]
    fake_pdf = client.post(f"/api/courses/{cid}/documents", files={"file": ("x.pdf", b"not really a pdf")})
    assert fake_pdf.status_code == 400


def test_upload_size_limit(client, library):
    cid = course_id(client)
    too_big = b"a" * (library.settings.max_upload_bytes + 10)
    response = client.post(f"/api/courses/{cid}/documents", files={"file": ("big.txt", too_big)})
    assert response.status_code == 400 and "limit" in response.json()["detail"]


def test_document_detail_and_delete(client):
    cid = course_id(client)
    doc = next(d for d in client.get(f"/api/courses/{cid}/documents").json() if d["filename"] == "graph_algorithms.pdf")
    detail = client.get(f"/api/documents/{doc['id']}?page=3").json()
    assert detail["page_count"] == 3 and {c["page"] for c in detail["chunks"]} == {3}
    assert client.delete(f"/api/documents/{doc['id']}").status_code == 204
    assert client.get(f"/api/documents/{doc['id']}").status_code == 404


def test_ask_with_the_extractive_baseline(client):
    response = client.post("/api/ask", json={"question": "What is the late penalty for assignments?",
                                             "course_id": course_id(client)})
    body = response.json()
    assert response.status_code == 200 and body["provider"] == "extractive"
    assert body["status"] in {"answered", "insufficient_evidence"}
    assert set(body["latency_ms"]) == {"retrieval", "generation", "total"}


def test_ask_input_validation_and_unconfigured_provider(client):
    assert client.post("/api/ask", json={"question": ""}).status_code == 422
    assert client.post("/api/ask", json={"question": "x" * 2001}).status_code == 422
    response = client.post("/api/ask", json={"question": "late penalty for assignments", "provider": "anthropic"})
    assert response.status_code == 503 and "ANTHROPIC_API_KEY" in response.json()["detail"]


def test_study_tool_with_a_mocked_model(client, registry):
    quiz = {"questions": [{"question": "Q?", "options": ["a", "b", "c", "d"], "correct_index": 2,
                           "explanation": "because", "source_id": "S1"}]}
    registry.register(FakeProvider(lambda *_: quiz))
    response = client.post("/api/tools/quiz", json={"course_id": course_id(client), "provider": "anthropic",
                                                    "topic": "heaps", "difficulty": "easy", "count": 1})
    assert response.status_code == 200
    QuizQuestion.model_validate(response.json()["result"]["questions"][0])


def test_study_tool_errors(client, registry):
    cid = course_id(client)
    assert client.post("/api/tools/quiz", json={"course_id": cid}).status_code == 503  # extractive cannot
    assert client.post("/api/tools/quiz", json={"course_id": cid, "difficulty": "impossible"}).status_code == 422
    assert client.post("/api/tools/explain", json={"course_id": cid, "provider": "anthropic"}).status_code == 422
    from learnassist.llm import ProviderOutputError
    registry.register(FakeProvider(lambda *_: ProviderOutputError("The model's response was incomplete.")))
    failed = client.post("/api/tools/flashcards", json={"course_id": cid, "provider": "anthropic", "topic": "heaps"})
    assert failed.status_code == 502 and "incomplete" in failed.json()["detail"]


def test_agent_endpoint(client):
    body = client.post("/api/agent", json={"message": "Summarize hash tables", "course_id": course_id(client)}).json()
    assert body["decision"]["tool"] == "summarize_material" and body["error"]
    assert client.post("/api/agent", json={"message": "hi there", "course_id": 999}).status_code == 404


def test_eval_results_are_served_read_only(client):
    runs = client.get("/api/evals").json()
    assert runs[0]["run_id"] == "20260101-000000_extractive_test"
    assert client.get("/api/evals/20260101-000000_extractive_test").json()["provider"] == "extractive"
    assert client.get("/api/evals/..%2F..%2Fpyproject").status_code == 404
    assert client.get("/api/evals/missing").status_code == 404


def test_built_files_are_served_but_nothing_outside_the_build(library, registry, tmp_path, monkeypatch):
    from learnassist import api as api_module

    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>app</html>")
    (dist / "favicon.svg").write_text("<svg/>")
    (tmp_path / "secret.txt").write_text("do not serve")
    monkeypatch.setattr(api_module, "FRONTEND_DIST", dist)
    client = TestClient(create_app(library.settings, library, registry, seed_samples=False))

    assert client.get("/favicon.svg").text == "<svg/>"
    assert client.get("/library").text == "<html>app</html>"
    assert client.get("/..%2fsecret.txt").text == "<html>app</html>"
    assert client.get("/api/unknown").status_code == 404


def test_only_local_requests_are_accepted(client):
    """DNS rebinding sends a foreign Host header; a malicious page sends its own Origin."""
    assert client.get("/api/health", headers={"host": "evil.example.com"}).status_code == 400
    assert client.get("/api/health", headers={"host": "localhost:8000"}).status_code == 200

    body = {"code": "EVIL1", "title": "Created by another site"}
    blocked = client.post("/api/courses", json=body, headers={"origin": "https://evil.example.com"})
    assert blocked.status_code == 403
    assert client.post("/api/courses", json=body, headers={"origin": "http://localhost:5173"}).status_code == 201
    assert client.delete("/api/courses/1", headers={"origin": "https://evil.example.com"}).status_code == 403
