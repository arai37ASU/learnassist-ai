"""The public read-only demo: nothing can be changed, no model is ever called, and questions are rate-limited."""

from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from learnassist import api as api_module
from learnassist.api import RateLimiter, client_key, create_app, host_allowed
from learnassist.library import CourseLibrary
from learnassist.llm import ProviderRegistry
from tests.conftest import FakeEmbedder, FakeProvider


@pytest.fixture
def demo(settings, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key-not-real")  # even with a key, the demo must not use it
    demo_settings = replace(settings, demo_mode=True, repo_url="https://github.com/example/learnassist")
    library = CourseLibrary(demo_settings, embedder=FakeEmbedder())
    registry = ProviderRegistry(demo_settings)
    return TestClient(create_app(demo_settings, library, registry, seed_samples=True)), registry


def test_config_reports_demo(demo):
    client, _ = demo
    assert client.get("/api/config").json() == {"demo": True, "repo_url": "https://github.com/example/learnassist"}


def test_reading_and_asking_work(demo):
    client, _ = demo
    courses = client.get("/api/courses").json()
    assert {c["code"] for c in courses} == {"DSA101", "ML201"}
    answer = client.post("/api/ask", json={"question": "What is the late penalty?", "course_id": courses[0]["id"]})
    assert answer.status_code == 200 and answer.json()["provider"] == "extractive"


def test_nothing_can_be_changed(demo):
    client, _ = demo
    course_id = client.get("/api/courses").json()[0]["id"]
    attempts = [
        client.post("/api/courses", json={"code": "HACK1", "title": "Nope"}),
        client.post(f"/api/courses/{course_id}/documents", files={"file": ("x.md", b"# Notes\n\nSome text that is long enough to index.")}),
        client.post(f"/api/courses/{course_id}/notes", json={"title": "Notes", "text": "x" * 60}),
        client.delete(f"/api/courses/{course_id}"),
        client.delete("/api/documents/1"),
    ]
    assert [r.status_code for r in attempts] == [403] * 5
    assert "read-only public demo" in attempts[0].json()["detail"]
    assert len(client.get("/api/courses").json()) == 2


def test_no_model_is_ever_used(demo):
    client, registry = demo
    providers = {p["name"]: p["available"] for p in client.get("/api/providers").json()["providers"]}
    assert providers == {"extractive": True, "anthropic": False, "ollama": False}
    registry.register(FakeProvider(lambda *_: pytest.fail("the demo must never call a model")))
    general = client.post("/api/ask", json={"question": "How do volcanoes form?", "scope": "general", "provider": "anthropic"})
    assert general.status_code == 503 and "public demo" in general.json()["detail"]
    quiz = client.post("/api/tools/quiz", json={"course_id": 1, "provider": "anthropic", "topic": "heaps"})
    assert quiz.status_code == 503


def test_questions_are_rate_limited(demo, monkeypatch):
    client, _ = demo
    monkeypatch.setattr(api_module, "DEMO_RATE_LIMIT", 3)
    limited = TestClient(create_app(client.app.state.library.settings, client.app.state.library,
                                    client.app.state.providers, seed_samples=False))
    codes = [limited.post("/api/search", json={"query": "heaps"}).status_code for _ in range(5)]
    assert codes == [200, 200, 200, 429, 429]


def test_rate_limiter_window():
    limiter = RateLimiter(2, window_seconds=60)
    assert [limiter.allow("a"), limiter.allow("a"), limiter.allow("a"), limiter.allow("b")] == [True, True, False, True]


def test_wildcard_hosts_for_the_space_domain():
    hosts = ["localhost", "*.hf.space"]
    assert host_allowed("someone-learnassist.hf.space", hosts)
    assert host_allowed("localhost", hosts)
    assert not host_allowed("evil.example.com", hosts)
    assert not host_allowed("hf.space.evil.com", hosts)


def test_faked_forwarded_addresses_do_not_escape_the_limit(demo, monkeypatch):
    client, _ = demo
    monkeypatch.setattr(api_module, "DEMO_RATE_LIMIT", 3)
    limited = TestClient(create_app(client.app.state.library.settings, client.app.state.library,
                                    client.app.state.providers, seed_samples=False))
    # The client writes the first entry; the proxy appends the real address last.
    codes = [limited.post("/api/search", json={"query": "heaps"},
                          headers={"x-forwarded-for": f"10.0.0.{i}, 203.0.113.7"}).status_code for i in range(5)]
    assert codes == [200, 200, 200, 429, 429]


def test_the_whole_site_has_a_cap(demo, monkeypatch):
    client, _ = demo
    monkeypatch.setattr(api_module, "DEMO_GLOBAL_LIMIT", 4)
    limited = TestClient(create_app(client.app.state.library.settings, client.app.state.library,
                                    client.app.state.providers, seed_samples=False))
    codes = [limited.post("/api/search", json={"query": "heaps"},
                          headers={"cf-connecting-ip": f"198.51.100.{i}"}).status_code for i in range(6)]
    assert codes == [200, 200, 200, 200, 429, 429]


def test_client_key_prefers_edge_headers():
    from starlette.requests import Request

    def request(headers):
        return Request({"type": "http", "headers": [(k.encode(), v.encode()) for k, v in headers.items()], "client": ("10.1.1.1", 1)})

    assert client_key(request({"cf-connecting-ip": "198.51.100.9", "x-forwarded-for": "1.2.3.4"})) == "198.51.100.9"
    assert client_key(request({"x-forwarded-for": "1.2.3.4, 203.0.113.7"})) == "203.0.113.7"
    assert client_key(request({})) == "10.1.1.1"
