import pytest

from learnassist.agent import StudyAgent, route
from learnassist.llm import ProviderRegistry
from learnassist.rag import Assistant
from learnassist.study_tools import StudyTools
from tests.conftest import FakeProvider


@pytest.mark.parametrize("message, tool, topic, difficulty", [
    ("Quiz me on hash tables", "generate_practice_quiz", "hash tables", "medium"),
    ("Help me prepare for the final exam", "generate_practice_quiz", None, "medium"),
    ("Give me hard practice questions about Dijkstra", "generate_practice_quiz", "Dijkstra", "hard"),
    ("Make flashcards for regularization", "make_flashcards", "regularization", "medium"),
    ("Summarize the reading on model evaluation", "summarize_material", "model evaluation", "medium"),
    ("Explain dropout", "explain_concept", "dropout", "medium"),
    ("I don't understand the load factor", "explain_concept", "load factor", "medium"),
    ("What is the late work policy?", "answer_question", "What is the late work policy?", "medium"),
])
def test_routing(message, tool, topic, difficulty):
    decision = route(message)
    assert (decision.tool, decision.topic, decision.difficulty) == (tool, topic, difficulty)


def test_every_decision_explains_itself():
    assert route("Quiz me on heaps").reason.startswith('Matched "Quiz"')
    assert "question about the course materials" in route("When are office hours?").reason


def make_agent(library, provider=None):
    registry = ProviderRegistry(library.settings)
    if provider:
        registry.register(provider)
    return StudyAgent(Assistant(library, registry), StudyTools(library), registry)


def test_agent_runs_the_quiz_tool(seeded):
    library, ids = seeded
    provider = FakeProvider(lambda s, p, schema: {"questions": [{
        "question": "Q?", "options": ["a", "b", "c", "d"], "correct_index": 1, "explanation": "e", "source_id": "S1"}]})
    response = make_agent(library, provider).run("Quiz me on heaps, make it easy", ids["DSA101"], "anthropic")
    assert response["decision"]["tool"] == "generate_practice_quiz"
    assert response["decision"]["difficulty"] == "easy"
    assert response["output"]["result"]["questions"][0]["correct_index"] == 1
    assert response["error"] is None


def test_agent_answers_questions_without_a_model(seeded):
    library, ids = seeded
    response = make_agent(library).run("What is the late work policy?", ids["DSA101"], "extractive")
    assert response["decision"]["tool"] == "answer_question"
    assert response["output"]["provider"] == "extractive"


def test_agent_reports_missing_model_but_keeps_its_decision(seeded):
    library, ids = seeded
    response = make_agent(library).run("Make flashcards about heaps", ids["DSA101"], "extractive")
    assert response["decision"]["tool"] == "make_flashcards"
    assert response["output"] is None
    assert "cannot generate study tools" in response["error"]
