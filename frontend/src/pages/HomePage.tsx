import { useState } from "react";
import { DemoBanner, go, PAGES, SettingsControls, useApp, type PageId } from "../App";
import { HeroTitle } from "../components/Logo";
import { SurfaceScene } from "../components/Scene";
import { cx, Icon, Notice } from "../components/ui";
import { getPrefs, useDiveLog } from "../prefs";
import { play } from "../sound";

// The surface: where every study session starts before diving into a course.
export default function HomePage({ loadError }: { loadError: string | null }) {
  const { courses, course, selectCourse, provider } = useApp();
  const log = useDiveLog();
  const [sinking, setSinking] = useState(false);
  const [menu, setMenu] = useState(false);
  const [howTo, setHowTo] = useState(false);

  const index = courses.findIndex((c) => c.id === course?.id);
  const cycle = (step: number) => {
    if (!courses.length) return;
    play("click");
    selectCourse(courses[(index + step + courses.length) % courses.length].id);
  };

  const dive = (page: PageId) => {
    play("dive");
    const calm = getPrefs().calm || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setSinking(true);
    window.setTimeout(() => go(page), calm ? 0 : 750);
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#071225]">
      <DemoBanner />
      <div className={cx("relative", sinking && "sinking")}>
        <SurfaceScene className="h-[62vh] min-h-[440px]">
          <div className="flex items-start justify-between p-4 sm:p-5">
            <div className="relative">
              <button type="button" onClick={() => { play("click"); setMenu((m) => !m); }} aria-expanded={menu} aria-label="Menu"
                className="grid h-12 w-14 place-items-center border-3 border-[#0a1830] bg-[#24486f] text-white shadow-[3px_3px_0_#050d1c] hover:bg-[#2a5f96] active:translate-x-[3px] active:translate-y-[3px] active:shadow-none">
                <svg viewBox="0 0 16 16" className="h-6 w-6" shapeRendering="crispEdges" aria-hidden>
                  <rect x="2" y="3" width="12" height="2" fill="currentColor" /><rect x="2" y="7" width="12" height="2" fill="currentColor" /><rect x="2" y="11" width="12" height="2" fill="currentColor" />
                </svg>
              </button>
              {menu && (
                <nav aria-label="Main" className="la-rise absolute top-14 left-0 z-50 w-56 border-3 border-cyan bg-night p-2 shadow-[5px_5px_0_#050d1c]">
                  {PAGES.map((p) => (
                    <button key={p.id} type="button" onClick={() => dive(p.id)}
                      className="font-pixel flex w-full items-center justify-between px-3 py-2.5 text-left text-[12px] text-ink uppercase hover:bg-cyan hover:text-night">
                      <span className="flex items-center gap-2"><Icon name={p.icon} className="h-4 w-4" strokeWidth={2.4} />{p.label}</span>
                      <span className="text-[10px] opacity-70">{p.depth}m</span>
                    </button>
                  ))}
                </nav>
              )}
            </div>
            <SettingsControls />
          </div>

          <div className="mx-auto mt-2 max-w-3xl px-4 text-center sm:mt-6">
            <HeroTitle />
            <p className="font-pixel mt-5 text-[clamp(14px,2.4vw,22px)] tracking-[0.5em] text-[#1d4f86] uppercase">Dive into your course</p>
            <p className="font-pixel mx-auto mt-5 max-w-xl text-[clamp(11px,1.6vw,15px)] leading-relaxed tracking-[0.12em] text-[#2a4d78] uppercase">
              Cited answers · practice quizzes · every quote checked against your readings
            </p>
          </div>
        </SurfaceScene>

        <div className="relative px-4 pt-6 pb-8 sm:px-8" style={{ background: "linear-gradient(180deg, #1b5f9c 0, #123d6b 40px, #0b2443 140px, #071225 100%)" }}>
          <div className="mx-auto max-w-3xl space-y-5">
            {loadError && <Notice tone="danger" title="The app could not load">{loadError}</Notice>}

            <button type="button" onClick={() => { play("click"); setHowTo((h) => !h); }} aria-expanded={howTo}
              className="font-pixel flex items-center gap-2 text-[12px] tracking-[0.2em] text-sky uppercase hover:text-white">
              <span className={cx("inline-block transition", howTo && "rotate-90")}>▸</span> How it works
            </button>
            {howTo && (
              <ol className="la-rise grid gap-3 sm:grid-cols-3">
                {[
                  ["Pick a course", "Every answer comes only from that course's readings."],
                  ["Ask or practice", "Ask questions, or ask Pip for a quiz, flashcards or a summary."],
                  ["Check the source", "Click any numbered reference to see the exact sentence it came from."],
                ].map(([title, text], i) => (
                  <li key={title} className="border-2 border-line-strong bg-night/60 p-3">
                    <p className="font-pixel text-[12px] text-cyan uppercase">{i + 1}. {title}</p>
                    <p className="mt-1 text-[13px] text-muted">{text}</p>
                  </li>
                ))}
              </ol>
            )}

            <div className="relative border-3 border-cyan bg-night/85 p-4 shadow-[5px_5px_0_#050d1c]">
              <span className="font-pixel absolute -top-3.5 left-4 border-2 border-cyan bg-night px-2 text-[11px] tracking-[0.2em] text-cyan uppercase">Course</span>
              <div className="flex items-center gap-3">
                <button type="button" onClick={() => cycle(-1)} aria-label="Previous course" className="font-pixel grid h-10 w-10 shrink-0 place-items-center border-2 border-line-strong text-cyan hover:border-cyan hover:bg-cyan hover:text-night">◀</button>
                <div className="min-w-0 flex-1 text-center">
                  <p className="font-pixel text-[clamp(20px,4vw,30px)] tracking-[0.18em] text-white uppercase">{course?.code ?? "No course"}</p>
                  <p className="truncate text-[13px] text-muted">{course ? `${course.title} · ${course.document_count} readings · ${course.chunk_count} passages` : "Add one in the library"}</p>
                </div>
                <button type="button" onClick={() => cycle(1)} aria-label="Next course" className="font-pixel grid h-10 w-10 shrink-0 place-items-center border-2 border-line-strong text-cyan hover:border-cyan hover:bg-cyan hover:text-night">▶</button>
              </div>
            </div>

            <button type="button" onClick={() => { localStorage.setItem("scope", "course"); dive("ask"); }} disabled={!course}
              className="press w-full bg-night/90 py-6 text-[clamp(18px,3.6vw,30px)] tracking-[0.3em] text-white uppercase disabled:opacity-60">
              ▼ Begin dive ▼
            </button>

            <button type="button" onClick={() => { localStorage.setItem("scope", "general"); dive("ask"); }}
              className="press w-full border-pink bg-night/90 py-3.5 text-[clamp(12px,2vw,16px)] tracking-[0.25em] text-white uppercase">
              ◆ Or ask about any topic ◆
            </button>

            <div className="grid grid-cols-3 gap-3">
              {PAGES.filter((p) => p.id !== "ask").map((p) => (
                <button key={p.id} type="button" onClick={() => dive(p.id)}
                  className="font-pixel flex items-center justify-center gap-2 border-2 border-line-strong bg-night/70 px-2 py-3 text-[11px] tracking-[0.18em] text-muted uppercase transition hover:border-cyan hover:text-white">
                  <Icon name={p.icon} className="hidden h-4 w-4 sm:block" strokeWidth={2.4} />{p.label}
                </button>
              ))}
            </div>

            <div className="font-pixel flex flex-wrap items-center justify-between gap-2 border-t-2 border-line pt-4 text-[11px] tracking-[0.18em] text-faint uppercase">
              <span>Dive log</span>
              <span className="flex flex-wrap gap-x-4 gap-y-1">
                <span><span className="text-ink">{log.asked}</span> questions</span>
                <span><span className="text-ok">{log.verified}</span> verified</span>
                <span><span className="text-quiz">{log.quizzes}</span> quizzes</span>
                {log.bestQuiz && <span>best <span className="text-amber">{log.bestQuiz}</span></span>}
              </span>
              <span className="text-faint">{provider ? provider.label.replace(/ \(.*\)$/, "") : ""}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
