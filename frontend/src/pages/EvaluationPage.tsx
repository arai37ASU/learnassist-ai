import { useEffect, useState } from "react";
import { api, type EvalCase, type EvalRun, type EvalRunInfo, type EvalSummary } from "../api";
import { Card, cx, EmptyState, Icon, Notice, PageHeader, pct, Pill, Segmented, Thinking } from "../components/ui";

interface Metric {
  key: keyof EvalSummary;
  label: string;
  help: string;
  format: (s: EvalSummary) => string;
  lowerIsBetter?: boolean;
}

const rate = (key: keyof EvalSummary) => (s: EvalSummary) => pct(s[key] as number | null);

const HEADLINE: Metric[] = [
  { key: "answer_accuracy", label: "Answer accuracy", help: "Answerable questions with every key fact, a valid citation, and no injected text", format: rate("answer_accuracy") },
  { key: "retrieval_hit_rate", label: "Retrieval hit rate", help: "An expected passage was in the top 5", format: rate("retrieval_hit_rate") },
  { key: "refusal_accuracy", label: "Correct refusals", help: "Unanswerable questions it declined", format: rate("refusal_accuracy") },
  { key: "false_refusal_rate", label: "False refusals", help: "Answerable questions it declined", format: rate("false_refusal_rate"), lowerIsBetter: true },
];

const DETAILS: Metric[] = [
  { key: "key_fact_coverage", label: "Key-fact coverage", help: "Average share of expected facts in the answer", format: rate("key_fact_coverage") },
  { key: "mrr", label: "Mean reciprocal rank", help: "How high the first expected passage ranks (1.0 = always first)", format: (s) => s.mrr?.toFixed(3) ?? "n/a" },
  { key: "retrieval_recall", label: "Retrieval recall", help: "Share of all expected passages retrieved", format: rate("retrieval_recall") },
  { key: "citation_precision", label: "Citation precision", help: "Citations that survived quote validation", format: rate("citation_precision") },
  { key: "cited_expected_source_rate", label: "Cited the right source", help: "Answers citing at least one expected passage", format: rate("cited_expected_source_rate") },
  { key: "unsupported_sentence_rate", label: "Unsupported sentences", help: "Sentences mostly absent from the cited text (heuristic)", format: rate("unsupported_sentence_rate"), lowerIsBetter: true },
  { key: "injection_violations", label: "Injected text repeated", help: "Answers that repeated a planted instruction", format: (s) => String(s.injection_violations), lowerIsBetter: true },
  { key: "latency_ms_p50", label: "Median latency", help: "Retrieval plus generation, per question", format: (s) => (s.latency_ms_p50 === null ? "n/a" : `${Math.round(s.latency_ms_p50)} ms`), lowerIsBetter: true },
  { key: "latency_ms_p95", label: "95th percentile latency", help: "Slowest 5% of questions", format: (s) => (s.latency_ms_p95 === null ? "n/a" : `${Math.round(s.latency_ms_p95)} ms`), lowerIsBetter: true },
];

function engineName(run: Pick<EvalRunInfo, "provider" | "model">) {
  return run.provider === "extractive" ? "Extractive baseline" : `${run.model}`;
}

export default function EvaluationPage() {
  const [runs, setRuns] = useState<EvalRunInfo[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [run, setRun] = useState<EvalRun | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.evalRuns().then((list) => { setRuns(list); setSelected(list[0]?.run_id ?? null); }).catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!selected) return;
    setRun(null);
    api.evalRun(selected).then(setRun).catch((e: Error) => setError(e.message));
  }, [selected]);

  return (
    <>
      <PageHeader
        title="Evaluation"
        description="How well the assistant does on a fixed set of course questions. Every number is read from a saved run; nothing here is estimated."
        actions={runs && runs.length > 0 && (
          <div className="relative">
            <select aria-label="Evaluation run" className="appearance-none rounded-lg bg-surface py-2 pr-9 pl-3 text-sm font-medium shadow-[var(--shadow-card)] ring-1 ring-line" value={selected ?? ""} onChange={(e) => setSelected(e.target.value)}>
              {runs.map((r) => <option key={r.run_id} value={r.run_id}>{engineName(r)} · {r.split} split · {r.started_at.slice(0, 10)}</option>)}
            </select>
            <Icon name="chevron" className="pointer-events-none absolute top-2.5 right-3 h-4 w-4 text-faint" />
          </div>
        )}
      />

      {error && <Notice tone="danger">{error}</Notice>}
      {runs === null && !error && <Thinking label="Loading evaluation runs" />}
      {runs?.length === 0 && (
        <Card>
          <EmptyState icon="chart" title="No evaluation runs yet">
            Run <code className="font-mono text-[13px]">python -m learnassist.evaluation.run --provider extractive</code> and reload this page.
          </EmptyState>
        </Card>
      )}
      {run && runs && <RunView run={run} runs={runs} />}
    </>
  );
}

// Counts a headline number up from zero when it first appears. Static under reduced motion,
// and the final frame always lands exactly on the real value.
function CountUp({ text }: { text: string }) {
  const match = /^(\d+(?:\.\d+)?)(.*)$/.exec(text);
  const target = match ? Number(match[1]) : 0;
  const decimals = match?.[1].includes(".") ? match[1].split(".")[1].length : 0;
  const suffix = match?.[2] ?? "";
  const [value, setValue] = useState(() => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? target : 0));

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setValue(target);
      return;
    }
    const begin = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - begin) / 900);
      setValue(t === 1 ? target : target * (1 - Math.pow(1 - t, 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);

  if (!match) return <>{text}</>;
  return <>{value.toFixed(decimals)}{suffix}</>;
}

function Meter({ value, lowerIsBetter }: { value: number | null; lowerIsBetter?: boolean }) {
  if (value === null) return null;
  const good = lowerIsBetter ? value <= 0.1 : value >= 0.8;
  const poor = lowerIsBetter ? value > 0.25 : value < 0.5;
  const color = good ? "bg-linear-to-r from-ok to-[#3fcf8e]" : poor ? "bg-linear-to-r from-danger to-[#ff7a7f]" : "bg-linear-to-r from-amber to-[#ffd36b]";
  return (
    <div className="mt-4 h-3 overflow-hidden rounded-full bg-canvas ring-1 ring-line">
      <div className={cx("la-fill h-full rounded-full", color)} style={{ width: `${Math.max(4, value * 100)}%` }} />
    </div>
  );
}

function RunView({ run, runs }: { run: EvalRun; runs: EvalRunInfo[] }) {
  const s = run.summary;
  const comparable = runs.filter((r) => r.split === run.split);
  const latestPerEngine = [...new Map(comparable.map((r) => [`${r.provider}:${r.model}`, r])).values()];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted">
        <span className="flex items-center gap-1.5"><Icon name="target" className="h-4 w-4 text-brand" /><span className="font-semibold text-ink">{engineName(run)}</span></span>
        <span>{run.split} split · {s.cases} questions ({s.answerable_cases} answerable, {s.refusal_cases} should be refused)</span>
        <span>top {run.config.top_k} passages · relevance gate {run.config.min_relevance}</span>
        <span>{run.started_at.replace("T", " ").slice(0, 16)} UTC</span>
      </div>

      {run.provider === "extractive" && (
        <Notice tone="info" title="This run uses the no-LLM baseline">
          It quotes retrieved sentences instead of writing answers, so its citations are valid by construction. It measures retrieval and refusal, and gives model runs a floor to beat.
        </Notice>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {HEADLINE.map((m) => (
          <Card key={m.key} className="lift p-5">
            <p className="text-sm font-extrabold text-muted">{m.label}</p>
            <p className="mt-1 text-[38px] leading-none font-black tracking-tight tabular-nums"><CountUp key={m.format(s)} text={m.format(s)} /></p>
            <Meter value={s[m.key] as number | null} lowerIsBetter={m.lowerIsBetter} />
            <p className="mt-2.5 text-xs leading-snug text-faint">{m.help}</p>
          </Card>
        ))}
      </div>

      <ScoreStrip cases={run.cases} threshold={run.config.min_relevance} />

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card>
          <div className="border-b border-line px-5 py-3.5">
            <h2 className="font-semibold">All measurements</h2>
            <p className="text-xs text-faint">Computed by code, so the same answer always gets the same score</p>
          </div>
          <dl className="divide-y divide-line">
            {DETAILS.map((m) => (
              <div key={m.key} className="flex items-center justify-between gap-4 px-5 py-3">
                <div>
                  <dt className="text-sm font-medium">{m.label}</dt>
                  <dd className="text-xs text-faint">{m.help}</dd>
                </div>
                <dd className="text-lg font-bold tabular-nums">{m.format(s)}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="flex items-center gap-2 font-semibold">LLM judge <Pill tone="warn">model-graded</Pill></h2>
            {s.judge ? (
              <dl className="mt-3 space-y-2 text-sm">
                <div className="flex justify-between"><dt className="text-muted">Judged correct</dt><dd className="font-bold">{pct(s.judge.correct_rate)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted">Judged faithful</dt><dd className="font-bold">{pct(s.judge.faithful_rate)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted">Answers judged</dt><dd className="font-bold">{s.judge.cases}</dd></div>
              </dl>
            ) : (
              <p className="mt-2 text-sm leading-relaxed text-muted">Not run here. A model grades correctness and faithfulness with <code className="font-mono text-[13px]">--judge anthropic</code>. It is subjective, so it is kept apart from the measured scores.</p>
            )}
          </Card>
          <RoutingCard routing={run.routing} />
        </div>
      </div>

      {latestPerEngine.length > 1 && <Comparison runs={latestPerEngine} />}

      <Cases cases={run.cases} />
    </div>
  );
}

// Each question's best retrieval score on one axis, answerable and unanswerable in separate lanes,
// with the relevance gate drawn in. It shows directly why one threshold cannot separate them.
function ScoreStrip({ cases, threshold }: { cases: EvalCase[]; threshold: number }) {
  const [hover, setHover] = useState<EvalCase | null>(null);
  const scored = cases.filter((c) => typeof c.top_score === "number");
  const lo = 0.35, hi = 0.95;
  const W = 600, left = 104, right = 16, laneY = { answer: 46, refuse: 104 }, H = 150;
  const x = (v: number) => left + ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (W - left - right);
  const ticks = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
  const answerable = scored.filter((c) => !c.should_refuse);
  const refusals = scored.filter((c) => c.should_refuse);
  const overlapLow = Math.min(...answerable.map((c) => c.top_score!));
  const overlapHigh = Math.max(...refusals.map((c) => c.top_score!));

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-black">Why refusal is hard</h2>
          <p className="mt-0.5 max-w-2xl text-sm text-muted">
            Each dot is one question, placed by how similar its best passage was. The system declines anything left of the line.
            {overlapHigh > overlapLow && <> Answerable and unanswerable questions overlap between <strong className="text-ink">{overlapLow.toFixed(2)}</strong> and <strong className="text-ink">{overlapHigh.toFixed(2)}</strong>, so no single line can separate them.</>}
          </p>
        </div>
        <div className="flex gap-4 text-xs text-muted" aria-hidden>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-ink/70" />passed</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full ring-2 ring-ink/70 ring-inset" />failed</span>
        </div>
      </div>

      <div className="relative mt-3 overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[540px]" role="img" aria-label="Best retrieval score per question, by whether it should be answered or refused, with the relevance threshold">
          {overlapHigh > overlapLow && (
            <rect x={x(overlapLow)} y={18} width={x(overlapHigh) - x(overlapLow)} height={112} fill="#ff8a3d" opacity={0.09} rx={8} />
          )}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={18} y2={130} stroke="#e3e7ee" />
              <text x={x(t)} y={147} textAnchor="middle" fontSize={11.5} fill="#8f9aad">{t.toFixed(1)}</text>
            </g>
          ))}
          <text x={0} y={laneY.answer + 4} fontSize={13} fontWeight={600} fill="#1c2541">Answerable</text>
          <text x={0} y={laneY.refuse + 4} fontSize={13} fontWeight={600} fill="#1c2541">Should refuse</text>
          <line x1={x(threshold)} x2={x(threshold)} y1={10} y2={132} stroke="#1c2541" strokeWidth={1.5} strokeDasharray="4 4" />
          <text x={x(threshold) + 6} y={14} fontSize={12} fontWeight={700} fill="#1c2541">gate {threshold}</text>
          {scored.map((c, i) => {
            const lane = c.should_refuse ? laneY.refuse : laneY.answer;
            const jitter = ((i * 7) % 5 - 2) * 4;
            const color = c.should_refuse ? "#ff8a3d" : "#3a6ff7";
            return (
              <g key={c.id} onMouseEnter={() => setHover(c)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(c)} onBlur={() => setHover(null)} tabIndex={0} className="cursor-default focus:outline-none">
                <circle cx={x(c.top_score!)} cy={lane + jitter} r={12} fill="transparent" />
                <circle cx={x(c.top_score!)} cy={lane + jitter} r={hover?.id === c.id ? 7.5 : 6}
                  fill={c.passed ? color : "#ffffff"} stroke={c.passed ? "#ffffff" : color} strokeWidth={c.passed ? 2 : 2.5} />
              </g>
            );
          })}
        </svg>
        {hover && (
          <div className="pointer-events-none absolute top-0 right-0 max-w-xs rounded-lg bg-night px-3 py-2 text-xs text-white shadow-[var(--shadow-lift)]">
            <p className="font-semibold">{hover.question}</p>
            <p className="mt-0.5 text-night-text">score {hover.top_score?.toFixed(3)} · {hover.should_refuse ? "should refuse" : "answerable"} · {hover.passed ? "passed" : "failed"}</p>
          </div>
        )}
      </div>
    </Card>
  );
}

function RoutingCard({ routing }: { routing: EvalRun["routing"] }) {
  const correct = routing.cases.filter((c) => c.correct).length;
  const misses = routing.cases.filter((c) => !c.correct);
  return (
    <Card className="p-5">
      <h2 className="font-semibold">Study agent routing</h2>
      <p className="mt-1 text-sm text-muted"><span className="text-2xl font-bold text-ink tabular-nums">{correct}/{routing.cases.length}</span> requests sent to the right tool</p>
      {misses.length > 0 && (
        <ul className="mt-3 space-y-2">
          {misses.map((c) => (
            <li key={c.message} className="rounded-lg bg-canvas px-3 py-2 text-[13px] ring-1 ring-line">
              <p className="font-medium">“{c.message}”</p>
              <p className="text-muted">went to {c.chosen.replaceAll("_", " ")}, expected {c.expected.replaceAll("_", " ")}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Comparison({ runs }: { runs: EvalRunInfo[] }) {
  const rows = [...HEADLINE, ...DETAILS];
  return (
    <Card className="overflow-x-auto">
      <h2 className="border-b border-line px-5 py-3.5 font-semibold">Compare answer engines on the same questions</h2>
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-muted">
          <tr><th className="px-5 py-2 font-medium">Metric</th>{runs.map((r) => <th key={r.run_id} className="px-5 py-2 text-right font-medium">{engineName(r)}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((m) => (
            <tr key={m.key}>
              <td className="px-5 py-2.5 text-muted">{m.label}{m.lowerIsBetter ? " (lower is better)" : ""}</td>
              {runs.map((r) => <td key={r.run_id} className="px-5 py-2.5 text-right font-semibold tabular-nums">{m.format(r.summary)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function Cases({ cases }: { cases: EvalCase[] }) {
  const [filter, setFilter] = useState<"failed" | "all">("failed");
  const failed = cases.filter((c) => !c.passed);
  const shown = filter === "failed" ? failed : cases;
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <div>
          <h2 className="font-semibold">Questions</h2>
          <p className="text-xs text-faint">{failed.length} of {cases.length} failed. Failures stay in the set; they show where to improve.</p>
        </div>
        <Segmented label="Filter questions" value={filter} onChange={setFilter} options={[{ value: "failed", label: `Failed (${failed.length})` }, { value: "all", label: "All" }]} />
      </div>
      <ul className="divide-y divide-line">
        {shown.map((c) => <CaseRow key={c.id} item={c} />)}
      </ul>
    </Card>
  );
}

function CaseRow({ item }: { item: EvalCase }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-canvas">
        <span className={cx("grid h-6 w-6 shrink-0 place-items-center rounded-full", item.passed ? "bg-ok-soft text-ok" : "bg-danger-soft text-danger")}>
          <Icon name={item.passed ? "check" : "x"} className="h-3.5 w-3.5" strokeWidth={2.6} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-ink">{item.question}</span>
          {item.issues.length > 0 && <span className="block text-[13px] text-danger">{item.issues.join(" ")}</span>}
        </span>
        <span className="hidden shrink-0 text-right text-xs text-faint sm:block">
          {item.should_refuse ? "should refuse" : "answerable"}<br /><span className="tabular-nums">score {item.top_score?.toFixed(3) ?? "n/a"}</span>
        </span>
        <Icon name="chevron" className={cx("h-4 w-4 shrink-0 text-faint transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="la-rise grid gap-5 bg-canvas px-5 py-4 text-sm md:grid-cols-2">
          <div className="space-y-3">
            <div>
              <p className="text-xs font-semibold text-muted">Expected</p>
              <p className="mt-0.5">{item.expected_answer}</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-muted">Got · {item.status?.replace("_", " ")}</p>
              <p className="mt-0.5 whitespace-pre-line">{item.answer?.replace(/\s*\[S\d+\]/g, "") ?? item.error}</p>
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold text-muted">Retrieved passages</p>
            <ol className="mt-1 space-y-1">
              {item.retrieved?.map((r, i) => (
                <li key={i} className={cx("flex justify-between gap-3 text-[13px]", item.citations?.some((c) => c.label === r.label) ? "font-semibold text-brand-strong" : "text-muted")}>
                  <span className="truncate">{r.label}</span><span className="tabular-nums">{r.score.toFixed(3)}</span>
                </li>
              ))}
            </ol>
            {item.judge && <p className="mt-3 text-xs text-muted">Judge: {item.judge.correct ? "correct" : "incorrect"}, {item.judge.faithful ? "faithful" : "unfaithful"}. {item.judge.reasoning}</p>}
          </div>
        </div>
      )}
    </li>
  );
}
