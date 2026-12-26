"""Retrieval-augmented answers with citations that are checked, not trusted.

Pipeline for one question:
1. Retrieve the top-k chunks for the question (optionally within one course).
2. Relevance gate: if even the best chunk is below MIN_RELEVANCE, answer
   "insufficient evidence" without calling a model at all.
3. Generate: an LLM gets the chunks as numbered, escaped <source> elements and must
   return an answer, inline [S#] markers and a verbatim quote for each citation.
   The extractive baseline instead picks the retrieved sentences closest to the question.
4. Validate: every citation must name a source that was actually retrieved, and its
   quote must appear in that source's text. Failing citations are removed and reported.
"""

import html
import re
import time
from dataclasses import dataclass, field
from typing import Literal

import numpy as np
from pydantic import BaseModel, Field

from learnassist.ingest import split_sentences
from learnassist.library import CourseLibrary, RetrievedChunk
from learnassist.llm import Provider, ProviderRegistry, ProviderUnavailable
from learnassist.safety import UNTRUSTED_SOURCES_RULE, looks_like_injection, source_block


class ModelCitation(BaseModel):
    source_id: str = Field(description="The id of the cited source, for example S2.")
    quote: str = Field(description="One or two sentences copied word for word from that source.")


class ModelAnswer(BaseModel):
    answer: str = Field(description="The answer for the student, with [S#] markers after supported sentences.")
    citations: list[ModelCitation]
    insufficient_evidence: bool = Field(description="True when the sources do not contain the answer.")


ANSWER_SYSTEM = f"""You are LearnAssist, a course assistant. You answer a student's question using only the course sources you are given.

Rules:
1. Use only the sources. If they do not contain what is needed to answer, set insufficient_evidence to true
   and say in one or two sentences what the materials do not cover. Do not fill gaps from general knowledge.
2. After each sentence that states a fact, add a marker naming its source, such as [S2].
3. For every source you cite, add a citation whose quote is copied word for word from that source. Do not paraphrase quotes.
4. Write 2 to 6 clear sentences for a student.

{UNTRUSTED_SOURCES_RULE}"""

class GeneralAnswer(BaseModel):
    answer: str = Field(description="A clear answer for a student, 2 to 6 sentences.")
    confidence: Literal["low", "medium", "high"] = Field(description="How sure you are that the answer is correct.")
    double_check: str = Field(description="One sentence on what the student should verify in a textbook or with an instructor.")


GENERAL_SYSTEM = """You are LearnAssist, a friendly tutor. Answer the student's question from your general knowledge.

Rules:
1. Explain in plain words, 2 to 6 sentences, with a short example when it helps.
2. If you are not sure, say so and set confidence to low. Never guess at specific facts.
3. Do not invent citations, page numbers, URLs, quotes or statistics.
4. In double_check, name the one thing most worth verifying in a textbook or with an instructor."""

INSUFFICIENT_MESSAGE = (
    "I couldn't find this in the course materials, so I won't guess. "
    "Try rephrasing the question, choosing a different course, or asking your instructor."
)


@dataclass
class Citation:
    source_id: str
    quote: str
    chunk: RetrievedChunk

    def to_dict(self) -> dict:
        return {"source_id": self.source_id, "quote": self.quote, **self.chunk.to_dict()}


@dataclass
class AnswerResult:
    question: str
    answer: str
    status: str  # answered | insufficient_evidence | unverified | general
    provider: str
    model: str | None
    citations: list[Citation] = field(default_factory=list)
    retrieved: list[RetrievedChunk] = field(default_factory=list)
    citation_issues: list[str] = field(default_factory=list)
    retrieval_ms: float = 0.0
    generation_ms: float = 0.0
    confidence: str | None = None
    double_check: str | None = None

    def to_dict(self) -> dict:
        return {
            "question": self.question, "answer": self.answer, "status": self.status,
            "grounded": self.status != "general", "confidence": self.confidence, "double_check": self.double_check,
            "provider": self.provider, "model": self.model,
            "citations": [c.to_dict() for c in self.citations],
            "retrieved": [c.to_dict() for c in self.retrieved],
            "citation_issues": self.citation_issues,
            "flagged_sources": sum(c.flagged for c in self.retrieved),
            "latency_ms": {"retrieval": round(self.retrieval_ms, 1), "generation": round(self.generation_ms, 1),
                           "total": round(self.retrieval_ms + self.generation_ms, 1)},
        }


def source_ids(chunks: list[RetrievedChunk]) -> dict[str, RetrievedChunk]:
    return {f"S{i}": chunk for i, chunk in enumerate(chunks, start=1)}


def build_prompt(question: str, sources: dict[str, RetrievedChunk]) -> str:
    blocks = "\n\n".join(source_block(sid, c.label, c.text) for sid, c in sources.items())
    return f"<sources>\n{blocks}\n</sources>\n\n<question>\n{question.strip()}\n</question>"


def normalize_for_match(text: str) -> str:
    text = html.unescape(text).lower()
    text = text.replace("\u2019", "'").replace("\u2018", "'").replace("\u201c", '"').replace("\u201d", '"')
    text = re.sub(r"\s+", " ", text).strip()
    return text.strip(" .\"'\u2026")


def quote_in_source(quote: str, source_text: str) -> bool:
    normalized = normalize_for_match(quote)
    return len(normalized) >= 8 and normalized in normalize_for_match(source_text)


MARKER = re.compile(r"\[(S\d+)\]")


def validate_citations(answer: ModelAnswer, sources: dict[str, RetrievedChunk]) -> tuple[str, list[Citation], list[str]]:
    """Keep only citations that point at a retrieved source and quote it verbatim."""
    issues: list[str] = []
    valid: list[Citation] = []
    for citation in answer.citations:
        sid = citation.source_id.strip().strip("[]")
        chunk = sources.get(sid)
        if chunk is None:
            issues.append(f"Removed a citation to {sid}, which was not one of the retrieved sources.")
        elif not quote_in_source(citation.quote, chunk.text):
            issues.append(f"Removed a citation to {sid} because its quote does not appear in that source.")
        elif all(v.source_id != sid or v.quote != citation.quote for v in valid):
            valid.append(Citation(sid, citation.quote.strip(), chunk))

    cited = {c.source_id for c in valid}
    text = answer.answer
    for marker in sorted(set(MARKER.findall(text))):
        if marker not in sources:
            issues.append(f"Removed the marker [{marker}], which does not match a retrieved source.")
            text = text.replace(f"[{marker}]", "")
        elif marker not in cited:
            issues.append(f"The answer refers to [{marker}] but gave no verifiable quote from it.")
    return text.strip(), valid, issues


class Assistant:
    def __init__(self, library: CourseLibrary, providers: ProviderRegistry):
        self.library = library
        self.providers = providers

    def answer(self, question: str, course_id: int | None = None, provider_name: str | None = None) -> AnswerResult:
        provider_name = provider_name or self.providers.default_name()
        started = time.perf_counter()
        retrieved = self.library.search(question, course_id)
        retrieval_ms = (time.perf_counter() - started) * 1000

        threshold = self.library.settings.min_relevance
        if not retrieved or retrieved[0].score < threshold:
            model = None if provider_name == ProviderRegistry.EXTRACTIVE else getattr(self.providers.get(provider_name), "model", None)
            return AnswerResult(question, INSUFFICIENT_MESSAGE, "insufficient_evidence", provider_name, model,
                                retrieved=retrieved, retrieval_ms=retrieval_ms)

        started = time.perf_counter()
        if provider_name == ProviderRegistry.EXTRACTIVE:
            result = answer_extractive(question, retrieved, self.library, threshold)
        else:
            result = answer_with_model(question, retrieved, self.providers.get(provider_name))
        result.generation_ms = (time.perf_counter() - started) * 1000
        result.retrieval_ms = retrieval_ms
        return result


    def answer_general(self, question: str, provider_name: str | None = None) -> AnswerResult:
        """Answer from the model's general knowledge, for topics with no course readings.
        Clearly not grounded: no citations, a confidence level and a note on what to verify."""
        provider_name = provider_name or self.providers.default_name()
        if provider_name == ProviderRegistry.EXTRACTIVE:
            raise ProviderUnavailable(
                "Answering any topic needs a language model. Start Ollama or add an Anthropic API key (see Settings).")
        provider = self.providers.get(provider_name)
        started = time.perf_counter()
        draft = provider.generate(GENERAL_SYSTEM, f"<question>\n{question.strip()}\n</question>", GeneralAnswer)
        result = AnswerResult(question, draft.answer.strip(), "general", provider.name, provider.model,
                              confidence=draft.confidence, double_check=draft.double_check.strip())
        result.generation_ms = (time.perf_counter() - started) * 1000
        return result


def answer_with_model(question: str, retrieved: list[RetrievedChunk], provider: Provider) -> AnswerResult:
    sources = source_ids(retrieved)
    draft = provider.generate(ANSWER_SYSTEM, build_prompt(question, sources), ModelAnswer)
    if draft.insufficient_evidence:
        text = draft.answer.strip() or INSUFFICIENT_MESSAGE
        return AnswerResult(question, MARKER.sub("", text).strip(), "insufficient_evidence", provider.name,
                            provider.model, retrieved=retrieved)
    text, citations, issues = validate_citations(draft, sources)
    status = "answered" if citations else "unverified"
    return AnswerResult(question, text, status, provider.name, provider.model, citations, retrieved, issues)


def candidate_sentences(text: str) -> list[str]:
    """Sentences the extractive baseline may quote: never from a paragraph that looks like injected instructions."""
    return [sentence for paragraph in re.split(r"\n\s*\n", text) if not looks_like_injection(paragraph)
            for sentence in split_sentences(paragraph) if len(sentence) >= 30]


def answer_extractive(question: str, retrieved: list[RetrievedChunk], library: CourseLibrary,
                      threshold: float, max_sentences: int = 2) -> AnswerResult:
    """No-LLM baseline: quote the retrieved sentences most similar to the question.

    Its citations are valid by construction, so it is useful as a floor for retrieval
    quality and refusal behavior, not as a measure of answer writing. Paragraphs that
    look like injected instructions are never quoted."""
    sources = source_ids([c for c in retrieved if c.score >= threshold] or retrieved[:1])
    candidates = [(sid, sentence) for sid, chunk in sources.items() for sentence in candidate_sentences(chunk.text)]
    if not candidates:
        return AnswerResult(question, INSUFFICIENT_MESSAGE, "insufficient_evidence", ProviderRegistry.EXTRACTIVE,
                            None, retrieved=retrieved)
    query = library.embedder.embed_query(question)
    vectors = library.embedder.embed_passages([s for _, s in candidates])
    order = np.argsort(-(vectors @ query))[:max_sentences]
    chosen = [candidates[i] for i in order]

    answer = " ".join(f"{sentence} [{sid}]" for sid, sentence in chosen)
    citations = [Citation(sid, sentence, sources[sid]) for sid, sentence in chosen]
    return AnswerResult(question, answer, "answered", ProviderRegistry.EXTRACTIVE, None, citations, retrieved)
