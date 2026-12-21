import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, type Course, type ProviderInfo } from "./api";
import { Mascot } from "./components/Mascot";
import { cx, Icon, Notice, type IconName } from "./components/ui";
import AskPage from "./pages/AskPage";
import EvaluationPage from "./pages/EvaluationPage";
import LibraryPage from "./pages/LibraryPage";
import StudyPage from "./pages/StudyPage";

interface AppState {
  courses: Course[];
  course: Course | null;
  selectCourse: (id: number) => void;
  refreshCourses: () => Promise<void>;
  providers: ProviderInfo[];
  provider: ProviderInfo | null;
  selectProvider: (name: string) => void;
}

const AppContext = createContext<AppState | null>(null);

export function useApp() {
  const state = useContext(AppContext);
  if (!state) throw new Error("useApp must be used inside App");
  return state;
}

const PAGES: { id: string; label: string; icon: IconName }[] = [
  { id: "ask", label: "Ask", icon: "chat" },
  { id: "study", label: "Study tools", icon: "tools" },
  { id: "library", label: "Library", icon: "library" },
  { id: "evaluation", label: "Evaluation", icon: "chart" },
];
type PageId = "ask" | "study" | "library" | "evaluation";

function currentPage(): PageId {
  const id = window.location.hash.replace("#/", "");
  return PAGES.some((p) => p.id === id) ? (id as PageId) : "ask";
}

export default function App() {
  const [page, setPage] = useState<PageId>(currentPage);
  const [courses, setCourses] = useState<Course[]>([]);
  const [courseId, setCourseId] = useState<number | null>(() => Number(localStorage.getItem("course")) || null);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [providerName, setProviderName] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const onHash = () => setPage(currentPage());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const refreshCourses = useCallback(async () => {
    const list = await api.courses();
    setCourses(list);
    setCourseId((id) => (list.some((c) => c.id === id) ? id : (list[0]?.id ?? null)));
  }, []);

  useEffect(() => {
    Promise.all([refreshCourses(), api.providers()])
      .then(([, p]) => {
        setProviders(p.providers);
        setProviderName((name) => name ?? p.default);
      })
      .catch((e: Error) => setLoadError(e.message));
  }, [refreshCourses]);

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
  };

  return (
    <AppContext.Provider value={state}>
      <div className="min-h-screen lg:grid lg:grid-cols-[256px_1fr]">
        <Sidebar page={page} />
        <main className="min-w-0 px-5 py-7 sm:px-8 lg:px-12 lg:py-10">
          <div className="mx-auto max-w-[1040px]">
            {loadError && <div className="mb-6"><Notice tone="danger" title="The app could not load">{loadError}</Notice></div>}
            {page === "ask" && <AskPage />}
            {page === "study" && <StudyPage />}
            {page === "library" && <LibraryPage />}
            {page === "evaluation" && <EvaluationPage />}
          </div>
        </main>
      </div>
    </AppContext.Provider>
  );
}

// Small static Pip used as an avatar next to answers.
export function Logo({ className = "h-8 w-8" }: { className?: string }) {
  return <Mascot mood="idle" follow={false} size={40} className={className} />;
}

const NAV_TILES: Record<PageId, string> = {
  ask: "bg-brand-soft text-brand",
  study: "bg-quiz-soft text-quiz",
  library: "bg-cards-soft text-cards",
  evaluation: "bg-coral-soft text-coral",
};

function Sidebar({ page }: { page: PageId }) {
  const { courses, course, selectCourse, providers, provider, selectProvider } = useApp();
  return (
    <aside className="border-b border-line/70 bg-white/70 backdrop-blur-xl lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:border-r lg:border-b-0">
      <div className="flex items-center gap-2.5 px-5 pt-5 pb-4">
        <Mascot size={46} mood="idle" />
        <div className="leading-tight">
          <p className="text-[19px] font-black tracking-tight text-ink">LearnAssist</p>
          <p className="text-xs font-semibold text-muted">Your study buddy, Pip</p>
        </div>
      </div>

      <div className="px-4 pb-4">
        <div className="rounded-2xl bg-linear-to-br from-brand to-brand-strong p-3.5 text-white shadow-[0_4px_0_var(--color-brand-deep)]">
          <label className="block text-xs font-bold text-white/75" htmlFor="course">Studying</label>
          <div className="relative">
            <select
              id="course"
              value={course?.id ?? ""}
              onChange={(e) => selectCourse(Number(e.target.value))}
              className="w-full appearance-none bg-transparent pr-6 text-lg font-black text-white focus:outline-none [&>option]:text-ink"
            >
              {courses.length === 0 && <option value="">No courses yet</option>}
              {courses.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
            </select>
            <Icon name="chevron" className="pointer-events-none absolute top-1.5 right-0 h-4 w-4 text-white/80" strokeWidth={2.6} />
          </div>
          {course && (
            <>
              <p className="truncate text-[13px] font-semibold text-white/90">{course.title}</p>
              <p className="mt-1.5 inline-flex rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-bold">{course.document_count} readings · {course.chunk_count} passages</p>
            </>
          )}
        </div>
      </div>

      <nav aria-label="Main" className="flex gap-1.5 overflow-x-auto px-3 pb-3 lg:flex-col lg:overflow-visible">
        {PAGES.map((p) => {
          const active = page === p.id;
          return (
            <a
              key={p.id}
              href={`#/${p.id}`}
              aria-current={active ? "page" : undefined}
              className={cx(
                "group flex shrink-0 items-center gap-3 rounded-2xl px-2.5 py-2 text-[15px] font-extrabold transition",
                active ? "bg-white text-ink shadow-[0_3px_0_var(--color-line-strong)] ring-2 ring-line" : "text-muted hover:bg-white/70 hover:text-ink",
              )}
            >
              <span className={cx("clay la-wiggle grid h-9 w-9 place-items-center rounded-xl", NAV_TILES[p.id as PageId])}>
                <Icon name={p.icon} className="h-[18px] w-[18px]" strokeWidth={2.2} />
              </span>
              {p.label}
            </a>
          );
        })}
      </nav>

      <div className="border-t border-line/70 px-5 py-4 lg:mt-auto">
        <label className="mb-1.5 block text-xs font-bold text-muted" htmlFor="provider">Answer engine</label>
        <div className="relative">
          <select
            id="provider"
            value={provider?.name ?? ""}
            onChange={(e) => selectProvider(e.target.value)}
            className="w-full appearance-none rounded-xl bg-surface py-2.5 pr-8 pl-3 text-sm font-bold text-ink ring-2 ring-line focus:ring-brand focus:outline-none"
          >
            {providers.map((p) => (
              <option key={p.name} value={p.name} disabled={!p.available}>
                {p.label.replace(/ \(.*\)$/, "")}{p.available ? "" : " (not set up)"}
              </option>
            ))}
          </select>
          <Icon name="chevron" className="pointer-events-none absolute top-3 right-2.5 h-4 w-4 text-faint" strokeWidth={2.4} />
        </div>
        <p className="mt-2 hidden items-start gap-1.5 text-xs leading-snug font-semibold text-muted lg:flex">
          <span className={cx("mt-1 h-2 w-2 shrink-0 rounded-full", provider?.available ? "bg-ok" : "bg-faint")} />
          {provider?.model ? provider.model : provider?.note}
        </p>
      </div>
    </aside>
  );
}
