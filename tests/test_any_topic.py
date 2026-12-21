"""Any-topic mode: general-knowledge answers and study tools, pasted notes, and picking up a model without a restart."""

import os
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from learnassist.agent import StudyAgent
from learnassist.api import create_app
from learnassist.llm import ProviderRegistry, ProviderUnavailable
from learnassist.rag import GENERAL_SYSTEM, Assistant
from learnassist.study_tools import StudyTools
from tests.conftest import FakeProvider

GENERAL = {"answer": "Photosynthesis turns light, water and carbon dioxide into sugar and oxygen.",
           "confidence": "high", "double_check": "The light and dark reaction steps."}


@pytest.fixture
def registry(library, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    registry = ProviderRegistry(library.settings)
    registry._ollama_checked_at = float("inf")
    return registry


def test_general_answer_is_labelled_and_never_searches_the_library(library, registry):
    provider = FakeProvider(lambda system, prompt, schema: GENERAL)
    registry.register(provider)
    library.search = lambda *a, **k: pytest.fail("general answers must not search the course")
    result = Assistant(library, registry).answer_general("How does photosynthesis work?", "anthropic").to_dict()
    assert result["status"] == "general" and result["grounded"] is False
    assert result["citations"] == [] and result["confidence"] == "high"
    assert provider.calls[0]["system"] == GENERAL_SYSTEM and "Do not invent citations" in GENERAL_SYSTEM
    assert "photosynthesis" in provider.calls[0]["prompt"]


def test_general_answer_needs_a_model(library, registry):
    with pytest.raises(ProviderUnavailable, match="needs a language model"):
        Assistant(library, registry).answer_general("What is gravity?", "extractive")


def test_general_quiz_skips_the_source_check_and_says_so(library):
    quiz = {"questions": [{"question": "What year did the French Revolution begin?", "options": ["1789", "1776", "1815", "1848"],
                           "correct_index": 0, "explanation": "It began in 1789.", "source_id": "general"}]}
    provider = FakeProvider(lambda system, prompt, schema: quiz)
    output = StudyTools(library).quiz(provider, None, "the French Revolution", "easy", 1)
    assert output["grounded"] is False and output["sources"] == {}
    assert len(output["result"]["questions"]) == 1
    assert "general knowledge" in provider.calls[0]["system"]


def test_general_tools_need_a_topic(library):
    from learnassist.llm import ProviderOutputError

    with pytest.raises(ProviderOutputError, match="Name a topic"):
        StudyTools(library).flashcards(FakeProvider(lambda *_: None), None, None)


def test_agent_answers_any_topic(library, registry):
    registry.register(FakeProvider(lambda *_: GENERAL))
    agent = StudyAgent(Assistant(library, registry), StudyTools(library), registry)
    response = agent.run("How does photosynthesis work?", None, "anthropic", scope="general")
    assert response["scope"] == "general"
    assert response["output"]["status"] == "general"


def test_api_any_topic_and_pasted_notes(library, registry):
    registry.register(FakeProvider(lambda *_: GENERAL))
    client = TestClient(create_app(library.settings, library, registry, seed_samples=False))

    answer = client.post("/api/ask", json={"question": "How does photosynthesis work?", "scope": "general", "provider": "anthropic"})
    assert answer.status_code == 200 and answer.json()["status"] == "general"
    assert client.post("/api/ask", json={"question": "How does photosynthesis work?", "scope": "general"}).status_code == 503
    assert client.post("/api/tools/quiz", json={"scope": "general", "provider": "anthropic"}).status_code == 422

    course = client.post("/api/courses", json={"code": "BIO100", "title": "Biology"}).json()
    notes = "Photosynthesis happens in chloroplasts. Light reactions make ATP and NADPH for the Calvin cycle."
    created = client.post(f"/api/courses/{course['id']}/notes", json={"title": "Photosynthesis notes", "text": notes})
    assert created.status_code == 201 and created.json()["filename"] == "Photosynthesis notes.md"
    assert client.post(f"/api/courses/{course['id']}/notes", json={"title": "x", "text": "too short"}).status_code == 422


def test_an_api_key_added_to_env_is_picked_up_without_restart(settings, tmp_path, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    env_file = tmp_path / ".env"
    env_file.write_text("ANTHROPIC_API_KEY=\n")
    registry = ProviderRegistry(replace(settings, env_file=env_file))
    registry._ollama_checked_at = float("inf")
    assert not {p["name"]: p for p in registry.status()}["anthropic"]["available"]

    env_file.write_text("ANTHROPIC_API_KEY=test-key-not-real\n")
    assert {p["name"]: p for p in registry.status()}["anthropic"]["available"]
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    assert "ANTHROPIC_API_KEY" not in os.environ
