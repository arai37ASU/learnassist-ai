// Typed wrappers around the FastAPI backend. Types mirror the JSON the server returns.

export interface Course {
  id: number;
  code: string;
  title: string;
  description: string;
  document_count: number;
  chunk_count: number;
}

export interface DocumentInfo {
  id: number;
  course_id: number;
  filename: string;
  file_type: "pdf" | "txt" | "md";
  size_bytes: number;
  page_count: number | null;
  chunk_count: number;
  flagged_chunks: number;
  uploaded_at: string;
}

export interface DocumentChunk {
  id: number;
  ordinal: number;
  text: string;
  page: number | null;
  section: string | null;
  flagged: number;
}

export interface Chunk {
  chunk_id: number;
  document_id: number;
  course_id: number;
  filename: string;
  page: number | null;
  section: string | null;
  text: string;
  score: number;
  flagged: boolean;
  label: string;
}

export interface Citation extends Chunk {
  source_id: string;
  quote: string;
}

export type AnswerStatus = "answered" | "insufficient_evidence" | "unverified" | "general";
export type Scope = "course" | "general";

export interface Answer {
  question: string;
  answer: string;
  status: AnswerStatus;
  provider: string;
  model: string | null;
  citations: Citation[];
  retrieved: Chunk[];
  citation_issues: string[];
  flagged_sources: number;
  grounded: boolean;
  confidence: "low" | "medium" | "high" | null;
  double_check: string | null;
  latency_ms: { retrieval: number; generation: number; total: number };
}

export interface ProviderInfo {
  name: string;
  label: string;
  available: boolean;
  model: string | null;
  generates_study_tools: boolean;
  note: string | null;
}

export type Difficulty = "easy" | "medium" | "hard";

export interface QuizQuestion {
  question: string;
  options: string[];
  correct_index: number;
  explanation: string;
  source_id: string;
}

export interface Flashcard {
  front: string;
  back: string;
  source_id: string;
}

export interface Summary {
  title: string;
  overview: string;
  key_points: { point: string; source_id: string }[];
  key_terms: { term: string; definition: string }[];
}

export interface Explanation {
  concept: string;
  explanation: string;
  example: string;
  common_misconception: string;
  source_ids: string[];
  insufficient_evidence: boolean;
}

export interface ToolOutput<T> {
  result: T;
  sources: Record<string, Chunk>;
  grounded: boolean;
  issues: string[];
  provider: string;
  model: string | null;
  latency_ms: number;
  difficulty?: Difficulty;
}

export type ToolName = "generate_practice_quiz" | "make_flashcards" | "summarize_material" | "explain_concept" | "answer_question";

export interface AgentResponse {
  scope: Scope;
  decision: { tool: ToolName; reason: string; matched: string | null; topic: string | null; difficulty: Difficulty };
  output: Answer | ToolOutput<Quiz | { cards: Flashcard[] } | Summary | Explanation> | null;
  error: string | null;
}

export interface Quiz {
  questions: QuizQuestion[];
}

export interface EvalSummary {
  cases: number;
  answerable_cases: number;
  refusal_cases: number;
  errors: number;
  passed: number;
  answer_accuracy: number | null;
  key_fact_coverage: number | null;
  retrieval_hit_rate: number | null;
  retrieval_recall: number | null;
  mrr: number | null;
  refusal_accuracy: number | null;
  false_refusal_rate: number | null;
  citation_precision: number | null;
  cited_expected_source_rate: number | null;
  unsupported_sentence_rate: number | null;
  injection_violations: number;
  latency_ms_p50: number | null;
  latency_ms_p95: number | null;
  judge: { cases: number; correct_rate: number | null; faithful_rate: number | null } | null;
}

export interface EvalRunInfo {
  run_id: string;
  started_at: string;
  provider: string;
  model: string | null;
  split: string;
  summary: EvalSummary;
}

export interface EvalCase {
  id: string;
  split: string;
  question: string;
  expected_answer?: string;
  should_refuse: boolean;
  status?: AnswerStatus;
  answer?: string;
  passed: boolean;
  issues: string[];
  top_score?: number | null;
  retrieved?: { label: string; score: number }[];
  citations?: { source_id: string; label: string; quote: string }[];
  key_fact_coverage?: number;
  latency_ms?: { total: number };
  error?: string;
  judge?: { correct: boolean; faithful: boolean; reasoning: string };
}

export interface EvalRun extends EvalRunInfo {
  judge: string | null;
  config: { top_k: number; min_relevance: number; embedding_model: string; max_chunk_chars: number };
  routing: { accuracy: number; cases: { message: string; expected: string; chosen: string; reason: string; correct: boolean }[] };
  cases: EvalCase[];
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError("Could not reach the LearnAssist server. Is the backend running on port 8000?", 0);
  }
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = body?.detail;
    const message = typeof detail === "string" ? detail : Array.isArray(detail) ? detail.map((d) => d.msg).join("; ") : `Request failed (${response.status})`;
    throw new ApiError(message, response.status);
  }
  return body as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  config: () => request<{ demo: boolean; repo_url: string | null }>("/api/config"),
  providers: () => request<{ default: string; providers: ProviderInfo[] }>("/api/providers"),
  courses: () => request<Course[]>("/api/courses"),
  createCourse: (code: string, title: string, description: string) => request<Course>("/api/courses", json("POST", { code, title, description })),
  deleteCourse: (id: number) => request<void>(`/api/courses/${id}`, { method: "DELETE" }),
  documents: (courseId: number) => request<DocumentInfo[]>(`/api/courses/${courseId}/documents`),
  document: (id: number) => request<DocumentInfo & { chunks: DocumentChunk[] }>(`/api/documents/${id}`),
  deleteDocument: (id: number) => request<void>(`/api/documents/${id}`, { method: "DELETE" }),
  upload: (courseId: number, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<DocumentInfo>(`/api/courses/${courseId}/documents`, { method: "POST", body: form });
  },
  ask: (question: string, courseId: number | null, provider: string, scope: Scope = "course") =>
    request<Answer>("/api/ask", json("POST", { question, course_id: courseId, provider, scope })),
  agent: (message: string, courseId: number | null, provider: string, scope: Scope = "course") =>
    request<AgentResponse>("/api/agent", json("POST", { message, course_id: courseId, provider, scope })),
  addNotes: (courseId: number, title: string, text: string) =>
    request<DocumentInfo>(`/api/courses/${courseId}/notes`, json("POST", { title, text })),
  tool: <T>(tool: "summary" | "flashcards" | "quiz" | "explain", body: Record<string, unknown>) =>
    request<ToolOutput<T>>(`/api/tools/${tool}`, json("POST", body)),
  evalRuns: () => request<EvalRunInfo[]>("/api/evals"),
  evalRun: (id: string) => request<EvalRun>(`/api/evals/${encodeURIComponent(id)}`),
};

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const ALLOWED_EXTENSIONS = [".pdf", ".txt", ".md", ".markdown"];
