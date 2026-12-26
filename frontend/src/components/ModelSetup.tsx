import { useState } from "react";
import { useApp } from "../App";
import { play } from "../sound";
import { Button, cx, Icon } from "./ui";

function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 border-2 border-line-strong bg-[#050d1c] px-3 py-2">
      <code className="min-w-0 flex-1 overflow-x-auto font-mono text-[13px] whitespace-nowrap text-cyan">{text}</code>
      <button
        type="button"
        onClick={() => { navigator.clipboard?.writeText(text); setCopied(true); play("click"); setTimeout(() => setCopied(false), 1500); }}
        className="font-pixel shrink-0 border-2 border-line-strong px-2 py-0.5 text-[10px] text-muted uppercase hover:border-cyan hover:text-white"
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

// Shown wherever a feature needs a language model and none is running yet.
export function ModelSetup({ compact = false }: { compact?: boolean }) {
  const { providers, refreshProviders, selectProvider, demo, repoUrl } = useApp();
  const [checking, setChecking] = useState(false);
  const ready = providers.find((p) => p.available && p.generates_study_tools);
  const ollama = providers.find((p) => p.name === "ollama");

  if (demo) {
    return (
      <div className="border-3 border-pink/70 bg-[#2a0f22] p-4 text-sm shadow-[4px_4px_0_#050d1c]">
        <p className="font-pixel text-[13px] text-pink uppercase">Off in the public demo</p>
        <p className="mt-1 text-[#ffd0e0]">
          This feature uses a language model, which this free demo doesn't run. On a laptop, LearnAssist runs it locally with Ollama:
          any-topic answers, quizzes, flashcards and explanations. Try asking about the sample courses here instead.
        </p>
        {repoUrl && <a href={repoUrl} target="_blank" rel="noreferrer" className="font-pixel mt-3 inline-block text-[11px] text-cyan uppercase underline">See the code and setup on GitHub ↗</a>}
      </div>
    );
  }

  if (ready) {
    return (
      <div className="flex flex-wrap items-center gap-3 border-2 border-ok/60 bg-ok-soft px-4 py-3 text-sm">
        <Icon name="checkCircle" className="h-5 w-5 text-ok" />
        <span className="flex-1">{ready.label} is running{ready.model ? ` (${ready.model})` : ""}.</span>
        <Button onClick={() => selectProvider(ready.name)}>Use it</Button>
      </div>
    );
  }

  return (
    <div className="border-3 border-amber/70 bg-[#1a1708] p-4 text-sm shadow-[4px_4px_0_#050d1c]">
      <p className="font-pixel text-[13px] text-amber uppercase">Pip needs a brain for this</p>
      <p className="mt-1 text-muted">
        Quizzes, flashcards and questions on any topic need a language model. The free option runs on your own computer with Ollama.
        LearnAssist checks every few seconds, so you don't need to restart anything.
      </p>
      {!compact && (
        <ol className="mt-3 space-y-2.5">
          <li>
            <p className="mb-1 text-ink"><span className="font-pixel text-cyan">1.</span> Install Ollama (once)</p>
            <Command text="brew install ollama" />
          </li>
          <li>
            <p className="mb-1 text-ink"><span className="font-pixel text-cyan">2.</span> Start it, and leave this running</p>
            <Command text="ollama serve" />
          </li>
          <li>
            <p className="mb-1 text-ink"><span className="font-pixel text-cyan">3.</span> In a second terminal, download the model (about 2 GB, once)</p>
            <Command text={`ollama pull ${ollama?.model ?? "llama3.2"}`} />
          </li>
        </ol>
      )}
      <p className="mt-3 text-[13px] text-faint">
        Or use the Anthropic API: add <code className="text-cyan">ANTHROPIC_API_KEY=…</code> to the <code className="text-cyan">.env</code> file in the project folder.
      </p>
      <div className="mt-3 flex items-center gap-3">
        <Button variant="secondary" disabled={checking} onClick={async () => { setChecking(true); await refreshProviders(); setChecking(false); }}>
          <Icon name="refresh" className={cx("h-4 w-4", checking && "la-bob")} /><span className="whitespace-nowrap">{checking ? "Checking" : "Check again"}</span>
        </Button>
        <span className="text-xs text-faint">{ollama?.note}</span>
      </div>
    </div>
  );
}
