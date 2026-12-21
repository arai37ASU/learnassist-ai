import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ALLOWED_EXTENSIONS, api, MAX_UPLOAD_BYTES, type DocumentChunk, type DocumentInfo } from "../api";
import { useApp } from "../App";
import { FileBadge } from "../components/Citations";
import { Button, Card, cx, EmptyState, Field, Icon, inputClass, Notice, PageHeader, Pill, Thinking } from "../components/ui";

function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function checkFile(file: File): string | null {
  const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
  if (!ALLOWED_EXTENSIONS.includes(ext)) return `${file.name}: only PDF, TXT and Markdown files are supported.`;
  if (file.size > MAX_UPLOAD_BYTES) return `${file.name}: larger than the 10 MB limit.`;
  if (file.size === 0) return `${file.name}: the file is empty.`;
  return null;
}

type Message = { tone: "danger" | "info"; text: string };

export default function LibraryPage() {
  const { course, courses, refreshCourses, selectCourse, demo } = useApp();
  const [documents, setDocuments] = useState<DocumentInfo[] | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [viewing, setViewing] = useState<(DocumentInfo & { chunks: DocumentChunk[] }) | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    if (!course) return;
    setDocuments(null);
    api.documents(course.id).then(setDocuments).catch((e: Error) => setMessages([{ tone: "danger", text: e.message }]));
  }, [course]);

  useEffect(() => { setViewing(null); setMessages([]); load(); }, [load]);

  async function upload(files: FileList | null) {
    if (!files || !course) return;
    const results: Message[] = [];
    for (const file of Array.from(files)) {
      const problem = checkFile(file);
      if (problem) { results.push({ tone: "danger", text: problem }); continue; }
      setUploading(file.name);
      try {
        const doc = await api.upload(course.id, file);
        results.push({ tone: "info", text: `${doc.filename} added: ${doc.chunk_count} passages${doc.flagged_chunks ? `, ${doc.flagged_chunks} flagged for possible prompt injection` : ""}.` });
      } catch (e) {
        results.push({ tone: "danger", text: `${file.name}: ${(e as Error).message}` });
      }
    }
    setUploading(null);
    setMessages(results);
    if (fileInput.current) fileInput.current.value = "";
    load();
    refreshCourses();
  }

  async function remove(doc: DocumentInfo) {
    if (!window.confirm(`Remove ${doc.filename} and its ${doc.chunk_count} passages from ${course?.code}? This cannot be undone.`)) return;
    await api.deleteDocument(doc.id).catch((e: Error) => setMessages([{ tone: "danger", text: e.message }]));
    if (viewing?.id === doc.id) setViewing(null);
    load();
    refreshCourses();
  }

  const totals = documents && {
    passages: documents.reduce((n, d) => n + d.chunk_count, 0),
    flagged: documents.reduce((n, d) => n + d.flagged_chunks, 0),
  };

  return (
    <>
      <PageHeader title="Library" description="The readings each course draws on. Files are split into passages that keep their page number or section, so every answer can point to the exact spot." />

      <div className="grid gap-6 xl:grid-cols-[1fr_272px]">
        <div className="min-w-0 space-y-5">
          {course ? (
            <>
              {demo ? (
                <Notice tone="info" title="Read-only public demo">
                  Uploading files, pasting notes and deleting readings are turned off here. You can still open any reading below to see the passages the assistant uses.
                </Notice>
              ) : (
              <div
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); upload(e.dataTransfer.files); }}
                className={cx(
                  "flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-6 py-8 text-center transition sm:flex-row sm:text-left",
                  dragging ? "border-brand bg-brand-tint" : "border-line-strong bg-surface",
                )}
              >
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand"><Icon name="upload" className="h-6 w-6" /></span>
                {uploading ? <Thinking label={`Reading and indexing ${uploading}`} /> : (
                  <div className="flex-1">
                    <p className="font-semibold">Add readings to {course.code}</p>
                    <p className="text-sm text-muted">Drag files here. PDF, Markdown or plain text, up to 10 MB each.</p>
                  </div>
                )}
                <Button variant="secondary" onClick={() => fileInput.current?.click()} disabled={Boolean(uploading)}><Icon name="plus" />Choose files</Button>
                <input ref={fileInput} type="file" multiple accept={ALLOWED_EXTENSIONS.join(",")} className="sr-only" onChange={(e) => upload(e.target.files)} aria-label="Choose files to upload" />
              </div>
              )}

              {!demo && <PasteNotes courseCode={course.code} onAdd={async (title, text) => {
                try {
                  const doc = await api.addNotes(course.id, title, text);
                  setMessages([{ tone: "info", text: `${doc.filename} added: ${doc.chunk_count} passages. Ask about it on the Ask page.` }]);
                  load();
                  refreshCourses();
                  return true;
                } catch (e) {
                  setMessages([{ tone: "danger", text: (e as Error).message }]);
                  return false;
                }
              }} />}

              {messages.map((m, i) => <Notice key={i} tone={m.tone}>{m.text}</Notice>)}

              {documents === null ? <Thinking label="Loading readings" /> : documents.length === 0 ? (
                <Card><EmptyState icon="file" title="No readings yet">Upload lecture notes, readings or a syllabus to start asking questions.</EmptyState></Card>
              ) : (
                <Card className="overflow-hidden">
                  <div className="flex items-center justify-between border-b border-line px-5 py-3 text-sm">
                    <span className="font-semibold">{documents.length} readings</span>
                    <span className="text-muted">{totals?.passages} passages{totals?.flagged ? ` · ${totals.flagged} flagged` : ""}</span>
                  </div>
                  <ul className="divide-y divide-line">
                    {documents.map((doc) => (
                      <li key={doc.id} className={cx("flex items-center gap-4 px-5 py-3.5 transition", viewing?.id === doc.id ? "bg-brand-tint" : "hover:bg-canvas")}>
                        <FileBadge filename={doc.filename} className="h-10 w-10" />
                        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => api.document(doc.id).then(setViewing)}>
                          <span className="block truncate font-semibold text-ink hover:text-brand">{doc.filename}</span>
                          <span className="block text-[13px] text-muted">
                            {doc.page_count ? `${doc.page_count} pages · ` : ""}{doc.chunk_count} passages · {formatSize(doc.size_bytes)}
                          </span>
                        </button>
                        {doc.flagged_chunks > 0 ? (
                          <Pill tone="warn" title="Text in this file looks like instructions to an AI. It is read as data and never followed.">
                            <Icon name="shield" className="h-3 w-3" />{doc.flagged_chunks} flagged
                          </Pill>
                        ) : (
                          <span className="hidden items-center gap-1 text-xs text-ok sm:flex"><Icon name="checkCircle" className="h-3.5 w-3.5" />Clean</span>
                        )}
                        {!demo && <button type="button" onClick={() => remove(doc)} className="rounded-lg p-2 text-faint transition hover:bg-danger-soft hover:text-danger" aria-label={`Remove ${doc.filename}`}>
                          <Icon name="trash" />
                        </button>}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}

              {viewing && <DocumentViewer doc={viewing} onClose={() => setViewing(null)} />}
            </>
          ) : <Card><EmptyState title="Create a course first">Courses keep each class's readings separate, so searches only look at the right material.</EmptyState></Card>}
        </div>

        <aside className="grid h-fit gap-5 sm:grid-cols-2 xl:grid-cols-1">
          <Card className="p-2">
            <p className="px-3 pt-2 pb-1 text-sm font-semibold">Courses</p>
            <ul>
              {courses.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => selectCourse(c.id)}
                    className={cx("flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition", c.id === course?.id ? "bg-brand-soft" : "hover:bg-canvas")}>
                    <span className={cx("grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[11px] font-bold", c.id === course?.id ? "bg-brand text-white" : "bg-ink/[0.06] text-muted")}>
                      {c.code.replace(/\d+/, "").slice(0, 3)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">{c.code}</span>
                      <span className="block truncate text-xs text-muted">{c.title}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          {!demo && <NewCourse />}
        </aside>
      </div>
    </>
  );
}

function PasteNotes({ courseCode, onAdd }: { courseCode: string; onAdd: (title: string, text: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="font-pixel flex w-full items-center justify-center gap-2 border-2 border-dashed border-line-strong py-3 text-[11px] tracking-[0.15em] text-muted uppercase hover:border-cyan hover:text-white">
        <Icon name="plus" className="h-4 w-4" strokeWidth={2.4} />No file? Paste notes on any topic
      </button>
    );
  }

  return (
    <Card className="la-rise p-5">
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        if (await onAdd(title.trim(), text)) { setTitle(""); setText(""); setOpen(false); }
        setSaving(false);
      }}>
        <div className="flex items-center justify-between">
          <p className="font-pixel text-[13px] text-cyan uppercase">Paste notes into {courseCode}</p>
          <button type="button" onClick={() => setOpen(false)} className="p-1 text-faint hover:text-ink" aria-label="Close"><Icon name="x" /></button>
        </div>
        <Field label="Title">
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} required minLength={2} maxLength={80} placeholder="e.g. Photosynthesis lecture notes" />
        </Field>
        <Field label="Notes" hint="Lecture notes, a textbook section, an article. Use # headings to get section-level citations.">
          <textarea className={cx(inputClass, "min-h-40 resize-y")} value={text} onChange={(e) => setText(e.target.value)} required minLength={40} maxLength={200000}
            placeholder={"# Photosynthesis\n\nPlants turn light, water and carbon dioxide into glucose and oxygen..."} />
        </Field>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={saving}>{saving ? "Adding…" : "Add notes"}</Button>
          <span className="text-xs text-faint">{text.length.toLocaleString()} characters</span>
        </div>
      </form>
    </Card>
  );
}

function NewCourse() {
  const { refreshCourses, selectCourse } = useApp();
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const course = await api.createCourse(code.trim(), title.trim(), "");
      await refreshCourses();
      selectCourse(course.id);
      setCode("");
      setTitle("");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Card className="p-5">
      <form onSubmit={create} className="space-y-3">
        <p className="font-semibold">New course</p>
        <Field label="Code">
          <input className={inputClass} value={code} onChange={(e) => setCode(e.target.value)} required minLength={2} maxLength={20} pattern="[A-Za-z0-9_\-]+" placeholder="CSE240" title="Letters, numbers, - and _" />
        </Field>
        <Field label="Title">
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} required minLength={2} maxLength={120} placeholder="Intro to Programming" />
        </Field>
        {error && <p className="text-sm text-danger" role="alert">{error}</p>}
        <Button type="submit" variant="secondary" className="w-full"><Icon name="plus" />Create course</Button>
      </form>
    </Card>
  );
}

function DocumentViewer({ doc, onClose }: { doc: DocumentInfo & { chunks: DocumentChunk[] }; onClose: () => void }) {
  return (
    <Card className="la-rise overflow-hidden">
      <div className="flex items-center gap-3 border-b border-line px-5 py-4">
        <FileBadge filename={doc.filename} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{doc.filename}</p>
          <p className="text-[13px] text-muted">{doc.chunks.length} passages, exactly as the assistant reads them</p>
        </div>
        <button type="button" onClick={onClose} className="rounded-lg p-2 text-faint hover:bg-canvas hover:text-ink" aria-label="Close">
          <Icon name="x" />
        </button>
      </div>
      <ol className="space-y-3 p-5">
        {doc.chunks.map((chunk) => (
          <li key={chunk.id} className={cx("rounded-xl px-4 py-3 text-sm ring-1", chunk.flagged ? "bg-warn-soft ring-warn/30" : "bg-canvas ring-line")}>
            <p className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
              <span className="font-semibold text-ink">Passage {chunk.ordinal + 1}</span>
              {chunk.page !== null && <span>Page {chunk.page}</span>}
              {chunk.section && <span>{chunk.section.replaceAll(" > ", " › ")}</span>}
              {chunk.flagged ? <span className="flex items-center gap-1 font-medium text-warn"><Icon name="shield" className="h-3.5 w-3.5" />Looks like instructions to an AI, so it is treated as data</span> : null}
            </p>
            <p className="leading-relaxed whitespace-pre-line text-ink/85">{chunk.text}</p>
          </li>
        ))}
      </ol>
    </Card>
  );
}
