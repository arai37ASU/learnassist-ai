import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { api, type AgentResponse, type Answer, type Explanation, type Flashcard, type Quiz, type Scope, type Summary, type ToolName, type ToolOutput } from "../api";
import { useApp } from "../App";
import { recordActivity } from "../prefs";
import { play } from "../sound";
import { AnswerView } from "../components/Citations";
import { Mascot, type Mood } from "../components/Mascot";
import { ModelSetup } from "../components/ModelSetup";
import { ExplanationView, FlashcardsView, QuizView, SummaryView, TOOL_STYLE } from "../components/ToolViews";
import { Button, cx, Icon, Notice, Segmented, Thinking, type IconName } from "../components/ui";

type Mode = "ask" | "agent";

interface Turn {
  id: number;
  mode: Mode;
  scope: Scope;
  prompt: string;
  answer?: Answer;
  agent?: AgentResponse;
  error?: string;
  pending: boolean;
}

interface Starter {
  text: string;
  mode: Mode;
  icon: IconName;
  kind: string;
}

const KIND_TILE: Record<string, string> = {
  search: "bg-brand-soft text-brand",
  route: "bg-coral-soft text-coral",
  quiz: "bg-quiz-soft text-quiz",
  cards: "bg-cards-soft text-cards",
  bulb: "bg-amber-soft text-amber",
  summary: "bg-brand-soft text-brand",
};

const STARTERS: Record<string, Starter[]> = {
  DSA101: [
    { text: "What load factor makes the chained hash table resize?", mode: "ask", icon: "search", kind: "Look something up" },
    { text: "Which algorithm should I use with negative edge weights?", mode: "ask", icon: "route", kind: "Compare approaches" },
    { text: "Quiz me on heaps", mode: "agent", icon: "quiz", kind: "Practice" },
    { text: "Explain why linear probing causes clustering", mode: "agent", icon: "bulb", kind: "Understand a concept" },
  ],
  ML201: [
    { text: "Why can accuracy be misleading?", mode: "ask", icon: "search", kind: "Look something up" },
    { text: "What is the difference between L1 and L2 regularization?", mode: "ask", icon: "route", kind: "Compare approaches" },
    { text: "Make flashcards for model evaluation", mode: "agent", icon: "cards", kind: "Memorize" },
    { text: "Explain early stopping", mode: "agent", icon: "bulb", kind: "Understand a concept" },
  ],
};

const COURSE_FALLBACK: Starter[] = [
  { text: "What are the main topics in this course?", mode: "ask", icon: "search", kind: "Get oriented" },
  { text: "Summarize the course materials", mode: "agent", icon: "summary", kind: "Review" },
];

const ANY_TOPIC: Starter[] = [
  { text: "How does photosynthesis work?", mode: "ask", icon: "search", kind: "Science" },
  { text: "Explain recursion like I'm 12", mode: "agent", icon: "bulb", kind: "Understand a concept" },
  { text: "Quiz me on the French Revolution", mode: "agent", icon: "quiz", kind: "History practice" },
  { text: "Make flashcards for basic Spanish greetings", mode: "agent", icon: "cards", kind: "Languages" },
];

export default function AskPage() {
  const { course, provider, providers } = useApp();
  const [mode, setMode] = useState<Mode>("ask");
  const [scope, setScopeState] = useState<Scope>(() => (localStorage.getItem("scope") === "general" ? "general" : "course"));
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);

  const generator = providers.find((p) => p.available && p.generates_study_tools);
  const setScope = (next: Scope) => { setScopeState(next); localStorage.setItem("scope", next); play("click"); };

  useEffect(() => { setTurns([]); }, [course?.id, scope]);
  // Braces matter: scrollIntoView returns a Promise in newer browsers, and an effect must not return one.
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [turns.length]);

  const busy = turns.some((t) => t.pending);
  const canSend = scope === "general" || Boolean(course);

  async function send(text: string, sendMode: Mode = mode, sendScope: Scope = scope) {
    const prompt = text.trim();
    if (!prompt || busy || !provider || (sendScope === "course" && !course)) return;
    const id = nextId.current++;
    setTurns((t) => [...t, { id, mode: sendMode, scope: sendScope, prompt, pending: true }]);
    setInput("");
    play("send");
    const courseId = sendScope === "course" ? course!.id : null;
    try {
      const update: Partial<Turn> = sendMode === "ask"
        ? { answer: await api.ask(prompt, courseId, provider.name, sendScope) }
        : { agent: await api.agent(prompt, courseId, provider.name, sendScope) };
      const answer = update.answer ?? (update.agent?.output && "status" in update.agent.output ? (update.agent.output as Answer) : null);
      const good = answer ? answer.status === "answered" || answer.status === "general" : Boolean(update.agent?.output);
      play(good ? "success" : "unsure");
      if (answer) recordActivity((log) => ({ asked: log.asked + 1, verified: log.verified + (answer.status === "answered" ? 1 : 0) }));
      setTurns((t) => t.map((turn) => (turn.id === id ? { ...turn, ...update, pending: false } : turn)));
    } catch (e) {
      play("wrong");
      setTurns((t) => t.map((turn) => (turn.id === id ? { ...turn, error: (e as Error).message, pending: false } : turn)));
    }
  }

  const onSubmit = (e: FormEvent) => { e.preventDefault(); send(input); };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); }
  };

  const starters = scope === "general" ? ANY_TOPIC : (STARTERS[course?.code ?? ""] ?? COURSE_FALLBACK);
  const general = scope === "general";

  return (
    <div className="flex min-h-[calc(100vh-5rem)] flex-col">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="chroma text-[24px] uppercase">{general ? "Any topic" : course ? course.title : "Ask"}</h1>
          <p className="text-sm font-semibold text-muted">
            {general
              ? "Ask about anything. Answers come from Pip's general knowledge and are labelled as not checked against readings."
              : course ? `${course.code} · answers come only from this course's readings, with checked citations` : "Add a course in the library to begin"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Segmented label="Source" value={scope} onChange={setScope}
            options={[{ value: "course", label: "Course readings", icon: "book" }, { value: "general", label: "Any topic", icon: "search" }]} />
          <Segmented label="Mode" value={mode} onChange={(m) => { setMode(m); play("click"); }}
            options={[{ value: "ask", label: "Ask", icon: "chat" }, { value: "agent", label: "Study agent", icon: "route" }]} />
        </div>
      </div>

      <div className="flex-1">
        {turns.length === 0 ? (
          <div className="la-rise mx-auto max-w-2xl pt-4 pb-10 text-center sm:pt-8">
            <div className="relative mx-auto w-fit">
              <Mascot size={140} mood="idle" />
              <span className="la-pop absolute -top-2 left-[112px] bg-surface px-3.5 py-2 text-sm font-extrabold whitespace-nowrap text-ink shadow-[var(--shadow-lift)]">
                {general ? "Ask me anything!" : "Hi, I'm Pip!"}
              </span>
            </div>
            <h2 className="mt-4 text-[30px] leading-tight">
              {general ? "What do you want to learn today?" : `What are we studying${course ? ` in ${course.code}` : ""} today?`}
            </h2>
            <p className="mx-auto mt-2 max-w-lg font-medium text-muted">
              {general
                ? "Type any subject or question. Ask a question, or switch to Study agent for a quiz, flashcards or an explanation on any topic."
                : mode === "ask"
                  ? "Ask anything about the readings. Every answer links to the passage it came from, and quotes are checked before you see them."
                  : "Ask for a quiz, flashcards, a summary or an explanation. The agent picks the right tool and tells you why."}
            </p>
            {general && !generator && <div className="mt-6 text-left"><ModelSetup /></div>}
            <div className="mt-8 grid gap-3 text-left sm:grid-cols-2">
              {starters.map((s) => (
                <button
                  key={s.text}
                  type="button"
                  onClick={() => { setMode(s.mode); send(s.text, s.mode); }}
                  className="lift group flex items-start gap-3 bg-surface p-4 text-left shadow-[var(--shadow-card)] active:scale-[0.98]"
                >
                  <span className={cx("clay grid h-11 w-11 shrink-0 place-items-center", KIND_TILE[s.icon])}>
                    <Icon name={s.icon} className="h-5 w-5" strokeWidth={2.2} />
                  </span>
                  <span>
                    <span className="block text-xs font-extrabold tracking-wide text-faint uppercase">{s.kind}</span>
                    <span className="mt-0.5 block text-[15px] leading-snug font-bold text-ink group-hover:text-brand-strong">{s.text}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ol className="space-y-7 pb-4">
            {turns.map((turn) => (
              <TurnView key={turn.id} turn={turn}
                onAskGeneral={generator && turn.scope === "course" ? () => send(turn.prompt, "ask", "general") : undefined} />
            ))}
          </ol>
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={onSubmit} className="sticky bottom-0 bg-linear-to-t from-canvas from-70% to-canvas/0 pt-6 pb-5">
        <div className="flex items-end gap-2 bg-surface p-2 pl-5 shadow-[var(--shadow-lift)] ring-2 ring-line transition focus-within:ring-cyan">
          <label htmlFor="question" className="sr-only">Your question</label>
          <textarea
            id="question"
            rows={1}
            maxLength={2000}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKey}
            placeholder={general
              ? (mode === "ask" ? "Ask about any topic…" : "Try “quiz me on volcanoes” or “explain inflation”…")
              : (mode === "ask" ? `Ask about ${course?.code ?? "your course"}…` : "Try “quiz me on heaps, hard” or “explain dropout”…")}
            className="max-h-40 min-h-[44px] flex-1 resize-none bg-transparent py-2.5 text-[15.5px] font-medium focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !input.trim() || !canSend}
            aria-label="Send"
            className="press grid h-11 w-11 shrink-0 place-items-center bg-brand-deep text-white"
          >
            <Icon name="send" className="h-[18px] w-[18px]" strokeWidth={2.2} />
          </button>
        </div>
        <p className="mt-2.5 text-center text-xs font-semibold text-faint">
          {general ? "Any topic" : "Course readings"} · {mode === "ask" ? "Ask" : "Study agent"} · {provider?.label.replace(/ \(.*\)$/, "") ?? "…"}
        </p>
      </form>
    </div>
  );
}

function moodFor(turn: Turn): Mood {
  if (turn.pending) return "thinking";
  if (turn.error) return "unsure";
  const answer = turn.answer ?? (turn.agent?.output && "status" in turn.agent.output ? (turn.agent.output as Answer) : null);
  if (turn.agent?.error) return "unsure";
  if (answer) {
    if (answer.status === "general") return answer.confidence === "low" ? "unsure" : "happy";
    return answer.status === "answered" ? "happy" : "unsure";
  }
  return turn.agent?.output ? "happy" : "idle";
}

function TurnView({ turn, onAskGeneral }: { turn: Turn; onAskGeneral?: () => void }) {
  const answer = turn.answer ?? (turn.agent?.output && "status" in turn.agent.output ? (turn.agent.output as Answer) : null);
  const needsModel = /language model|Ollama|API key/i.test(turn.error ?? turn.agent?.error ?? "");
  return (
    <li className="space-y-4">
      <div className="la-rise flex justify-end">
        <p className="max-w-[80%] border-2 border-cyan bg-brand-deep px-4 py-2.5 text-[14.5px] text-white shadow-[4px_4px_0_#050d1c]">{turn.prompt}</p>
      </div>
      <div className="la-rise flex items-start gap-3">
        <Mascot size={46} mood={moodFor(turn)} follow={false} className="shrink-0" key={moodFor(turn)} />
        <div className="min-w-0 flex-1 space-y-4 bg-surface px-5 py-4 shadow-[var(--shadow-card)]">
          {turn.pending && <Thinking label={turn.scope === "general" ? "Pip is thinking" : turn.mode === "ask" ? "Pip is reading the course materials" : "Pip is picking the right tool"} />}
          {turn.error && (needsModel ? <ModelSetup /> : <Notice tone="danger" title="Something went wrong">{turn.error}</Notice>)}
          {turn.answer && <AnswerView answer={turn.answer} />}
          {turn.agent && <AgentView response={turn.agent} />}
          {answer?.status === "insufficient_evidence" && onAskGeneral && (
            <div className="flex flex-wrap items-center gap-3 border-t-2 border-line pt-3">
              <span className="text-sm text-muted">Not in your readings. Want Pip's general explanation instead?</span>
              <Button variant="secondary" onClick={onAskGeneral}><Icon name="bulb" />Ask Pip anyway</Button>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

function AgentView({ response }: { response: AgentResponse }) {
  const { decision, output, error } = response;
  const style = TOOL_STYLE[decision.tool as ToolName];
  const needsModel = /language model|Ollama|API key/i.test(error ?? "");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line pb-3 text-sm">
        <span className={cx("clay la-pop inline-flex items-center gap-1.5 px-3 py-1 text-xs font-extrabold", style.chip)}>
          <Icon name={style.icon} className="h-3.5 w-3.5" />{style.label}
        </span>
        {decision.topic && decision.tool !== "answer_question" && <span className="text-muted">on <span className="font-medium text-ink">{decision.topic}</span></span>}
        {decision.tool === "generate_practice_quiz" && <span className="text-muted">· {decision.difficulty}</span>}
        <span className="basis-full text-[13px] text-muted">{decision.reason}</span>
      </div>
      {error && (needsModel ? <ModelSetup /> : <Notice title="This tool could not run">{error}</Notice>)}
      {output && decision.tool === "answer_question" && <AnswerView answer={output as Answer} />}
      {output && decision.tool === "generate_practice_quiz" && <QuizView output={output as ToolOutput<Quiz>} />}
      {output && decision.tool === "make_flashcards" && <FlashcardsView output={output as ToolOutput<{ cards: Flashcard[] }>} />}
      {output && decision.tool === "summarize_material" && <SummaryView output={output as ToolOutput<Summary>} />}
      {output && decision.tool === "explain_concept" && <ExplanationView output={output as ToolOutput<Explanation>} />}
    </div>
  );
}
