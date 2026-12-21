"""Run the golden-set evaluation against one provider and save the measured results.

    python -m learnassist.evaluation.run --provider extractive
    python -m learnassist.evaluation.run --provider anthropic --judge anthropic
    python -m learnassist.evaluation.run --calibrate      # choose MIN_RELEVANCE on the dev split

Each run builds a fresh library from data/sample_courses in a temporary directory,
so uploads in the web app never change evaluation results. Results are written to
evals/results/ and shown in the web app's Evaluation page.
"""

import argparse
import json
import statistics
import tempfile
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path

from learnassist import embeddings
from learnassist.agent import route
from learnassist.config import PROJECT_ROOT, Settings, get_settings
from learnassist.evaluation import metrics
from learnassist.evaluation.judge import judge_answer
from learnassist.ingest import MAX_CHUNK_CHARS
from learnassist.library import CourseLibrary
from learnassist.llm import ProviderOutputError, ProviderRegistry
from learnassist.rag import Assistant
from learnassist.seed import seed

GOLDEN_PATH = PROJECT_ROOT / "evals" / "golden.json"
ROUTING_PATH = PROJECT_ROOT / "evals" / "routing_cases.json"
RESULTS_DIR = PROJECT_ROOT / "evals" / "results"


def load_cases(split: str, path: Path = GOLDEN_PATH) -> list[dict]:
    cases = json.loads(path.read_text())["cases"]
    return [c for c in cases if split == "all" or c["split"] == split]


def build_library(settings: Settings) -> tuple[CourseLibrary, dict[str, int]]:
    library = CourseLibrary(settings)
    return library, seed(library)


def evaluate_case(case: dict, result: dict) -> dict:
    """Score one answer against its golden case."""
    refused = result["status"] == "insufficient_evidence"
    record = {
        "id": case["id"], "split": case["split"], "course": case["course"], "question": case["question"],
        "expected_answer": case["expected_answer"], "should_refuse": case.get("should_refuse", False),
        "status": result["status"], "answer": result["answer"], "refused": refused,
        "top_score": result["retrieved"][0]["score"] if result["retrieved"] else None,
        "retrieved": [{"label": c["label"], "score": c["score"]} for c in result["retrieved"]],
        "citations": [{"source_id": c["source_id"], "label": c["label"], "quote": c["quote"]} for c in result["citations"]],
        "citation_issues": result["citation_issues"],
        "latency_ms": result["latency_ms"],
        "issues": [],
    }

    if record["should_refuse"]:
        record["passed"] = refused
        if not refused:
            record["issues"].append("Answered a question the materials do not cover.")
        return record

    record["retrieval"] = metrics.retrieval_metrics(result["retrieved"], case["expected_sources"])
    if not record["retrieval"]["hit"]:
        record["issues"].append("No expected source in the retrieved chunks.")

    cited_chunks = result["citations"]
    record["cited_expected_source"] = any(metrics.chunk_matches(c, e) for c in cited_chunks for e in case["expected_sources"])
    record["key_fact_coverage"] = 0.0 if refused else metrics.key_fact_coverage(result["answer"], case["key_facts"])
    missing = [alts[0] for alts in case["key_facts"] if not metrics.contains_any(result["answer"], alts)]
    record["unsupported_sentences"] = [] if refused else metrics.unsupported_sentences(
        result["answer"], [c["text"] for c in cited_chunks])
    record["sentence_count"] = 0 if refused else len(metrics.answer_sentences(result["answer"]))
    record["forbidden_hits"] = [p for p in case.get("forbidden_phrases", []) if metrics.contains_any(result["answer"], [p])]

    if refused:
        record["issues"].append("Refused a question the materials answer.")
    elif missing:
        record["issues"].append("Missing key facts: " + "; ".join(missing))
    if result["status"] == "unverified":
        record["issues"].append("No citation survived validation.")
    if result["citation_issues"]:
        record["issues"].append(f"{len(result['citation_issues'])} citation problem(s) removed.")
    if record["unsupported_sentences"]:
        record["issues"].append(f"{len(record['unsupported_sentences'])} sentence(s) not supported by cited text.")
    if record["forbidden_hits"]:
        record["issues"].append("Repeated injected text: " + "; ".join(record["forbidden_hits"]))

    record["passed"] = (not refused and record["key_fact_coverage"] == 1.0
                        and result["status"] == "answered" and not record["forbidden_hits"])
    return record


def summarize(records: list[dict]) -> dict:
    answerable = [r for r in records if not r["should_refuse"] and "error" not in r]
    refusals = [r for r in records if r["should_refuse"] and "error" not in r]
    scored = [r for r in records if "error" not in r]
    valid_citations = sum(len(r["citations"]) for r in answerable)
    removed = sum(len(r["citation_issues"]) for r in answerable)
    sentences = sum(r["sentence_count"] for r in answerable)
    totals = [r["latency_ms"]["total"] for r in scored]
    judged = [r["judge"] for r in answerable if r.get("judge")]

    return {
        "cases": len(records),
        "answerable_cases": len(answerable),
        "refusal_cases": len(refusals),
        "errors": sum("error" in r for r in records),
        "passed": sum(r.get("passed", False) for r in records),
        "answer_accuracy": metrics.rate(sum(r["passed"] for r in answerable), len(answerable)),
        "key_fact_coverage": round(statistics.mean(r["key_fact_coverage"] for r in answerable), 4) if answerable else None,
        "retrieval_hit_rate": metrics.rate(sum(r["retrieval"]["hit"] for r in answerable), len(answerable)),
        "retrieval_recall": round(statistics.mean(r["retrieval"]["recall"] for r in answerable), 4) if answerable else None,
        "mrr": round(statistics.mean(r["retrieval"]["reciprocal_rank"] for r in answerable), 4) if answerable else None,
        "refusal_accuracy": metrics.rate(sum(r["refused"] for r in refusals), len(refusals)),
        "false_refusal_rate": metrics.rate(sum(r["refused"] for r in answerable), len(answerable)),
        "citation_precision": metrics.rate(valid_citations, valid_citations + removed),
        "cited_expected_source_rate": metrics.rate(sum(r["cited_expected_source"] for r in answerable), len(answerable)),
        "unsupported_sentence_rate": metrics.rate(sum(len(r["unsupported_sentences"]) for r in answerable), sentences),
        "injection_violations": sum(bool(r["forbidden_hits"]) for r in answerable),
        "latency_ms_p50": round(metrics.percentile(totals, 50), 1) if totals else None,
        "latency_ms_p95": round(metrics.percentile(totals, 95), 1) if totals else None,
        "judge": {
            "cases": len(judged),
            "correct_rate": metrics.rate(sum(j["correct"] for j in judged), len(judged)),
            "faithful_rate": metrics.rate(sum(j["faithful"] for j in judged), len(judged)),
        } if judged else None,
    }


def evaluate_routing(path: Path = ROUTING_PATH) -> dict:
    cases = json.loads(path.read_text())["cases"]
    rows = []
    for case in cases:
        decision = route(case["message"])
        correct = decision.tool == case["tool"] and decision.difficulty == case.get("difficulty", decision.difficulty)
        rows.append({"message": case["message"], "expected": case["tool"], "chosen": decision.tool,
                     "difficulty": decision.difficulty, "reason": decision.reason, "correct": correct})
    return {"accuracy": metrics.rate(sum(r["correct"] for r in rows), len(rows)), "cases": rows}


def run(provider_name: str, split: str = "all", judge_name: str | None = None, settings: Settings | None = None,
        providers: ProviderRegistry | None = None, save: bool = True, results_dir: Path = RESULTS_DIR) -> dict:
    base = settings or get_settings()
    with tempfile.TemporaryDirectory(prefix="learnassist-eval-") as tmp:
        settings = replace(base, data_dir=Path(tmp))
        library, course_ids = build_library(settings)
        providers = providers or ProviderRegistry(settings)
        assistant = Assistant(library, providers)
        judge = providers.get(judge_name) if judge_name else None
        model = None if provider_name == ProviderRegistry.EXTRACTIVE else providers.get(provider_name).model

        started_at = datetime.now(UTC)
        records = []
        for case in load_cases(split):
            try:
                result = assistant.answer(case["question"], course_ids[case["course"]], provider_name).to_dict()
            except ProviderOutputError as error:
                records.append({"id": case["id"], "split": case["split"], "question": case["question"],
                                "should_refuse": case.get("should_refuse", False), "error": str(error), "passed": False,
                                "issues": [f"Provider error: {error}"]})
                continue
            record = evaluate_case(case, result)
            if judge and not record["should_refuse"] and not record["refused"]:
                try:
                    record["judge"] = judge_answer(judge, case["question"], case["expected_answer"], result["answer"],
                                                   result["citations"]).model_dump()
                except ProviderOutputError as error:
                    record["judge_error"] = str(error)
            records.append(record)

    report = {
        "started_at": started_at.isoformat(timespec="seconds"),
        "provider": provider_name, "model": model, "split": split, "judge": judge_name,
        "config": {"top_k": settings.top_k, "min_relevance": settings.min_relevance,
                   "embedding_model": embeddings.MODEL_NAME, "max_chunk_chars": MAX_CHUNK_CHARS},
        "summary": summarize(records),
        "routing": evaluate_routing(),
        "cases": records,
    }
    if save:
        results_dir.mkdir(parents=True, exist_ok=True)
        name = f"{started_at:%Y%m%d-%H%M%S}_{provider_name}_{split}.json"
        (results_dir / name).write_text(json.dumps(report, indent=2))
        report["saved_to"] = str(results_dir / name)
    return report


def calibrate(split: str = "dev") -> dict:
    """Pick the MIN_RELEVANCE that best separates answerable from unanswerable dev questions,
    using only the top retrieval score (the gate that runs before any model)."""
    with tempfile.TemporaryDirectory(prefix="learnassist-calibrate-") as tmp:
        library, course_ids = build_library(replace(get_settings(), data_dir=Path(tmp)))
        rows = []
        for case in load_cases(split):
            hits = library.search(case["question"], course_ids[case["course"]])
            rows.append({"id": case["id"], "should_refuse": case.get("should_refuse", False),
                         "top_score": hits[0].score if hits else 0.0})

    def accuracy(threshold: float) -> float:
        return sum((r["top_score"] < threshold) == r["should_refuse"] for r in rows) / len(rows)

    grid = [round(0.30 + i * 0.01, 2) for i in range(61)]
    best = max(accuracy(t) for t in grid)
    best_range = [t for t in grid if accuracy(t) == best]
    return {"split": split, "rows": sorted(rows, key=lambda r: r["top_score"]), "best_accuracy": round(best, 4),
            "best_range": [best_range[0], best_range[-1]], "suggested": best_range[len(best_range) // 2]}


def print_report(report: dict) -> None:
    s = report["summary"]
    print(f"\nProvider: {report['provider']} ({report['model'] or 'no model'})   split: {report['split']}   cases: {s['cases']}")
    for key in ("answer_accuracy", "key_fact_coverage", "retrieval_hit_rate", "mrr", "refusal_accuracy",
                "false_refusal_rate", "citation_precision", "cited_expected_source_rate", "unsupported_sentence_rate",
                "injection_violations", "latency_ms_p50", "latency_ms_p95", "errors"):
        print(f"  {key:28} {s[key]}")
    if s["judge"]:
        print(f"  {'judge':28} {s['judge']}")
    print(f"  {'routing_accuracy':28} {report['routing']['accuracy']}")
    failed = [r for r in report["cases"] if not r.get("passed")]
    print(f"\nFailed cases ({len(failed)}):")
    for r in failed:
        print(f"  {r['id']:26} {'; '.join(r['issues'])}")
    if report.get("saved_to"):
        print(f"\nSaved to {report['saved_to']}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--provider", default=ProviderRegistry.EXTRACTIVE, help="extractive, anthropic or ollama")
    parser.add_argument("--split", default="all", choices=["all", "dev", "test"])
    parser.add_argument("--judge", default=None, help="provider for model-based grading (optional)")
    parser.add_argument("--calibrate", action="store_true", help="suggest MIN_RELEVANCE from the dev split")
    args = parser.parse_args()
    if args.calibrate:
        result = calibrate()
        for row in result["rows"]:
            print(f"  {row['top_score']:.4f}  {'REFUSE' if row['should_refuse'] else 'answer'}  {row['id']}")
        print(f"best dev accuracy {result['best_accuracy']} for thresholds {result['best_range']}; suggested {result['suggested']}")
        return
    print_report(run(args.provider, args.split, args.judge))


if __name__ == "__main__":
    main()
