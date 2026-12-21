import { useEffect, useState, type FormEvent } from "react";
import { api, type Scope, type Difficulty, type DocumentInfo, type Explanation, type Flashcard, type Quiz, type Summary, type ToolName, type ToolOutput } from "../api";
import { useApp } from "../App";
import { Mascot } from "../components/Mascot";
import { ModelSetup } from "../components/ModelSetup";
import { ExplanationView, FlashcardsView, QuizView, SummaryView, TOOL_STYLE } from "../components/ToolViews";
import { Button, Card, cx, Field, Icon, inputClass, Notice, PageHeader, Segmented, Thinking } from "../components/ui";

type Tool = "quiz" | "flashcards" | "summary" | "explain";

const TOOLS: { value: Tool; name: ToolName; blurb: string }[] = [
  { value: "quiz", name: "generate_practice_quiz", blurb: "Multiple choice at your level, with explanations" },
  { value: "flashcards", name: "make_flashcards", blurb: "Flip cards for terms and facts" },
  { value: "summary", name: "summarize_material", blurb: "Key points and terms from a reading" },
  { value: "explain", name: "explain_concept", blurb: "A concept in plain words, with an example" },
];

type Output =
  | { tool: "quiz"; data: ToolOutput<Quiz> }
  | { tool: "flashcards"; data: ToolOutput<{ cards: Flashcard[] }> }
  | { tool: "summary"; data: ToolOutput<Summary> }
  | { tool: "explain"; data: ToolOutput<Explanation> };

export default function StudyPage() {
  const { course, provider } = useApp();
  const [scope, setScope] = useState<Scope>(() => (localStorage.getItem("scope") === "general" ? "general" : "course"));
  const [tool, setTool] = useState<Tool>("quiz");
  const [topic, setTopic] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [count, setCount] = useState(5);
  const [documentId, setDocumentId] = useState<number | "">("");
  const [documents, setDocuments] = useState<DocumentInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [output, setOutput] = useState<Output | null>(null);

  useEffect(() => {
    setOutput(null);
    setDocumentId("");
    if (course) api.documents(course.id).then(setDocuments).catch(() => setDocuments([]));
  }, [course]);

  const canGenerate = Boolean(provider?.generates_study_tools && provider.available);
  const general = scope === "general";
  const current = TOOLS.find((t) => t.value === tool)!;
  const style = TOOL_STYLE[current.name];

  async function generate(e: FormEvent) {
    e.preventDefault();
    if (!provider || (!general && !course)) return;
    setLoading(true);
    setError(null);
    setOutput(null);
    const body = {
      course_id: general ? null : course!.id, scope, provider: provider.name, topic: topic.trim() || null, difficulty, count,
      document_id: general || documentId === "" ? null : documentId,
    };
    try {
      if (tool === "quiz") setOutput({ tool, data: await api.tool<Quiz>("quiz", body) });
      if (tool === "flashcards") setOutput({ tool, data: await api.tool<{ cards: Flashcard[] }>("flashcards", body) });
      if (tool === "summary") setOutput({ tool, data: await api.tool<Summary>("summary", body) });
      if (tool === "explain") setOutput({ tool, data: await api.tool<Explanation>("explain", body) });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  const needsTopic = tool === "explain" || general;

  return (
    <>
      <PageHeader
        title="Study tools"
        description={general
          ? "Make quizzes, flashcards, summaries and explanations on any topic, from Pip's general knowledge."
          : `Turn ${course?.code ?? "your course"} readings into practice. Every question and card links back to the passage it came from.`}
        actions={<Segmented label="Source" value={scope} onChange={(next) => { setScope(next); localStorage.setItem("scope", next); setOutput(null); setError(null); }}
          options={[{ value: "course", label: "Course readings", icon: "book" }, { value: "general", label: "Any topic", icon: "search" }]} />}
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4" role="radiogroup" aria-label="Study tool">
        {TOOLS.map((t) => {
          const s = TOOL_STYLE[t.name];
          const active = t.value === tool;
          return (
            <button
              key={t.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => { setTool(t.value); setOutput(null); setError(null); }}
              className={cx(
                "flex flex-col items-start rounded-3xl bg-surface p-4 text-left ring-2 transition active:translate-y-[3px]",
                active ? "la-pop shadow-[0_4px_0_currentColor] ring-current " + s.accent : "lift shadow-[0_4px_0_var(--color-line)] ring-line hover:ring-line-strong",
              )}
            >
              <span className={cx("clay la-wiggle grid h-11 w-11 place-items-center rounded-2xl", s.tile)}><Icon name={s.icon} className="h-5 w-5" strokeWidth={2.2} /></span>
              <span className="mt-3 block text-[16px] font-black text-ink">{s.label}</span>
              <span className="mt-0.5 block text-[13px] leading-snug font-semibold text-muted">{t.blurb}</span>
            </button>
          );
        })}
      </div>

      {!canGenerate && <div className="mb-6"><ModelSetup /></div>}

      <div className="grid gap-6 lg:grid-cols-[290px_1fr]">
        <Card className="h-fit p-5">
          <form onSubmit={generate} className="space-y-4">
            <Field label={tool === "explain" ? "Concept" : "Topic"} hint={needsTopic ? (general ? "Any subject: volcanoes, the Cold War, Python loops…" : undefined) : "Optional. Leave empty to cover the whole course."}>
              <input className={inputClass} value={topic} maxLength={300} required={needsTopic} onChange={(e) => setTopic(e.target.value)}
                placeholder={general ? (tool === "explain" ? "e.g. inflation" : "e.g. the solar system") : tool === "explain" ? "e.g. load factor" : "e.g. heaps"} />
            </Field>

            {tool === "summary" && !general && (
              <Field label="Reading">
                <select className={inputClass} value={documentId} onChange={(e) => setDocumentId(e.target.value ? Number(e.target.value) : "")}>
                  <option value="">Whole course</option>
                  {documents.map((d) => <option key={d.id} value={d.id}>{d.filename}</option>)}
                </select>
              </Field>
            )}

            {tool === "quiz" && (
              <Field label="Difficulty">
                <Segmented label="Difficulty" value={difficulty} onChange={setDifficulty}
                  options={[{ value: "easy", label: "Easy" }, { value: "medium", label: "Medium" }, { value: "hard", label: "Hard" }]} />
              </Field>
            )}

            {(tool === "quiz" || tool === "flashcards") && (
              <Field label={tool === "quiz" ? "Questions" : "Cards"}>
                <div className="flex items-center gap-3">
                  <input type="range" min={1} max={15} value={count} onChange={(e) => setCount(Number(e.target.value))} className="flex-1 accent-brand" aria-label="How many" />
                  <span className="w-6 text-right font-semibold tabular-nums">{count}</span>
                </div>
              </Field>
            )}

            <Button type="submit" className="w-full" disabled={loading || !canGenerate || (!general && !course)}>
              <Icon name={style.icon} />{loading ? "Generating…" : `Create ${style.label.toLowerCase()}`}
            </Button>
          </form>
        </Card>

        <section aria-live="polite" className="min-w-0">
          {loading && <Card className="p-6"><Thinking label="Reading the course materials and writing" /></Card>}
          {error && <Notice tone="danger" title="Could not generate">{error}</Notice>}
          {!loading && !error && !output && (
            <Card className="flex h-full min-h-60 flex-col items-center justify-center p-8 text-center">
              <Mascot size={96} mood="idle" />
              <p className="mt-2 text-lg font-black">Your {style.label.toLowerCase()} will appear here</p>
              <p className="mt-1 max-w-sm text-sm text-muted">Pick a topic and press Create. {general ? "Made from Pip's general knowledge and labelled as such." : `Everything is generated from the ${course?.code ?? "course"} readings only.`}</p>
            </Card>
          )}
          {output && (
            <Card className="la-rise p-6">
              {output.tool === "quiz" && <QuizView output={output.data} />}
              {output.tool === "flashcards" && <FlashcardsView output={output.data} />}
              {output.tool === "summary" && <SummaryView output={output.data} />}
              {output.tool === "explain" && <ExplanationView output={output.data} />}
            </Card>
          )}
        </section>
      </div>
    </>
  );
}
