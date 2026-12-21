import { useState } from "react";
import type { Chunk, Explanation, Flashcard, Quiz, Summary, ToolName, ToolOutput } from "../api";
import { FileBadge, locationText } from "./Citations";
import { Confetti, Mascot } from "./Mascot";
import { recordActivity } from "../prefs";
import { play } from "../sound";
import { Button, cx, Icon, type IconName } from "./ui";

export const TOOL_STYLE: Record<ToolName, { label: string; icon: IconName; chip: string; tile: string; accent: string }> = {
  answer_question: { label: "Answer from the readings", icon: "chat", chip: "bg-brand-soft text-brand-strong", tile: "bg-brand-soft text-brand", accent: "text-brand" },
  generate_practice_quiz: { label: "Practice quiz", icon: "quiz", chip: "bg-quiz-soft text-quiz", tile: "bg-quiz-soft text-quiz", accent: "text-quiz" },
  make_flashcards: { label: "Flashcards", icon: "cards", chip: "bg-cards-soft text-cards", tile: "bg-cards-soft text-cards", accent: "text-cards" },
  summarize_material: { label: "Summary", icon: "summary", chip: "bg-summary-soft text-summary", tile: "bg-summary-soft text-summary", accent: "text-summary" },
  explain_concept: { label: "Explanation", icon: "bulb", chip: "bg-explain-soft text-explain", tile: "bg-explain-soft text-explain", accent: "text-explain" },
};

// A source reference that opens the passage it points to.
function SourceRef({ id, sources }: { id: string; sources: Record<string, Chunk> }) {
  const [open, setOpen] = useState(false);
  const chunk = sources[id];
  if (!chunk) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={`${chunk.filename}, ${locationText(chunk)}`}
        className={cx(
          "la-wiggle ml-1 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 align-middle text-[11px] font-extrabold transition",
          open ? "bg-brand text-white" : "bg-brand-soft text-brand hover:bg-brand hover:text-white",
        )}
      >
        <Icon name="book" className="h-3 w-3" />
        {chunk.filename.replace(/\.(md|markdown|txt|pdf)$/i, "")}{chunk.page !== null ? ` p.${chunk.page}` : ""}
      </button>
      {open && (
        <span className="la-rise mt-2 flex gap-3 rounded-xl bg-canvas p-3 text-left text-sm ring-1 ring-line">
          <FileBadge filename={chunk.filename} />
          <span className="min-w-0">
            <span className="block font-semibold text-ink">{chunk.filename} <span className="font-normal text-muted">· {locationText(chunk)}</span></span>
            <span className="mt-1 block whitespace-pre-line text-muted">{chunk.text}</span>
          </span>
        </span>
      )}
    </>
  );
}

export function ToolMeta({ output }: { output: ToolOutput<unknown> }) {
  return (
    <div className="mt-5 space-y-2 border-t border-line pt-3">
      {output.issues.length > 0 && (
        <p className="flex items-start gap-1.5 text-sm text-warn"><Icon name="shield" className="mt-0.5 h-4 w-4 shrink-0" />{output.issues.join(" ")}</p>
      )}
      <p className="flex flex-wrap gap-x-4 text-xs text-faint">
        <span>{output.model}</span>
        <span>{(output.latency_ms / 1000).toFixed(1)} s</span>
        {output.grounded === false
          ? <span className="text-amber">General knowledge · not checked against readings</span>
          : <span>Built from {Object.keys(output.sources).length} course passages</span>}
      </p>
    </div>
  );
}

export function QuizView({ output }: { output: ToolOutput<Quiz> }) {
  const [chosen, setChosen] = useState<Record<number, number>>({});
  const [checked, setChecked] = useState(false);
  const questions = output.result.questions;
  const answered = Object.keys(chosen).length;
  const score = questions.filter((q, i) => chosen[i] === q.correct_index).length;

  return (
    <div>
      <ol className="space-y-6">
        {questions.map((q, qi) => (
          <li key={qi}>
            <p className="flex gap-2.5 text-[16px] font-extrabold text-ink"><span className="clay grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-quiz-soft text-sm text-quiz">{qi + 1}</span>{q.question}</p>
            <div className="mt-3 grid gap-2" role="radiogroup" aria-label={`Question ${qi + 1}`}>
              {q.options.map((option, oi) => {
                const selected = chosen[qi] === oi;
                const isRight = oi === q.correct_index;
                return (
                  <button
                    key={oi}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={checked}
                    onClick={() => { play("click"); setChosen((c) => ({ ...c, [qi]: oi })); }}
                    className={cx(
                      "flex items-center gap-3 rounded-2xl px-3.5 py-3 text-left text-[15px] font-semibold ring-2 transition active:translate-y-[2px]",
                      !checked && (selected ? "la-pop bg-quiz-soft shadow-[0_3px_0_var(--color-quiz)] ring-quiz" : "bg-surface shadow-[0_3px_0_var(--color-line)] ring-line hover:ring-line-strong"),
                      checked && isRight && "la-pop bg-ok-soft shadow-[0_3px_0_var(--color-ok)] ring-ok",
                      checked && selected && !isRight && "bg-danger-soft shadow-[0_3px_0_var(--color-danger)] ring-danger",
                      checked && !selected && !isRight && "bg-surface ring-line opacity-55",
                    )}
                  >
                    <span className={cx(
                      "grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-black",
                      checked && isRight ? "bg-ok text-white" : checked && selected ? "bg-danger text-white" : selected ? "bg-quiz text-white" : "bg-ink/[0.06] text-muted",
                    )}>
                      {checked && isRight ? <Icon name="check" className="h-3.5 w-3.5" strokeWidth={2.6} /> : "ABCD"[oi]}
                    </span>
                    {option}
                  </button>
                );
              })}
            </div>
            {checked && (
              <p className="la-rise mt-2.5 text-sm leading-relaxed text-muted">{q.explanation}<SourceRef id={q.source_id} sources={output.sources} /></p>
            )}
          </li>
        ))}
      </ol>
      {checked && (
        <div className="la-rise relative mt-6 flex items-center gap-4 rounded-3xl bg-linear-to-br from-quiz-soft to-surface px-4 py-3 ring-1 ring-quiz/15">
          {score / questions.length >= 0.7 && <Confetti />}
          <Mascot size={64} mood={score / questions.length >= 0.7 ? "happy" : "unsure"} follow={false} className="shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-lg font-black text-ink">
              {score === questions.length ? "Perfect score!" : score / questions.length >= 0.7 ? "Nice work!" : "Good try. Let's review these."}
            </p>
            <div className="mt-1.5 flex items-center gap-3">
              <div className="h-3 flex-1 overflow-hidden rounded-full bg-[#081a33] ring-1 ring-quiz/40">
                <div className="la-fill h-full rounded-full bg-linear-to-r from-quiz to-[#b18cff]" style={{ width: `${Math.max(4, (score / questions.length) * 100)}%` }} />
              </div>
              <span className="text-lg font-black text-quiz tabular-nums">{score}/{questions.length}</span>
            </div>
          </div>
          <Button variant="secondary" onClick={() => { setChosen({}); setChecked(false); }}><Icon name="refresh" strokeWidth={2.4} />Retry</Button>
        </div>
      )}
      {!checked && (
        <div className="mt-6 flex items-center gap-3">
          <Button onClick={() => {
            setChecked(true);
            play(score / questions.length >= 0.7 ? "success" : "wrong");
            recordActivity((log) => {
              const best = log.bestQuiz ? Number(log.bestQuiz.split("/")[0]) / Number(log.bestQuiz.split("/")[1]) : -1;
              return { quizzes: log.quizzes + 1, bestQuiz: score / questions.length > best ? `${score}/${questions.length}` : log.bestQuiz };
            });
          }} disabled={answered === 0} className="border-quiz bg-quiz-deep">Check answers</Button>
          <span className="text-sm font-semibold text-muted">{answered} of {questions.length} answered</span>
        </div>
      )}
      <ToolMeta output={output} />
    </div>
  );
}

function FlipCard({ card, index, sources }: { card: Flashcard; index: number; sources: Record<string, Chunk> }) {
  const [flipped, setFlipped] = useState(false);
  const face = "flip-face flex flex-col rounded-3xl p-5 ring-1";
  return (
    <li>
      <button type="button" onClick={() => { play("flip"); setFlipped((f) => !f); }} className={cx("flip block h-48 w-full text-left", flipped && "is-flipped")}
        aria-label={flipped ? `Card ${index + 1}: show question` : `Card ${index + 1}: show answer`}>
        <span className="flip-inner block">
          <span className={cx(face, "bg-surface shadow-[4px_4px_0_#050d1c] ring-2 ring-line-strong")}>
            <span className="text-xs font-black tracking-wide text-cards uppercase">Card {index + 1}</span>
            <span className="mt-2 flex-1 text-[18px] leading-snug font-extrabold text-ink">{card.front}</span>
            <span className="flex items-center gap-1 text-xs text-faint"><Icon name="refresh" className="h-3.5 w-3.5" />Tap to reveal</span>
          </span>
          <span className={cx(face, "flip-back bg-cards-deep text-white shadow-[4px_4px_0_#050d1c] ring-2 ring-cards")}>
            <span className="text-xs font-black tracking-wide text-white/80 uppercase">Answer</span>
            <span className="mt-2 flex-1 overflow-auto text-[16px] leading-relaxed font-semibold">{card.back}</span>
          </span>
        </span>
      </button>
      <div className="mt-1.5 px-1"><SourceRef id={card.source_id} sources={sources} /></div>
    </li>
  );
}

export function FlashcardsView({ output }: { output: ToolOutput<{ cards: Flashcard[] }> }) {
  return (
    <div>
      <ul className="grid gap-4 sm:grid-cols-2">
        {output.result.cards.map((card, i) => <FlipCard key={i} card={card} index={i} sources={output.sources} />)}
      </ul>
      <ToolMeta output={output} />
    </div>
  );
}

export function SummaryView({ output }: { output: ToolOutput<Summary> }) {
  const s = output.result;
  return (
    <article>
      <h2 className="text-2xl font-bold">{s.title}</h2>
      <p className="mt-2 text-[15.5px] leading-relaxed text-ink/85">{s.overview}</p>
      <h3 className="mt-6 mb-3 font-semibold">Key points</h3>
      <ul className="space-y-3">
        {s.key_points.map((p, i) => (
          <li key={i} className="flex gap-3">
            <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-summary-soft text-xs font-bold text-summary">{i + 1}</span>
            <span className="leading-relaxed">{p.point}<SourceRef id={p.source_id} sources={output.sources} /></span>
          </li>
        ))}
      </ul>
      {s.key_terms.length > 0 && (
        <>
          <h3 className="mt-6 mb-3 font-semibold">Key terms</h3>
          <dl className="grid gap-2 sm:grid-cols-2">
            {s.key_terms.map((t) => (
              <div key={t.term} className="rounded-xl bg-canvas px-3.5 py-2.5 ring-1 ring-line">
                <dt className="font-semibold">{t.term}</dt>
                <dd className="text-sm text-muted">{t.definition}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <ToolMeta output={output} />
    </article>
  );
}

export function ExplanationView({ output }: { output: ToolOutput<Explanation> }) {
  const e = output.result;
  return (
    <article>
      <h2 className="text-2xl font-bold">{e.concept}</h2>
      {e.insufficient_evidence && <p className="mt-1 text-sm text-warn">The course materials cover this only partly.</p>}
      <p className="mt-3 text-[15.5px] leading-relaxed text-ink/85">{e.explanation}</p>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl bg-brand-tint p-4 ring-1 ring-brand/15">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-brand-strong"><Icon name="target" />Example</p>
          <p className="mt-1.5 text-sm leading-relaxed">{e.example}</p>
        </div>
        <div className="rounded-xl bg-explain-soft p-4 ring-1 ring-explain/15">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-explain"><Icon name="alert" />Common mistake</p>
          <p className="mt-1.5 text-sm leading-relaxed">{e.common_misconception}</p>
        </div>
      </div>
      <p className="mt-4 text-sm text-muted">Sources:{e.source_ids.map((id) => <SourceRef key={id} id={id} sources={output.sources} />)}</p>
      <ToolMeta output={output} />
    </article>
  );
}
