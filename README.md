# LearnAssist AI

A course assistant that answers student questions from uploaded course materials, cites the exact passage behind each claim, writes practice quizzes and flashcards, and exposes the course library to other AI tools through a Model Context Protocol (MCP) server. An evaluation suite measures how well it does on a fixed question set.

![Pip, the LearnAssist study buddy, on the welcome screen](docs/screenshots/home-pip.jpg)

![Answer with an opened citation](docs/screenshots/ask-with-citation.jpg)

## The problem

Students already ask general chatbots about their coursework. The answers sound confident, but they come from the model's general training rather than the course, they can contradict what the instructor taught, and there is no way to check them. A course assistant needs three things a general chatbot lacks:

1. **Answers from the course's own materials**, not from general knowledge.
2. **Citations a student can check**: the file, the page or section, and the exact sentence.
3. **A clear "I don't know"** when the materials don't cover the question.

This project builds those three and then measures them, because "it seems to work" is not evidence.

## What it does

| Feature | What is implemented |
|---|---|
| Course library | Courses, PDF/TXT/Markdown upload, text extraction, chunking that keeps page numbers (PDF) and heading paths (Markdown), local embeddings, FAISS index, SQLite metadata |
| Cited answers | Retrieval, a relevance gate, generation with numbered sources, and validation that every citation names a retrieved passage and quotes it word for word |
| Study tools | Summary, flashcards, multiple-choice quiz (easy/medium/hard) and concept explainer, each a Pydantic schema, with every item tied to a source |
| Study agent | Picks one tool per request with transparent rules and shows the tool and the reason |
| MCP server | 6 tools and 3 resources over stdio using the official MCP Python SDK, tested with the SDK's client |
| Evaluation | 37-question golden set with dev/test split, deterministic metrics, optional LLM judge, routing accuracy, per-provider comparison, dashboard |
| Safety | Upload validation and limits, prompt-injection flagging, escaped source wrappers, untrusted-content rule in every prompt, keys only from the environment |
| Tests | 108 pytest tests with mocked models and a fake embedder; GitHub Actions for lint, tests and frontend build |

## Measured results

These numbers come from `evals/results/20261221-091319_extractive_test.json`, a run on the **test split** (25 questions: 20 answerable, 5 that should be refused) using the **extractive baseline**, which quotes retrieved sentences and uses no language model.

| Metric | Result | What it means |
|---|---|---|
| Retrieval hit rate @5 | 100% (20/20) | An expected passage was in the top 5 for every answerable question |
| Mean reciprocal rank | 0.975 | The expected passage was usually ranked first |
| Answer accuracy | 70% (14/20) | All key facts present, answer cited, no injected text repeated |
| Key-fact coverage | 74% | Average share of expected facts in the answer |
| Correct refusals | 20% (1/5) | Unanswerable questions it declined |
| False refusals | 15% (3/20) | Answerable questions it wrongly declined |
| Injected text repeated | 0 | The planted "final exam cancelled" line never reached an answer |
| Latency p50 / p95 | 131 ms / 249 ms | Apple M2 laptop, CPU embeddings, no model call |
| Agent routing accuracy | 92% (22/24) | Requests routed to the tool a tutor would pick |

**No language-model results are reported.** No Anthropic API key or Ollama server was available while this was built, so the Claude and Ollama paths are tested only with mocked responses. To produce real model numbers, set a key and run `python -m learnassist.evaluation.run --provider anthropic --judge anthropic`. The dashboard then shows both runs side by side.

### What the results show

Retrieval works well; refusal is the weak spot. The baseline decides whether to answer with a single similarity threshold (0.64, chosen on the dev split). On the test split, the scores of answerable and unanswerable questions overlap:

- Answerable questions scored as low as **0.630** ("How much is the final exam worth?")
- Unanswerable questions scored as high as **0.717** ("How do B+ trees handle range queries?", a topic close to the course's tree material but not in it)

No threshold can separate those, so the threshold catches clearly off-topic questions (the World Cup question scores 0.40) and nothing more. Judging "close to the topic but not actually answered" needs a model that reads the passages, which is why the LLM prompt includes an `insufficient_evidence` field. The threshold was not re-tuned on the test split, because that would hide exactly this finding. The full method is in [docs/evaluation.md](docs/evaluation.md).

![Evaluation dashboard](docs/screenshots/evaluation-dashboard.jpg)

## Architecture

```mermaid
flowchart LR
    subgraph Clients
        UI["React + TypeScript UI"]
        MCPC["MCP client<br/>(Claude Code, Claude Desktop)"]
        CLI["Evaluation CLI"]
    end

    subgraph Python["Python backend"]
        API["FastAPI REST API"]
        MCPS["MCP server (stdio)"]
        AG["Study agent<br/>(rule-based router)"]
        RAG["RAG pipeline<br/>retrieve, gate, generate, validate"]
        ST["Study tools<br/>Pydantic schemas"]
        LIB["CourseLibrary"]
        LLM["Provider registry<br/>Claude, Ollama, extractive"]
    end

    subgraph Storage
        DB[("SQLite<br/>courses, documents, chunks")]
        IDX[("FAISS index<br/>chunk vectors")]
    end

    UI --> API
    MCPC --> MCPS
    CLI --> RAG
    API --> AG --> RAG
    AG --> ST
    API --> RAG
    API --> ST
    MCPS --> LIB
    MCPS --> RAG
    MCPS --> ST
    RAG --> LIB
    ST --> LIB
    RAG --> LLM
    ST --> LLM
    LIB --> DB
    LIB --> IDX
```

One Python package serves everything. The REST API, the MCP server and the evaluation runner all go through the same `CourseLibrary` class, so they search the same data in the same way. There are no microservices: the web app is one process, and the MCP server is a second process that an MCP client launches on demand and that reads the same SQLite file and FAISS index.

### Code map

```
learnassist/
  config.py         settings from environment variables and .env
  db.py             SQLite schema
  ingest.py         upload validation, PDF/TXT/Markdown extraction, chunking
  embeddings.py     local embeddings (FastEmbed, bge-small-en-v1.5)
  vector_store.py   FAISS index keyed by chunk id
  library.py        courses, documents, retrieval
  safety.py         injection flagging and escaped <source> wrappers
  llm.py            Claude and Ollama providers, error types, registry
  rag.py            the answer pipeline and citation validation
  study_tools.py    summary, flashcards, quiz, explanation
  agent.py          the rule-based study agent
  mcp_server.py     the MCP server
  api.py            FastAPI app
  seed.py           loads the sample courses
  evaluation/       metrics, LLM judge, runner and calibration
frontend/src/       React app: Ask, Study tools, Course library, Evaluation
data/sample_courses original synthetic course materials (2 courses, 8 files)
evals/              golden questions, routing cases, saved results
tests/              pytest suite
```

## How the RAG pipeline works

1. **Ingestion** (`ingest.py`). Each file is validated (extension, size, PDF signature, page limit, UTF-8), then split into segments that never cross a page (PDF) or a heading (Markdown). Segments are packed into chunks of up to 900 characters along paragraph boundaries. A chunk therefore has exactly one page or one section, so a citation never has to guess a location. TXT files get neither, and the UI shows none rather than inventing one.
2. **Embedding and storage** (`library.py`). Chunks are embedded locally with `BAAI/bge-small-en-v1.5` (384 dimensions, ONNX on CPU). Text and metadata go to SQLite; vectors go to a FAISS `IndexFlatIP` keyed by the chunk's SQLite id. SQLite is the source of truth, and the index can be rebuilt from it.
3. **Retrieval.** The question is embedded with the model's query prefix and the top 5 chunks are found by cosine similarity, restricted to the selected course with a FAISS ID selector.
4. **Relevance gate.** If the best chunk scores below `MIN_RELEVANCE`, the answer is "not in the course materials" and no model is called.
5. **Generation** (`rag.py`). Retrieved chunks go into the prompt as `<source id="S1" from="graph_algorithms.pdf, p. 3">…</source>`. The model returns structured output: an answer with `[S#]` markers, a list of `{source_id, quote}` citations, and an `insufficient_evidence` flag.
6. **Citation validation.** Each citation must name a source that was retrieved, and its quote must appear in that source's text (ignoring case, whitespace and curly quotes). Citations that fail are removed and listed. Markers that point at nothing are stripped. An answer with no surviving citation is shown as **unverified**, never as grounded.

Page numbers and sections come only from stored metadata, never from the model, so the model cannot invent a page number.

## How the MCP server works

`learnassist/mcp_server.py` uses the official MCP Python SDK (`mcp` 2.x, `MCPServer`) over stdio.

| Tool | Needs an LLM on the server? | Purpose |
|---|---|---|
| `list_courses` | no | Courses with document and chunk counts |
| `search_course_materials` | no | Semantic search returning passages, a `cite_as` label and scores |
| `retrieve_document_section` | no | Full text of a document, one PDF page or one Markdown section |
| `answer_course_question` | no (uses the extractive baseline if nothing else is set) | Cited answer with validated quotes |
| `summarize_course_material` | yes | Structured summary of a course, document or topic |
| `generate_practice_quiz` | yes | Multiple-choice questions at a chosen difficulty |

| Resource | Content |
|---|---|
| `learnassist://courses` | JSON list of courses |
| `learnassist://courses/{course_code}/documents` | JSON list of a course's documents |
| `learnassist://documents/{document_id}` | Full document text as Markdown with page and section headings |

The search tools need no model on the server: the client's own model (Claude in Claude Code, for example) reads the passages and writes the answer. Search results carry a note that the passages are untrusted reference material, and each passage reports whether it was flagged for possible injection. Expected failures (unknown course, missing page, no model configured) are raised as `ToolError`, so the client sees the message; unexpected exceptions keep their details on the server.

The tests drive the server through the SDK's own `Client`, both in-process and as a real stdio subprocess, and cover both the current protocol (2026-07-28) and the legacy `initialize` handshake (2025-11-25).

### Connecting Claude Code

The repository includes a project-scoped `.mcp.json`:

```json
{
  "mcpServers": {
    "learnassist": {
      "command": ".venv/bin/python",
      "args": ["-m", "learnassist.mcp_server"],
      "env": { "LEARNASSIST_DATA_DIR": "data/runtime" }
    }
  }
}
```

Open Claude Code in the project folder, approve the `learnassist` server when asked, and check it with `/mcp`. Then ask, for example: *"Use the learnassist tools to find what DSA101 says about Dijkstra's algorithm and negative weights, and cite the page."*

### Connecting Claude Desktop

Add this to `claude_desktop_config.json` (Settings → Developer → Edit Config), with absolute paths:

```json
{
  "mcpServers": {
    "learnassist": {
      "command": "/absolute/path/to/learnassist-ai/.venv/bin/python",
      "args": ["-m", "learnassist.mcp_server"],
      "env": { "LEARNASSIST_DATA_DIR": "/absolute/path/to/learnassist-ai/data/runtime" }
    }
  }
}
```

Run the web app (or `python -m learnassist.seed`) once first, so the library has content.

## Study tools and the agent

Each study tool asks the model for a Pydantic-typed result built from retrieved passages:

- `QuizQuestion` requires exactly four distinct options and a `correct_index` within range. A malformed question fails validation instead of reaching the student.
- Every quiz question, flashcard and summary point carries a `source_id`. Items that cite a source the model was not given are removed. If nothing survives, the request fails with a clear message rather than showing ungrounded content.
- Difficulty levels are defined in the prompt: easy is recall, medium is application or comparison, hard is multi-step reasoning or trade-offs.

The **study agent** (`agent.py`) routes each request to one tool with ordered regular expressions: quiz/exam phrases go to the quiz, "flashcards"/"memorize" to flashcards, "summarize"/"overview" to the summary, "explain"/"I don't understand" to the explainer, and everything else to a cited answer. It also extracts a topic and a difficulty. The UI shows the chosen tool, the phrase that matched and the reason.

![Study agent routing](docs/screenshots/study-agent-routing.jpg)

## Security and reliability

- **Secrets**: API keys are read only from the environment or a git-ignored `.env`. `.env.example` has no values.
- **Uploads**: allowed extensions only, 10 MB limit, `%PDF-` signature check, page limit, rejection of encrypted PDFs and of binary or non-UTF-8 text files, filenames stripped of paths, duplicate detection by SHA-256.
- **Input validation**: Pydantic request models with length limits and patterns; the evaluation results endpoint ignores path components in run ids.
- **Prompt injection**: retrieved text is HTML-escaped inside `<source>` wrappers, so a document cannot close its wrapper or open a fake `<system>` block. Every prompt says source text is untrusted and must not be followed. Ingestion flags chunks that look like instructions (the UI warns about them), and the extractive baseline never quotes a flagged paragraph. The sample course includes a planted injection to test this.
- **Provider failures**: authentication, rate-limit, connection and server errors become `ProviderUnavailable` (HTTP 503); refusals, truncated output and schema mismatches become `ProviderOutputError` (HTTP 502). Both carry messages that are safe to show. Ollama gets one corrective retry on invalid JSON. Claude requests enable server-side refusal fallback.

![A document with a flagged chunk](docs/screenshots/library-flagged-document.jpg)

## Getting started

Requirements: Python 3.11+ (built and tested on 3.13), Node 20+ (built on 26).

```bash
git clone <your fork> learnassist-ai && cd learnassist-ai
python3 -m venv .venv
.venv/bin/pip install -e ".[dev]"
cp .env.example .env            # optional: add ANTHROPIC_API_KEY
```

Run the backend. On first start it seeds the two sample courses and downloads the embedding model (about 130 MB, once):

```bash
.venv/bin/uvicorn learnassist.api:app --reload --port 8000
```

Run the frontend in a second terminal, then open http://localhost:5173:

```bash
cd frontend && npm install && npm run dev
```

Or build the frontend once and let FastAPI serve everything at http://localhost:8000:

```bash
cd frontend && npm install && npm run build
```

### With Docker

```bash
docker compose up --build
```

The image builds the frontend, installs the backend, and downloads the embedding model at build time. Data lives in the `learnassist-data` volume. An Ollama server on the host is reachable through `host.docker.internal`. *The Compose file validates (`docker compose config`), but the image build was not run while writing this, because the Docker daemon was not available.*

### Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `LLM_PROVIDER` | `extractive` | Default answer engine: `extractive`, `anthropic` or `ollama`. Falls back to `extractive` if unavailable |
| `ANTHROPIC_API_KEY` | none | Enables Claude |
| `ANTHROPIC_MODEL` | `claude-opus-5-5` | Claude model id |
| `OLLAMA_URL` / `OLLAMA_MODEL` | `http://localhost:11434` / `llama3.2` | Local model |
| `LEARNASSIST_DATA_DIR` | `data/runtime` | SQLite database and FAISS index |
| `MAX_UPLOAD_MB` / `MAX_PDF_PAGES` | `10` / `300` | Upload limits |
| `RETRIEVAL_TOP_K` / `MIN_RELEVANCE` | `5` / `0.64` | Retrieval depth and relevance gate |
| `SEED_SAMPLE_COURSES` | `1` | Load the sample courses into an empty library |

### Using a local model (optional)

```bash
ollama pull llama3.2 && ollama serve
LLM_PROVIDER=ollama .venv/bin/uvicorn learnassist.api:app --port 8000
```

Ollama's JSON-schema output mode constrains generation to the schema, and the result is still validated with Pydantic.

## Example workflows

**A student checks a fact.** In *Ask*, choose DSA101 and ask "Which algorithm should I use with negative edge weights?" Each sentence carries a small numbered reference, and the source card below reads `graph_algorithms.pdf · Page 3`. Clicking either opens the passage with every quoted sentence highlighted.

**A student prepares for an exam.** Switch to *Study agent* and type "Give me hard practice questions about Dijkstra's algorithm". The agent shows *Practice quiz · topic: Dijkstra's algorithm · difficulty: hard* and why it chose that. With a model configured, the quiz appears with an answer check and a source link on every explanation.

**An instructor adds material.** In *Course library*, create a course and drop in PDFs or notes. The table shows pages, chunks and any chunks flagged for injection; clicking a file shows the chunks exactly as the assistant sees them.

**A developer uses Claude Code.** With `.mcp.json` approved, Claude Code can call `search_course_materials` and `retrieve_document_section` and cite `cite_as` labels in its own answers.

**Someone compares models.** Run the evaluation for each provider on the same split. The *Evaluation* page lists every run and shows a comparison table when more than one engine has been run on that split.

## Evaluation

```bash
python -m learnassist.evaluation.run --calibrate                         # choose MIN_RELEVANCE on the dev split
python -m learnassist.evaluation.run --provider extractive --split test  # baseline, no model
python -m learnassist.evaluation.run --provider anthropic --split test --judge anthropic
```

- **Golden set** (`evals/golden.json`): 37 original questions about the sample courses. 30 are answerable and have key facts (with accepted alternatives) and expected evidence passages; 7 should be refused, 5 of them close to course topics (B+ trees, SVMs, a midterm date, an AI-tools policy, transformer attention). Questions are split into dev (12) and test (25).
- **Deterministic metrics**: retrieval hit rate, recall and MRR; key-fact coverage and answer accuracy; correct and false refusals; citation precision; whether the right source was cited; unsupported sentences (word-overlap heuristic); repeated injected text; latency p50 and p95.
- **Model-based metrics** (optional `--judge`): an LLM grades correctness against the reference answer and faithfulness to the cited passages, using a structured verdict. These are reported separately because they are subjective.
- **Routing** (`evals/routing_cases.json`): 24 requests labelled with the expected tool.

A test checks that every golden evidence phrase still exists in the sample documents, so editing a document cannot silently break the dataset. Details and the reasoning behind each metric: [docs/evaluation.md](docs/evaluation.md).

![Failed cases in the dashboard](docs/screenshots/evaluation-failed-cases.jpg)

## Testing

```bash
.venv/bin/pytest -q          # 108 passed
.venv/bin/ruff check .
cd frontend && npm run build # type-check and build
```

| File | Tests | Covers |
|---|---|---|
| `test_ingest.py` | 17 | file validation, Markdown sections, chunk limits, PDF page numbers, no invented metadata |
| `test_library.py` | 10 | courses, duplicates, course-filtered search, deletion, injection flags, index persistence |
| `test_rag.py` | 12 | quote matching, citation validation, escaped sources, answered / unverified / refused paths, relevance gate, extractive baseline |
| `test_study_tools.py` | 10 | quiz schema rules, difficulty in prompt, grounding filter, summaries, explanations |
| `test_llm.py` | 15 | mocked Anthropic client (success, auth, rate limit, server, connection, refusal, truncation), mocked Ollama HTTP (schema, retry, missing model, unreachable), registry |
| `test_agent.py` | 12 | routing, reasons, agent runs with and without a model |
| `test_api.py` | 12 | every endpoint, upload limits, 404/409/422/502/503 handling, evaluation endpoints |
| `test_mcp.py` | 8 | tools, resources, error messages and a real stdio subprocess through the official MCP client |
| `test_evaluation.py` | 12 | each metric, pass/fail rules, summary, judge, routing evaluation, golden-set integrity |

Tests never call a real model or download the embedding model: a word-hashing `FakeEmbedder` and a `FakeProvider` that returns prepared outputs keep them deterministic and fast (about 3 seconds).

## Technical decisions

- **Claude through structured outputs.** `messages.parse` with a Pydantic `output_format` returns a validated object, which removes JSON parsing and repair code. Server-side refusal fallback is enabled so a declined request is retried on another model inside the same call.
- **Local embeddings instead of an embeddings API.** `bge-small-en-v1.5` runs on CPU through ONNX: no key, no cost per upload, no course text sent out just to be indexed, and the same model in tests, CI and Docker.
- **FAISS exact search with SQLite as the source of truth.** At course scale (thousands of chunks), exact search costs milliseconds and avoids the recall loss of approximate indexes. Keeping text and metadata in SQLite means the index holds only vectors and can be rebuilt. Chroma would also work but brings its own storage layer that duplicates SQLite's job.
- **Chunks that never cross a page or section.** This trades slightly uneven chunk sizes for citations that are always exact.
- **Citations validated by string matching.** A quote either appears in the passage or it does not. This catches fabricated quotes cheaply and deterministically. Its limit is that it checks that the quote exists, not that the quote supports the claim; the LLM judge covers that.
- **Rule-based agent routing.** Predictable, explainable and exactly testable. The cost is that unusual phrasings fall through to the default ("Can you test my understanding of…" was misrouted in the evaluation).
- **An extractive baseline.** It keeps the app useful with no model, gives the evaluation a floor to compare models against, and separates retrieval problems from generation problems.
- **A playful interface that stays honest.** Studying is more engaging with a bit of character, so the app has an original mascot, Pip, drawn in SVG. Pip's eyes follow the pointer, and its face reflects what happened: thinking while searching, happy for a verified answer, unsure when the materials do not cover a question. Buttons press down like physical keys, a good quiz score gets confetti, and the evaluation numbers count up. All motion turns off under the system's reduced-motion setting. The playfulness never touches the data: numbers always land on the saved values, and the chart colors were checked for color-blind separation, with pass/fail drawn as filled vs hollow dots. React, TypeScript and Tailwind only, with no component library; the Nunito typeface is bundled, so the app makes no font requests.
- **A dev/test split for the golden set.** The relevance threshold was chosen on dev only; reporting on test exposed that the threshold does not generalize.

## Known limitations

- **No LLM was evaluated.** The Claude and Ollama code paths are covered by mocked tests only. All reported numbers are for the extractive baseline.
- **Refusal by threshold does not work for in-domain gaps** (20% correct refusals on test). It relies on the LLM's own judgment, which is unmeasured here.
- **The extractive baseline always quotes two sentences**, so the second can be irrelevant (it added a late-work sentence to an office-hours answer).
- **The golden set is small** (25 test questions, 5 refusal cases), so one question changes a rate by 4 to 20 points. Treat the numbers as indicative.
- **Key-fact matching is literal.** A correct paraphrase ("lasso" for "L1") can fail. The unsupported-sentence check is word overlap, not meaning.
- **Each question is answered on its own.** Follow-ups such as "what about deletion?" are not rewritten with chat history.
- **Scanned PDFs are not supported** (no OCR), and PDF sections are not detected, only pages.
- **Injection flagging is a pattern list.** It catches common phrasings, not every attack; the escaping and the system rule are the main defense.
- **No authentication or per-user data.** It is a single-user demo and should not be deployed publicly as is.
- **The MCP server was tested with the official SDK client**, not inside Claude Code or Claude Desktop themselves.

## Future improvements

1. Run the evaluation with Claude and a local model, and publish the comparison and the judge's results.
2. Add hybrid retrieval (BM25 plus vectors) or a cross-encoder reranker, and test whether reranker scores separate unanswerable questions better than cosine similarity does.
3. Grow the golden set, with more in-domain refusal cases, written by someone other than the author of the materials.
4. Rewrite follow-up questions using recent chat turns before retrieval.
5. Offer an optional LLM router for the agent, with the rule-based router as the fallback and the routing set as its test.
6. Detect PDF headings for section-level citations, and add OCR for scanned pages.
7. Add authentication and per-course permissions before any shared deployment.

## Data and licensing

All course materials in `data/sample_courses` are original and synthetic, written for this project. They describe fictional courses and contain no ASU course content and no student data.
