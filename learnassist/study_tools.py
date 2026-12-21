"""Summaries, flashcards, practice quizzes and concept explanations.

Each tool asks the model for a Pydantic-typed result built from retrieved course
chunks. The schema catches malformed output (a quiz question with three options,
an answer index out of range); the source check afterwards drops any item that
names a source the model was not given.
"""

import time
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from learnassist.library import CourseLibrary, RetrievedChunk
from learnassist.llm import Provider, ProviderOutputError
from learnassist.rag import build_prompt, source_ids
from learnassist.safety import UNTRUSTED_SOURCES_RULE

Difficulty = Literal["easy", "medium", "hard"]

DIFFICULTY_GUIDE = {
    "easy": "recall of definitions and facts stated directly in the sources",
    "medium": "applying a concept to a short new example or comparing two concepts",
    "hard": "multi-step reasoning, edge cases, or choosing between approaches with trade-offs",
}


class KeyPoint(BaseModel):
    point: str
    source_id: str


class Term(BaseModel):
    term: str
    definition: str


class Summary(BaseModel):
    title: str
    overview: str = Field(description="Three to five sentences.")
    key_points: list[KeyPoint]
    key_terms: list[Term]


class Flashcard(BaseModel):
    front: str = Field(description="A question or prompt.")
    back: str = Field(description="The answer, one or two sentences.")
    source_id: str


class FlashcardSet(BaseModel):
    cards: list[Flashcard]


class QuizQuestion(BaseModel):
    question: str
    options: list[str] = Field(description="Exactly four answer options.")
    correct_index: int = Field(description="0-based index of the correct option.")
    explanation: str = Field(description="Why the correct option is right, based on the source.")
    source_id: str

    @field_validator("options")
    @classmethod
    def four_distinct_options(cls, options: list[str]) -> list[str]:
        if len(options) != 4:
            raise ValueError("a question needs exactly four options")
        if len({o.strip().lower() for o in options}) != 4:
            raise ValueError("options must be distinct")
        return options

    @model_validator(mode="after")
    def index_in_range(self):
        if not 0 <= self.correct_index < len(self.options):
            raise ValueError("correct_index must point at one of the options")
        return self


class Quiz(BaseModel):
    questions: list[QuizQuestion]


class Explanation(BaseModel):
    concept: str
    explanation: str = Field(description="A clear explanation for a student, 3 to 6 sentences.")
    example: str = Field(description="A short concrete example taken from or consistent with the sources.")
    common_misconception: str
    source_ids: list[str]
    insufficient_evidence: bool = Field(description="True if the sources do not cover this concept.")


TOOL_SYSTEM = f"""You are LearnAssist, a study assistant that creates study material from course sources.
Use only facts found in the sources. Every item you produce must name the source id it is based on.
If the sources do not cover the request, produce fewer items rather than inventing content.

{UNTRUSTED_SOURCES_RULE}"""


GENERAL_TOOL_SYSTEM = """You are LearnAssist, a study assistant. Create study material on the topic the student names,
from your general knowledge. Keep every fact accurate and standard; if you are unsure of a fact, leave it out.
Do not invent citations, page numbers, URLs or statistics. Set every source_id to "general" and leave source_ids empty."""


class StudyTools:
    """Each tool works in two modes: grounded in a course's readings (course_id given),
    or from the model's general knowledge on any topic (course_id None), which is labelled as such."""

    def __init__(self, library: CourseLibrary):
        self.library = library

    def _context(self, course_id: int | None, topic: str | None, k: int = 6, document_id: int | None = None) -> dict[str, RetrievedChunk]:
        if course_id is None:
            if not topic:
                raise ProviderOutputError("Name a topic to study.")
            return {}
        if topic:
            chunks = self.library.search(topic, course_id, k)
        else:
            chunks = self.library.course_text(course_id, document_id, max_chars=24_000)
        if not chunks:
            raise ProviderOutputError("There is no course material to work from yet. Upload documents first.")
        return source_ids(chunks)

    def summarize(self, provider: Provider, course_id: int | None, document_id: int | None = None, topic: str | None = None) -> dict:
        sources = self._context(course_id, topic, k=8, document_id=document_id)
        subject = f"the material about: {topic}" if course_id is not None and topic else (topic or "the material")
        request = f"Summarize {subject}. Give 4 to 8 key points and up to 8 key terms."
        return self._run(provider, sources, request, Summary, lambda s: _keep_known(s, "key_points", sources))

    def flashcards(self, provider: Provider, course_id: int | None, topic: str | None, count: int = 8) -> dict:
        sources = self._context(course_id, topic)
        request = f"Write {count} flashcards{' about: ' + topic if topic else ''}. Each card tests one idea."
        return self._run(provider, sources, request, FlashcardSet, lambda s: _keep_known(s, "cards", sources))

    def quiz(self, provider: Provider, course_id: int | None, topic: str | None, difficulty: Difficulty = "medium", count: int = 5) -> dict:
        sources = self._context(course_id, topic)
        request = (
            f"Write {count} multiple-choice questions{' about: ' + topic if topic else ''}. "
            f"Difficulty: {difficulty}, meaning {DIFFICULTY_GUIDE[difficulty]}. "
            "Each question has exactly four options, one correct, with plausible distractors. "
            "Vary the position of the correct option."
        )
        result = self._run(provider, sources, request, Quiz, lambda s: _keep_known(s, "questions", sources))
        result["difficulty"] = difficulty
        return result

    def explain(self, provider: Provider, course_id: int | None, concept: str) -> dict:
        sources = self._context(course_id, concept)
        request = f"Explain this concept to a student: {concept}"

        def check(result: Explanation) -> list[str]:
            unknown = [sid for sid in result.source_ids if sid not in sources]
            result.source_ids = [sid for sid in result.source_ids if sid in sources]
            return [f"Removed unknown source {sid}." for sid in unknown]

        return self._run(provider, sources, request, Explanation, check)

    def _run(self, provider: Provider, sources: dict[str, RetrievedChunk], request: str, schema, check) -> dict:
        started = time.perf_counter()
        if sources:
            result = provider.generate(TOOL_SYSTEM, build_prompt(request, sources), schema)
            issues = check(result)
        else:
            # General knowledge: there is nothing to check items against, so the output is marked ungrounded.
            result = provider.generate(GENERAL_TOOL_SYSTEM, f"<request>\n{request}\n</request>", schema)
            issues = []
        return {
            "result": result.model_dump(),
            "sources": {sid: chunk.to_dict() for sid, chunk in sources.items()},
            "grounded": bool(sources),
            "issues": issues,
            "provider": provider.name,
            "model": provider.model,
            "latency_ms": round((time.perf_counter() - started) * 1000, 1),
        }


def _keep_known(result: BaseModel, field_name: str, sources: dict) -> list[str]:
    items = getattr(result, field_name)
    kept = [item for item in items if item.source_id in sources]
    setattr(result, field_name, kept)
    issues = [f"Removed {len(items) - len(kept)} item(s) that cited a source the model was not given."] if len(kept) < len(items) else []
    if not kept:
        raise ProviderOutputError("The model's output could not be tied to the course sources, so it was not shown.")
    return issues
