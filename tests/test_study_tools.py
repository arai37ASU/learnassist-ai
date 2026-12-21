import re

import pytest
from pydantic import ValidationError

from learnassist.llm import ProviderOutputError
from learnassist.study_tools import QuizQuestion, StudyTools
from tests.conftest import FakeProvider


def question(**overrides) -> dict:
    data = {"question": "Where is the minimum in a min-heap?", "options": ["Root", "Leaf", "Middle", "Anywhere"],
            "correct_index": 0, "explanation": "The heap property puts it at the root.", "source_id": "S1"}
    return data | overrides


def test_valid_quiz_question():
    assert QuizQuestion.model_validate(question()).options[0] == "Root"


@pytest.mark.parametrize("overrides, message", [
    ({"options": ["Root", "Leaf", "Middle"]}, "exactly four"),
    ({"options": ["Root", "root", "Leaf", "Middle"]}, "distinct"),
    ({"correct_index": 4}, "correct_index"),
    ({"correct_index": -1}, "correct_index"),
])
def test_malformed_quiz_questions_are_rejected(overrides, message):
    with pytest.raises(ValidationError, match=message):
        QuizQuestion.model_validate(question(**overrides))


def source_ids_in(prompt: str) -> list[str]:
    return re.findall(r'<source id="(S\d+)"', prompt)


def test_quiz_uses_difficulty_and_keeps_only_grounded_questions(seeded):
    library, ids = seeded

    def respond(system, prompt, schema):
        assert "Difficulty: hard" in prompt and "multi-step reasoning" in prompt
        first = source_ids_in(prompt)[0]
        return {"questions": [question(source_id=first), question(question="Invented?", source_id="S42")]}

    provider = FakeProvider(respond)
    output = StudyTools(library).quiz(provider, ids["DSA101"], "heaps", "hard", 2)
    assert output["difficulty"] == "hard"
    assert len(output["result"]["questions"]) == 1
    assert output["issues"] == ["Removed 1 item(s) that cited a source the model was not given."]
    assert output["provider"] == "anthropic" and output["model"] == "fake-model"


def test_output_with_no_grounded_items_is_refused(seeded):
    library, ids = seeded
    provider = FakeProvider(lambda *_: {"cards": [{"front": "Q", "back": "A", "source_id": "S99"}]})
    with pytest.raises(ProviderOutputError, match="could not be tied"):
        StudyTools(library).flashcards(provider, ids["ML201"], "dropout")


def test_summary_of_one_document_reads_it_in_order(seeded):
    library, ids = seeded
    doc = next(d for d in library.list_documents(ids["ML201"]) if d["filename"] == "regularization.md")

    def respond(system, prompt, schema):
        assert "regularization.md" in prompt and "model_evaluation.md" not in prompt
        return {"title": "Regularization", "overview": "About regularization.",
                "key_points": [{"point": "L1 gives sparse weights.", "source_id": "S1"}],
                "key_terms": [{"term": "Dropout", "definition": "Randomly zeroing activations."}]}

    output = StudyTools(library).summarize(FakeProvider(respond), ids["ML201"], document_id=doc["id"])
    assert output["result"]["title"] == "Regularization"


def test_explanation_drops_unknown_source_ids(seeded):
    library, ids = seeded
    provider = FakeProvider(lambda *_: {"concept": "Dropout", "explanation": "x", "example": "y",
                                        "common_misconception": "z", "source_ids": ["S1", "S77"],
                                        "insufficient_evidence": False})
    output = StudyTools(library).explain(provider, ids["ML201"], "dropout")
    assert output["result"]["source_ids"] == ["S1"]
    assert output["issues"] == ["Removed unknown source S77."]


def test_course_without_documents_has_nothing_to_work_from(library):
    course = library.create_course("EMPTY", "Empty course")
    with pytest.raises(ProviderOutputError, match="Upload documents first"):
        StudyTools(library).quiz(FakeProvider(lambda *_: None), course["id"], None)
