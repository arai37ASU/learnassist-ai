"""Courses, documents and retrieval: the one place that touches both SQLite and FAISS.

The REST API, the MCP server and the evaluation runner all go through this class,
so they search the same data in the same way.
"""

import sqlite3
from dataclasses import asdict, dataclass
from types import ModuleType

from learnassist import db, embeddings
from learnassist.config import Settings
from learnassist.ingest import parse_upload
from learnassist.safety import looks_like_injection
from learnassist.vector_store import VectorStore


class NotFound(LookupError):
    pass


class Conflict(ValueError):
    pass


@dataclass
class RetrievedChunk:
    chunk_id: int
    document_id: int
    course_id: int
    filename: str
    page: int | None
    section: str | None
    text: str
    score: float
    flagged: bool

    @property
    def label(self) -> str:
        """Human-readable location, built only from stored metadata."""
        parts = [self.filename]
        if self.page is not None:
            parts.append(f"p. {self.page}")
        if self.section:
            parts.append(self.section)
        return ", ".join(parts)

    def to_dict(self) -> dict:
        return asdict(self) | {"label": self.label}


class CourseLibrary:
    def __init__(self, settings: Settings, embedder: ModuleType | object = embeddings):
        self.settings = settings
        # The real model gets a disk cache in the data folder; test doubles are used as they are.
        if embedder is embeddings:
            embedder = embeddings.DiskCachedEmbedder(settings.data_dir / "passage_vectors.npz", embeddings)
        self.embedder = embedder
        self.conn: sqlite3.Connection = db.connect(settings.db_path)
        self.vectors = VectorStore(settings.index_path, embeddings.DIMENSIONS)

    # Courses

    def create_course(self, code: str, title: str, description: str = "") -> dict:
        try:
            with self.conn:
                cursor = self.conn.execute(
                    "INSERT INTO courses (code, title, description) VALUES (?, ?, ?)",
                    (code.strip(), title.strip(), description.strip()),
                )
        except sqlite3.IntegrityError as error:
            raise Conflict(f"A course with code '{code}' already exists.") from error
        return self.get_course(cursor.lastrowid)

    def list_courses(self) -> list[dict]:
        rows = self.conn.execute(
            """SELECT c.*, COUNT(d.id) AS document_count, COALESCE(SUM(d.chunk_count), 0) AS chunk_count
               FROM courses c LEFT JOIN documents d ON d.course_id = c.id
               GROUP BY c.id ORDER BY c.code"""
        ).fetchall()
        return [dict(r) for r in rows]

    def get_course(self, course_id: int) -> dict:
        row = self.conn.execute("SELECT * FROM courses WHERE id = ?", (course_id,)).fetchone()
        if row is None:
            raise NotFound(f"Course {course_id} does not exist.")
        return dict(row)

    def find_course(self, code: str) -> dict | None:
        row = self.conn.execute("SELECT * FROM courses WHERE code = ?", (code,)).fetchone()
        return dict(row) if row else None

    def delete_course(self, course_id: int) -> None:
        self.get_course(course_id)
        chunk_ids = [r[0] for r in self.conn.execute("SELECT id FROM chunks WHERE course_id = ?", (course_id,))]
        with self.conn:
            self.conn.execute("DELETE FROM chunks WHERE course_id = ?", (course_id,))
            self.conn.execute("DELETE FROM courses WHERE id = ?", (course_id,))
        self.vectors.remove(chunk_ids)

    # Documents

    def add_document(self, course_id: int, filename: str, data: bytes) -> dict:
        self.get_course(course_id)
        parsed = parse_upload(filename, data, self.settings.max_upload_bytes, self.settings.max_pdf_pages)
        flags = [looks_like_injection(c.text) for c in parsed.chunks]
        # Embed before writing anything, so a failure leaves no half-stored document.
        vectors = self.embedder.embed_passages([c.text for c in parsed.chunks])
        try:
            with self.conn:
                cursor = self.conn.execute(
                    """INSERT INTO documents (course_id, filename, file_type, sha256, size_bytes,
                       page_count, chunk_count, flagged_chunks) VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                    (course_id, parsed.filename, parsed.file_type, parsed.sha256, parsed.size_bytes,
                     parsed.page_count, len(parsed.chunks), sum(flags)),
                )
                document_id = cursor.lastrowid
                chunk_ids = []
                for ordinal, (chunk, flagged) in enumerate(zip(parsed.chunks, flags, strict=True)):
                    row = self.conn.execute(
                        """INSERT INTO chunks (document_id, course_id, ordinal, text, page, section, flagged)
                           VALUES (?, ?, ?, ?, ?, ?, ?)""",
                        (document_id, course_id, ordinal, chunk.text, chunk.page, chunk.section, int(flagged)),
                    )
                    chunk_ids.append(row.lastrowid)
                self.vectors.add(chunk_ids, vectors)
        except sqlite3.IntegrityError as error:
            raise Conflict(f"'{parsed.filename}' is already in this course.") from error
        return self.get_document(document_id)

    def list_documents(self, course_id: int) -> list[dict]:
        self.get_course(course_id)
        rows = self.conn.execute(
            "SELECT * FROM documents WHERE course_id = ? ORDER BY filename", (course_id,)
        ).fetchall()
        return [dict(r) for r in rows]

    def get_document(self, document_id: int) -> dict:
        row = self.conn.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone()
        if row is None:
            raise NotFound(f"Document {document_id} does not exist.")
        return dict(row)

    def document_chunks(self, document_id: int, page: int | None = None, section: str | None = None) -> list[dict]:
        self.get_document(document_id)
        query = "SELECT id, ordinal, text, page, section, flagged FROM chunks WHERE document_id = ?"
        params: list = [document_id]
        if page is not None:
            query += " AND page = ?"
            params.append(page)
        if section:
            query += " AND section LIKE ?"
            params.append(f"%{section}%")
        rows = self.conn.execute(query + " ORDER BY ordinal", params).fetchall()
        return [dict(r) for r in rows]

    def delete_document(self, document_id: int) -> None:
        self.get_document(document_id)
        chunk_ids = [r[0] for r in self.conn.execute("SELECT id FROM chunks WHERE document_id = ?", (document_id,))]
        with self.conn:
            self.conn.execute("DELETE FROM documents WHERE id = ?", (document_id,))
        self.vectors.remove(chunk_ids)

    def course_text(self, course_id: int, document_id: int | None = None, max_chars: int = 60_000) -> list[RetrievedChunk]:
        """Chunks in reading order, for whole-document tools such as the summarizer."""
        query = """SELECT c.*, d.filename FROM chunks c JOIN documents d ON d.id = c.document_id
                   WHERE c.course_id = ?"""
        params: list = [course_id]
        if document_id is not None:
            query += " AND c.document_id = ?"
            params.append(document_id)
        rows = self.conn.execute(query + " ORDER BY d.filename, c.ordinal", params).fetchall()
        chunks, total = [], 0
        for row in rows:
            total += len(row["text"])
            if total > max_chars:
                break
            chunks.append(self._to_retrieved(row, score=1.0))
        return chunks

    # Retrieval

    def search(self, query: str, course_id: int | None = None, k: int | None = None) -> list[RetrievedChunk]:
        k = k or self.settings.top_k
        allowed = None
        if course_id is not None:
            self.get_course(course_id)
            allowed = [r[0] for r in self.conn.execute("SELECT id FROM chunks WHERE course_id = ?", (course_id,))]
        hits = self.vectors.search(self.embedder.embed_query(query), k, allowed)
        return [c for c in (self.get_chunk(cid, score) for cid, score in hits) if c is not None]

    def get_chunk(self, chunk_id: int, score: float = 0.0) -> RetrievedChunk | None:
        row = self.conn.execute(
            "SELECT c.*, d.filename FROM chunks c JOIN documents d ON d.id = c.document_id WHERE c.id = ?",
            (chunk_id,),
        ).fetchone()
        return self._to_retrieved(row, score) if row else None

    @staticmethod
    def _to_retrieved(row: sqlite3.Row, score: float) -> RetrievedChunk:
        return RetrievedChunk(
            chunk_id=row["id"], document_id=row["document_id"], course_id=row["course_id"],
            filename=row["filename"], page=row["page"], section=row["section"], text=row["text"],
            score=round(score, 4), flagged=bool(row["flagged"]),
        )
