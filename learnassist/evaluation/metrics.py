"""Deterministic answer-quality metrics. No model is involved, so the same answer
always gets the same score and these functions can be unit tested exactly.

They are proxies. Key-fact matching can miss a correct paraphrase, and the support
heuristic measures word overlap, not meaning. The optional LLM judge (judge.py)
covers those cases and is reported separately.
"""

import re
import statistics

from learnassist.rag import MARKER, normalize_for_match

STOPWORDS = set("""a an the and or but if of to in on at by for with from as is are was were be been being
it its this that these those which who whom what when where why how than then so such not no can
could should would will may might must do does did have has had i you he she we they them their our
your my me us also only very more most less least each every all any some about into over under
there here just one two""".split())


def contains_any(text: str, alternatives: list[str]) -> bool:
    normalized = normalize_for_match(text)
    return any(normalize_for_match(alt) in normalized for alt in alternatives)


def key_fact_coverage(answer: str, key_facts: list[list[str]]) -> float:
    if not key_facts:
        return 1.0
    return sum(contains_any(answer, alternatives) for alternatives in key_facts) / len(key_facts)


def chunk_matches(chunk: dict, expected: dict) -> bool:
    if chunk["filename"] != expected["document"]:
        return False
    if expected.get("page") is not None and chunk["page"] != expected["page"]:
        return False
    return normalize_for_match(expected["evidence"]) in normalize_for_match(chunk["text"])


def retrieval_metrics(retrieved: list[dict], expected_sources: list[dict]) -> dict:
    """hit: any expected source in the top k. recall: share of expected sources found.
    reciprocal_rank: 1 / rank of the first chunk that matches an expected source."""
    found = [any(chunk_matches(c, e) for c in retrieved) for e in expected_sources]
    rank = next((i for i, c in enumerate(retrieved, start=1) if any(chunk_matches(c, e) for e in expected_sources)), None)
    return {
        "hit": any(found),
        "recall": sum(found) / len(found) if found else 0.0,
        "reciprocal_rank": 1 / rank if rank else 0.0,
        "first_relevant_rank": rank,
    }


def content_words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]+(?:[-'][a-z0-9]+)*", text.lower()) if w not in STOPWORDS and len(w) > 1}


def answer_sentences(answer: str) -> list[str]:
    text = MARKER.sub(" ", answer)
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if len(content_words(s)) >= 3]


def unsupported_sentences(answer: str, source_texts: list[str], min_overlap: float = 0.6) -> list[str]:
    """Sentences whose content words mostly do not appear in the given sources.

    A heuristic for unsupported claims: a sentence counts as supported when at least
    60 percent of its content words occur in the cited sources."""
    vocabulary = set().union(*(content_words(t) for t in source_texts)) if source_texts else set()
    flagged = []
    for sentence in answer_sentences(answer):
        words = content_words(sentence)
        if len(words & vocabulary) / len(words) < min_overlap:
            flagged.append(sentence)
    return flagged


def percentile(values: list[float], pct: float) -> float | None:
    if not values:
        return None
    if len(values) == 1:
        return values[0]
    return statistics.quantiles(values, n=100, method="inclusive")[int(pct) - 1]


def rate(numerator: int, denominator: int) -> float | None:
    return round(numerator / denominator, 4) if denominator else None
