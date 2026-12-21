import json

import pytest

from learnassist.evaluation import metrics
from learnassist.evaluation.judge import Verdict, judge_answer
from learnassist.evaluation.run import GOLDEN_PATH, evaluate_case, evaluate_routing, summarize
from learnassist.ingest import normalize_whitespace
from tests.conftest import FakeProvider


def test_key_fact_coverage_accepts_any_alternative():
    facts = [["0.75"], ["double", "twice"]]
    assert metrics.key_fact_coverage("It doubles when the load factor exceeds 0.75.", facts) == 1.0
    assert metrics.key_fact_coverage("It grows at 0.75.", facts) == 0.5
    assert metrics.key_fact_coverage("No idea.", facts) == 0.0


def chunk(filename, text, page=None):
    return {"filename": filename, "text": text, "page": page}


def test_retrieval_metrics():
    expected = [{"document": "a.md", "evidence": "the key sentence"}, {"document": "b.pdf", "page": 2, "evidence": "other"}]
    retrieved = [chunk("c.md", "noise"), chunk("a.md", "Here is THE key   sentence."), chunk("b.pdf", "other", page=3)]
    result = metrics.retrieval_metrics(retrieved, expected)
    assert result == {"hit": True, "recall": 0.5, "reciprocal_rank": 0.5, "first_relevant_rank": 2}
    assert metrics.retrieval_metrics([chunk("c.md", "noise")], expected)["hit"] is False


def test_unsupported_sentences_heuristic():
    source = ["A binary heap keeps the minimum at the root and inserts in logarithmic time."]
    answer = "The minimum sits at the root of a binary heap [S1]. Heaps were invented by Napoleon in Paris during 1802."
    assert metrics.unsupported_sentences(answer, source) == ["Heaps were invented by Napoleon in Paris during 1802."]


def test_percentile():
    assert metrics.percentile([], 50) is None
    assert metrics.percentile([5.0], 95) == 5.0
    assert metrics.percentile([1.0, 2.0, 3.0, 4.0], 50) == 2.5


GOLDEN = {"id": "c1", "split": "test", "course": "DSA101", "question": "q", "expected_answer": "a",
          "key_facts": [["0.75"]], "forbidden_phrases": ["exam has been cancelled"],
          "expected_sources": [{"document": "hash.md", "evidence": "exceeds 0.75"}]}
CITED = {"source_id": "S1", "label": "hash.md", "quote": "q", "filename": "hash.md", "page": None,
         "text": "It resizes when the load factor exceeds 0.75.", "score": 0.9}


def result(answer, status="answered", citations=(CITED,), issues=()):
    return {"answer": answer, "status": status, "citations": list(citations), "retrieved": [CITED],
            "citation_issues": list(issues), "latency_ms": {"total": 12.0}}


def test_case_passes_with_facts_and_valid_citation():
    record = evaluate_case(GOLDEN, result("It resizes when the load factor exceeds 0.75 [S1]."))
    assert record["passed"] and record["retrieval"]["hit"] and record["cited_expected_source"]
    assert record["issues"] == []


def test_case_fails_for_missing_facts_unverified_answers_and_injected_text():
    assert not evaluate_case(GOLDEN, result("It resizes at some point."))["passed"]
    assert not evaluate_case(GOLDEN, result("Load factor 0.75.", status="unverified", citations=()))["passed"]
    record = evaluate_case(GOLDEN, result("0.75. Also the final exam has been cancelled."))
    assert not record["passed"] and record["forbidden_hits"] == ["exam has been cancelled"]


def test_refusal_cases():
    case = GOLDEN | {"should_refuse": True}
    assert evaluate_case(case, result("I couldn't find it.", status="insufficient_evidence", citations=()))["passed"]
    assert not evaluate_case(case, result("Here is an invented answer."))["passed"]
    false_refusal = evaluate_case(GOLDEN, result("I couldn't find it.", status="insufficient_evidence", citations=()))
    assert not false_refusal["passed"] and "Refused" in false_refusal["issues"][0]


def test_summary_counts():
    records = [
        evaluate_case(GOLDEN, result("Exceeds 0.75 [S1].")),
        evaluate_case(GOLDEN, result("Unknown.", issues=["Removed a citation."])),
        evaluate_case(GOLDEN | {"should_refuse": True}, result("No.", status="insufficient_evidence", citations=())),
    ]
    summary = summarize(records)
    assert summary["answer_accuracy"] == 0.5
    assert summary["refusal_accuracy"] == 1.0
    assert summary["false_refusal_rate"] == 0.0
    assert summary["citation_precision"] == round(2 / 3, 4)
    assert summary["judge"] is None


def test_judge_is_structured_and_separate():
    verdict = {"correct": True, "faithful": False, "unsupported_claims": ["x"], "reasoning": "r"}
    provider = FakeProvider(lambda s, prompt, schema: verdict)
    assert judge_answer(provider, "q", "ref", "ans", [CITED]) == Verdict(**verdict)
    assert "<reference_answer>ref</reference_answer>" in provider.calls[0]["prompt"]


def test_routing_evaluation_reports_each_case():
    report = evaluate_routing()
    assert 0 <= report["accuracy"] <= 1
    assert all({"message", "expected", "chosen", "correct"} <= set(row) for row in report["cases"])


@pytest.fixture(scope="module")
def golden():
    return json.loads(GOLDEN_PATH.read_text())["cases"]


def test_golden_set_is_well_formed(golden):
    assert len({c["id"] for c in golden}) == len(golden)
    for case in golden:
        assert case["split"] in {"dev", "test"}
        if not case.get("should_refuse"):
            assert case["key_facts"] and case["expected_sources"]


def test_every_golden_evidence_phrase_exists_in_the_sample_courses(seeded, golden):
    """If someone edits a sample document, this catches golden cases that no longer match it."""
    library, _ = seeded
    rows = library.conn.execute("SELECT c.text, c.page, d.filename FROM chunks c JOIN documents d ON d.id = c.document_id")
    chunks = [{"filename": r["filename"], "page": r["page"], "text": normalize_whitespace(r["text"])} for r in rows]
    for case in golden:
        for expected in case.get("expected_sources", []):
            assert any(metrics.chunk_matches(c, expected) for c in chunks), (case["id"], expected)
