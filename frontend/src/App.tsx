import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api, type Course, type ProviderInfo } from "./api";
import { Logo } from "./components/Logo";
import { Bubbles } from "./components/Scene";
import { cx, Icon, Notice, type IconName } from "./components/ui";
import AskPage from "./pages/AskPage";
import EvaluationPage from "./pages/EvaluationPage";
import HomePage from "./pages/HomePage";
import LibraryPage from "./pages/LibraryPage";
import StudyPage from "./pages/StudyPage";
import { setPref, usePrefs } from "./prefs";
import { play } from "./sound";

interface AppState {
  courses: Course[];
  course: Course | null;
  selectCourse: (id: number) => void;
  refreshCourses: () => Promise<void>;
  providers: ProviderInfo[];
  provider: ProviderInfo | null;
  selectProvider: (name: string) => void;
  refreshProviders: () => Promise<void>;
  demo: boolean;
  repoUrl: string | null;
}

const AppContext = createContext<AppState | null>(null);

export function useApp() {
  const state = useContext(AppContext);
  if (!state) throw new Error("useApp must be used inside App");
  return state;
}

export type PageId = "home" | "ask" | "study" | "library" | "evaluation";

export const PAGES: { id: Exclude<PageId, "home">; label: string; icon: IconName; depth: number }[] = [
  { id: "ask", label: "Ask", icon: "chat", depth: 40 },
  { id: "study", label: "Study", icon: "tools", depth: 120 },
  { id: "library", label: "Library", icon: "library", depth: 200 },
  { id: "evaluation", label: "Evaluation", icon: "chart", depth: 320 },
];

function currentPage(): PageId {
  const id = window.location.hash.replace("#/", "");
  return PAGES.some((p) => p.id === id) ? (id as PageId) : "home";
}

export function go(page: PageId) {
  window.location.hash = page === "home" ? "#/" : `#/${page}`;
}

export default function App() {
  const [page, setPage] = useState<PageId>(currentPage);
  const [courses, setCourses] = useState<Course[]>([]);
  const [courseId, setCourseId] = useState<number | null>(() => Number(localStorage.getItem("course")) || null);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [providerName, setProviderName] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [config, setConfig] = useState<{ demo: boolean; repo_url: string | null }>({ demo: false, repo_url: null });
  useEffect(() => { api.config().then(setConfig).catch(() => {}); }, []);

  useEffect(() => {
    const onHash = () => { setPage(currentPage()); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const refreshCourses = useCallback(async () => {
    const list = await api.courses();
    setCourses(list);
    setCourseId((id) => (list.some((c) => c.id === id) ? id : (list[0]?.id ?? null)));
  }, []);

  // When a model appears (Ollama started, key added), switch to it unless the user picked one already.
  const refreshProviders = useCallback(async () => {
    const p = await api.providers();
    setProviders(p.providers);
    setProviderName((name) => {
      const current = p.providers.find((x) => x.name === name);
      if (!name || !current?.available) return p.providers.find((x) => x.available && x.generates_study_tools)?.name ?? p.default;
      if (name === "extractive") return p.providers.find((x) => x.available && x.generates_study_tools)?.name ?? name;
      return name;
    });
  }, []);

  useEffect(() => {
    Promise.all([refreshCourses(), refreshProviders()]).catch((e: Error) => setLoadError(e.message));
  }, [refreshCourses, refreshProviders]);

  // Keep checking for a model while none is available, so starting Ollama needs no reload.
  const hasModel = providers.some((p) => p.available && p.generates_study_tools);
  useEffect(() => {
    if (hasModel || config.demo) return;
    const id = window.setInterval(() => { refreshProviders().catch(() => {}); }, 6000);
    return () => window.clearInterval(id);
  }, [hasModel, refreshProviders, config.demo]);

  const selectCourse = (id: number) => {
    setCourseId(id);
    localStorage.setItem("course", String(id));
  };

  const state: AppState = {
    courses,
    course: courses.find((c) => c.id === courseId) ?? null,
    selectCourse,
    refreshCourses,
    providers,
    provider: providers.find((p) => p.name === providerName) ?? null,
    selectProvider: setProviderName,
    refreshProviders,
    demo: config.demo,
    repoUrl: config.repo_url,
  };

  return (
    <AppContext.Provider value={state}>
      {page === "home" ? (
        <HomePage loadError={loadError} />
      ) : (
        <div className="relative min-h-screen">
          <DemoBanner />
          <Bubbles />
          <TopBar page={page} />
          <DepthGauge page={page} />
          <main className="relative z-10 px-4 py-7 sm:px-8 lg:pr-40 lg:pl-10">
            <div className="mx-auto max-w-[1040px]">
              {loadError && <div className="mb-6"><Notice tone="danger" title="The app could not load">{loadError}</Notice></div>}
              {page === "ask" && <AskPage />}
              {page === "study" && <StudyPage />}
              {page === "library" && <LibraryPage />}
              {page === "evaluation" && <EvaluationPage />}
            </div>
          </main>
        </div>
      )}
    </AppContext.Provider>
  );
}

// A thin strip that tells visitors they are looking at the read-only public demo.
export function DemoBanner() {
  const { demo, repoUrl } = useApp();
  if (!demo) return null;
  return (
    <div className="font-pixel relative z-50 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b-2 border-pink bg-[#2a0f22] px-4 py-1.5 text-center text-[10.5px] tracking-[0.12em] text-[#ffd0e0] uppercase">
      <span>Public demo · read-only · answers quote the readings, no AI model</span>
      {repoUrl && (
        <a href={repoUrl} target="_blank" rel="noreferrer" className="text-cyan underline decoration-dotted hover:text-white">
          Full version on GitHub ↗
        </a>
      )}
    </div>
  );
}

// Square pixel icon button, used for sound and settings.
export function PixelIconButton({ icon, label, onClick, active, children }: { icon: IconName; label: string; onClick: () => void; active?: boolean; children?: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={() => { play("click"); onClick(); }}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cx("grid h-11 w-11 place-items-center border-3 border-[#0a1830] text-white shadow-[3px_3px_0_#050d1c] transition active:translate-x-[3px] active:translate-y-[3px] active:shadow-none",
        active ? "bg-[#2a5f96]" : "bg-[#24486f] hover:bg-[#2a5f96]")}
    >
      {children ?? <Icon name={icon} className="h-5 w-5" strokeWidth={2.4} />}
    </button>
  );
}

function SoundIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className="h-5 w-5" shapeRendering="crispEdges" aria-hidden>
      <path d="M2 6h3l4-3v10L5 10H2z" fill="currentColor" />
      {on ? <><rect x="11" y="5" width="1" height="6" fill="currentColor" /><rect x="13" y="3" width="1" height="10" fill="currentColor" /></>
        : <><rect x="11" y="6" width="1" height="1" fill="currentColor" /><rect x="12" y="7" width="1" height="2" fill="currentColor" /><rect x="13" y="9" width="1" height="1" fill="currentColor" /><rect x="13" y="6" width="1" height="1" fill="currentColor" /><rect x="11" y="9" width="1" height="1" fill="currentColor" /></>}
    </svg>
  );
}

export function SettingsControls() {
  const prefs = usePrefs();
  const { providers, provider, selectProvider } = useApp();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("keydown", esc); };
  }, [open]);

  const toggles: { key: "sound" | "scanlines" | "calm"; label: string; hint: string }[] = [
    { key: "sound", label: "8-bit sounds", hint: "Blips for clicks, answers and quizzes" },
    { key: "scanlines", label: "CRT scanlines", hint: "Retro screen texture on the sky" },
    { key: "calm", label: "Calm mode", hint: "Stop all animation" },
  ];

  return (
    <div className="relative flex gap-2" ref={box}>
      <PixelIconButton icon="chat" label={prefs.sound ? "Mute sounds" : "Turn on sounds"} active={prefs.sound}
        onClick={() => { setPref("sound", !prefs.sound); if (!prefs.sound) setTimeout(() => play("success"), 30); }}>
        <SoundIcon on={prefs.sound} />
      </PixelIconButton>
      <PixelIconButton icon="tools" label="Settings" active={open} onClick={() => setOpen((o) => !o)}>
        <svg viewBox="0 0 16 16" className="h-5 w-5" shapeRendering="crispEdges" aria-hidden>
          <path fill="currentColor" fillRule="evenodd" d="M7 1h2v2h2v1h1v1h1v2h2v2h-2v2h-1v1h-1v1H9v2H7v-2H5v-1H4v-1H3V9H1V7h2V5h1V4h1V3h2zM7 6v1H6v2h1v1h2V9h1V7H9V6z" />
        </svg>
      </PixelIconButton>
      {open && (
        <div role="dialog" aria-label="Settings" className="la-rise absolute top-14 right-0 z-50 w-72 border-3 border-cyan bg-night p-4 shadow-[5px_5px_0_#050d1c]">
          <p className="font-pixel mb-3 text-[12px] text-cyan uppercase">Settings</p>
          <ul className="space-y-3">
            {toggles.map((t) => (
              <li key={t.key}>
                <label className="flex cursor-pointer items-start justify-between gap-3">
                  <span>
                    <span className="font-pixel block text-[12px] text-ink uppercase">{t.label}</span>
                    <span className="block text-xs text-muted">{t.hint}</span>
                  </span>
                  <input type="checkbox" className="peer sr-only" checked={prefs[t.key]} onChange={(e) => { setPref(t.key, e.target.checked); play("click"); }} />
                  <span aria-hidden className={cx("mt-0.5 flex h-6 w-11 shrink-0 items-center border-2 p-0.5 peer-focus-visible:outline-2 peer-focus-visible:outline-cyan", prefs[t.key] ? "justify-end border-cyan bg-cyan/20" : "justify-start border-line-strong bg-[#081a33]")}>
                    <span className={cx("h-4 w-4", prefs[t.key] ? "bg-cyan" : "bg-faint")} />
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <label className="mt-4 block border-t-2 border-line pt-3">
            <span className="font-pixel block text-[12px] text-ink uppercase">Answer engine</span>
            <select value={provider?.name ?? ""} onChange={(e) => { selectProvider(e.target.value); play("click"); }}
              className="font-pixel mt-1.5 h-10 w-full border-2 border-line-strong bg-[#081a33] px-2 text-[11px] text-ink uppercase focus:border-cyan focus:outline-none">
              {providers.map((p) => (
                <option key={p.name} value={p.name} disabled={!p.available}>{p.label.replace(/ \(.*\)$/, "")}{p.available ? "" : " (not set up)"}</option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-muted">{provider?.model ?? provider?.note}</span>
          </label>
        </div>
      )}
    </div>
  );
}

function TopBar({ page }: { page: PageId }) {
  const { courses, course, selectCourse, providers, provider, selectProvider } = useApp();
  return (
    <header className="sticky top-0 z-40 border-b-3 border-cyan/70 bg-night/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:px-6">
        <Logo />

        <nav aria-label="Main" className="order-3 flex w-full gap-1 overflow-x-auto md:order-none md:w-auto">
          {PAGES.map((p) => (
            <a key={p.id} href={`#/${p.id}`} onClick={() => play("click")} aria-current={page === p.id ? "page" : undefined}
              className={cx("font-pixel flex shrink-0 items-center gap-2 border-2 px-3 py-1.5 text-[11px] uppercase transition",
                page === p.id ? "border-cyan bg-cyan text-night" : "border-transparent text-muted hover:border-line-strong hover:text-ink")}>
              <Icon name={p.icon} className="h-4 w-4" strokeWidth={2.4} />{p.label}
            </a>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <label className="sr-only" htmlFor="course">Course</label>
          <select id="course" value={course?.id ?? ""} onChange={(e) => { selectCourse(Number(e.target.value)); play("click"); }}
            className="font-pixel h-11 border-2 border-line-strong bg-[#081a33] px-2 text-[11px] text-ink uppercase focus:border-cyan focus:outline-none">
            {courses.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
          </select>
          <label className="sr-only" htmlFor="provider">Answer engine</label>
          <select id="provider" value={provider?.name ?? ""} onChange={(e) => { selectProvider(e.target.value); play("click"); }} title={provider?.model ?? provider?.note ?? ""}
            className="font-pixel hidden h-11 max-w-44 border-2 border-line-strong bg-[#081a33] px-2 text-[11px] text-ink uppercase focus:border-cyan focus:outline-none 2xl:block">
            {providers.map((p) => (
              <option key={p.name} value={p.name} disabled={!p.available}>{p.label.replace(/ \(.*\)$/, "")}{p.available ? "" : " (off)"}</option>
            ))}
          </select>
          <SettingsControls />
        </div>
      </div>
    </header>
  );
}

// A sonar-style depth gauge: each page sits at a depth below the surface.
function DepthGauge({ page }: { page: PageId }) {
  const current = PAGES.find((p) => p.id === page);
  return (
    <nav aria-label="Depth" className="fixed top-28 right-5 z-30 hidden flex-col items-end lg:flex">
      <a href="#/" onClick={() => play("click")} className="font-pixel mb-1 text-[10px] text-sky uppercase hover:text-white">0m surface</a>
      <div className="relative h-[52vh] w-3 border-2 border-line-strong bg-[#081a33]">
        <div className="absolute inset-x-0 top-0 bg-linear-to-b from-cyan/60 to-cyan/10 transition-all duration-500" style={{ height: `${((current?.depth ?? 0) / 320) * 100}%` }} />
        {PAGES.map((p) => (
          <a key={p.id} href={`#/${p.id}`} onClick={() => play("click")} aria-current={page === p.id ? "location" : undefined}
            className="group absolute right-0 flex translate-y-[-50%] items-center gap-2" style={{ top: `${(p.depth / 320) * 100}%` }}>
            <span className={cx("font-pixel text-[10px] whitespace-nowrap uppercase", page === p.id ? "text-cyan" : "text-faint opacity-0 group-hover:opacity-100")}>{p.depth}m {p.label}</span>
            <span className={cx("h-3 w-3 border-2", page === p.id ? "la-dot border-cyan bg-cyan" : "border-line-strong bg-night group-hover:border-cyan")} />
          </a>
        ))}
      </div>
      <p className="font-pixel mt-1 text-[10px] text-faint uppercase">depth</p>
    </nav>
  );
}
