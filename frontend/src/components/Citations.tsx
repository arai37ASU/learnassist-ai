import { Fragment, useState } from "react";
import type { Answer, Chunk, Citation } from "../api";
import { cx, Icon } from "./ui";

function quotePattern(quote: string) {
  const words = quote.trim().replace(/[.\u2026"'\u201c\u201d]+$/, "").split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(words.join("\\s+"), "i");
}

// Highlight each quote inside `text`, tolerating differences in whitespace and case.
export function Highlighted({ text, quotes }: { text: string; quotes: string[] }) {
  const ranges = quotes
    .map((q) => quotePattern(q).exec(text))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => [m.index, m.index + m[0].length] as const)
    .sort((a, b) => a[0] - b[0]);
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (start < at) continue;
    parts.push(text.slice(at, start), <mark key={start}>{text.slice(start, end)}</mark>);
    at = end;
  }
  parts.push(text.slice(at));
  return <>{parts}</>;
}

const FILE_COLORS: Record<string, string> = {
  pdf: "bg-danger-soft text-danger",
  md: "bg-brand-soft text-brand",
  markdown: "bg-brand-soft text-brand",
  txt: "bg-ink/[0.06] text-muted",
};

export function FileBadge({ filename, className }: { filename: string; className?: string }) {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return (
    <span className={cx("clay grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[10px] font-black uppercase", FILE_COLORS[ext] ?? FILE_COLORS.txt, className)}>
      {ext === "markdown" ? "md" : ext}
    </span>
  );
}

export function locationText(chunk: Pick<Chunk, "page" | "section">) {
  if (chunk.page !== null) return `Page ${chunk.page}`;
  if (chunk.section) return chunk.section.split(" > ").slice(-2).join(" › ");
  return "Whole document";
}

interface SourceGroup {
  id: string;
  number: number;
  chunk: Citation;
  quotes: string[];
}

function groupCitations(citations: Citation[]): SourceGroup[] {
  const groups = new Map<string, SourceGroup>();
  for (const c of citations) {
    const group = groups.get(c.source_id);
    if (group) group.quotes.push(c.quote);
    else groups.set(c.source_id, { id: c.source_id, number: groups.size + 1, chunk: c, quotes: [c.quote] });
  }
  return [...groups.values()];
}

// Answer text where each [S#] marker becomes a small numbered reference.
function AnswerText({ text, numbers, onCite }: { text: string; numbers: Map<string, number>; onCite: (id: string) => void }) {
  const parts = text.split(/\s*(\[S\d+\])/g);
  return (
    <p className="text-[15.5px] leading-[1.75] whitespace-pre-line text-ink">
      {parts.map((part, i) => {
        const id = /^\[(S\d+)\]$/.exec(part)?.[1];
        if (!id) return <Fragment key={i}>{part}</Fragment>;
        const n = numbers.get(id);
        return n ? (
          <button
            key={i}
            type="button"
            onClick={() => onCite(id)}
            className="relative -top-[0.45em] mx-[1px] inline-grid h-[19px] min-w-[19px] place-items-center bg-amber px-1 text-[10.5px] leading-none font-black text-night shadow-[2px_2px_0_#050d1c] transition hover:-translate-y-0.5 hover:bg-[#ffc95e]"
            aria-label={`Show source ${n}`}
          >
            {n}
          </button>
        ) : null;
      })}
    </p>
  );
}

const STATUS = {
  answered: { icon: "checkCircle" as const, color: "text-ok", text: (n: number) => `Checked against ${n} course ${n === 1 ? "passage" : "passages"}` },
  insufficient_evidence: { icon: "info" as const, color: "text-warn", text: () => "Not covered by the course materials" },
  unverified: { icon: "alert" as const, color: "text-danger", text: () => "Quotes could not be verified" },
  general: { icon: "info" as const, color: "text-amber", text: () => "General knowledge · not checked against your readings" },
};

const CONFIDENCE = { high: "text-ok", medium: "text-amber", low: "text-danger" } as const;

export function AnswerView({ answer }: { answer: Answer }) {
  const groups = groupCitations(answer.citations);
  const numbers = new Map(groups.map((g) => [g.id, g.number]));
  const [open, setOpen] = useState<string | null>(null);
  const [showRetrieved, setShowRetrieved] = useState(false);
  const status = STATUS[answer.status];
  const openGroup = groups.find((g) => g.id === open);

  return (
    <div className="space-y-4">
      <p className={cx("flex flex-wrap items-center gap-1.5 text-[13px] font-extrabold", status.color)}>
        <Icon name={status.icon} className="h-4 w-4" />
        {status.text(groups.length)}
        {answer.confidence && (
          <span className={cx("font-pixel ml-2 border-2 border-current px-1.5 text-[10px] uppercase", CONFIDENCE[answer.confidence])}>
            {answer.confidence} confidence
          </span>
        )}
      </p>

      <AnswerText text={answer.answer} numbers={numbers} onCite={(id) => setOpen(id)} />

      {answer.double_check && (
        <p className="flex items-start gap-2 border-l-3 border-amber bg-amber-soft/60 px-3 py-2 text-sm text-[#ffe7a8]">
          <Icon name="search" className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
          <span><span className="font-semibold">Worth double-checking:</span> {answer.double_check}</span>
        </p>
      )}

      {answer.status === "unverified" && (
        <p className="text-sm text-danger">The model answered, but none of its quotes matched the course text. Treat this answer with caution.</p>
      )}

      {groups.length > 0 && (
        <div>
          <div className="flex flex-wrap gap-2">
            {groups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setOpen(open === g.id ? null : g.id)}
                aria-expanded={open === g.id}
                className={cx(
                  "flex max-w-full items-center gap-2.5 rounded-2xl py-1.5 pr-3.5 pl-1.5 text-left ring-2 transition active:translate-y-[2px]",
                  open === g.id ? "bg-brand-tint shadow-[3px_3px_0_#050d1c] ring-cyan" : "bg-[#0b1f3b] shadow-[3px_3px_0_#050d1c] ring-line-strong hover:ring-cyan",
                )}
              >
                <FileBadge filename={g.chunk.filename} />
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-extrabold text-ink">{g.chunk.filename}</span>
                  <span className="block truncate text-xs text-muted">{locationText(g.chunk)}</span>
                </span>
                <span className="ml-1 grid h-5 w-5 shrink-0 place-items-center bg-amber text-[10.5px] font-black text-night">{g.number}</span>
              </button>
            ))}
          </div>

          {openGroup && (
            <div className="la-rise mt-3 bg-[#0b1f3b] p-4 ring-2 ring-amber/40">
              <div className="mb-2 flex items-start justify-between gap-3">
                <p className="text-sm">
                  <span className="font-semibold">{openGroup.chunk.filename}</span>
                  <span className="text-muted"> · {openGroup.chunk.page !== null ? `page ${openGroup.chunk.page}` : openGroup.chunk.section ?? "no page or section"}</span>
                </p>
                <button type="button" onClick={() => setOpen(null)} className="rounded p-0.5 text-faint hover:text-ink" aria-label="Close source">
                  <Icon name="x" className="h-4 w-4" />
                </button>
              </div>
              {openGroup.chunk.flagged && (
                <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-warn">
                  <Icon name="shield" className="h-3.5 w-3.5" /> Contains text that looks like instructions to an AI. It was read as data, not followed.
                </p>
              )}
              <p className="text-[14px] leading-relaxed whitespace-pre-line text-ink/85">
                <Highlighted text={openGroup.chunk.text} quotes={openGroup.quotes} />
              </p>
            </div>
          )}
        </div>
      )}

      {answer.citation_issues.length > 0 && (
        <details className="text-sm text-muted">
          <summary className="cursor-pointer select-none">{answer.citation_issues.length} unsupported citation(s) removed</summary>
          <ul className="mt-1 list-disc pl-5">{answer.citation_issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
        </details>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-faint">
        <span>{answer.provider === "extractive" ? "Extractive baseline" : answer.model}</span>
        <span className="flex items-center gap-1"><Icon name="clock" className="h-3.5 w-3.5" />{(answer.latency_ms.total / 1000).toFixed(2)} s</span>
        {answer.flagged_sources > 0 && (
          <span className="flex items-center gap-1 text-warn"><Icon name="shield" className="h-3.5 w-3.5" />{answer.flagged_sources} flagged passage ignored as instructions</span>
        )}
        {answer.retrieved.length > 0 && (
          <button type="button" onClick={() => setShowRetrieved((v) => !v)} className="flex items-center gap-1 hover:text-ink">
            <Icon name="search" className="h-3.5 w-3.5" />{showRetrieved ? "Hide" : "View"} search results ({answer.retrieved.length})
          </button>
        )}
      </div>

      {showRetrieved && (
        <ol className="la-rise divide-y divide-line overflow-hidden rounded-xl ring-1 ring-line">
          {answer.retrieved.map((chunk) => (
            <li key={chunk.chunk_id} className="flex items-start gap-3 bg-surface px-3.5 py-2.5 text-sm">
              <ScoreBar score={chunk.score} />
              <div className="min-w-0">
                <p className="font-medium">{chunk.filename} <span className="font-normal text-muted">· {locationText(chunk)}</span></p>
                <p className="line-clamp-2 text-muted">{chunk.text}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function ScoreBar({ score }: { score: number }) {
  return (
    <span className="mt-1 w-14 shrink-0" title={`Similarity ${score.toFixed(3)}`}>
      <span className="block font-mono text-[11px] text-muted tabular-nums">{score.toFixed(2)}</span>
      <span className="mt-1 block h-1 rounded-full bg-line">
        <span className="block h-1 rounded-full bg-brand" style={{ width: `${Math.max(0, Math.min(1, score)) * 100}%` }} />
      </span>
    </span>
  );
}
