"""Turn an uploaded file into chunks that keep their page and section.

Every chunk stays inside one page (PDF) or one heading section (Markdown), so a
citation to a chunk can name exactly one page or section and never has to guess.
"""

import hashlib
import io
import re
from dataclasses import dataclass
from pathlib import PurePath

from pypdf import PdfReader
from pypdf.errors import PdfReadError

ALLOWED_TYPES = {".pdf": "pdf", ".txt": "txt", ".md": "md", ".markdown": "md"}
MAX_CHUNK_CHARS = 900
MIN_CHUNK_CHARS = 40


class InvalidDocument(ValueError):
    """The upload was rejected. The message is safe to show to the user."""


@dataclass
class Segment:
    text: str
    page: int | None = None
    section: str | None = None


@dataclass
class Chunk:
    text: str
    page: int | None
    section: str | None


@dataclass
class ParsedDocument:
    filename: str
    file_type: str
    sha256: str
    size_bytes: int
    page_count: int | None
    chunks: list[Chunk]


def safe_filename(name: str) -> str:
    base = PurePath(name.replace("\\", "/")).name
    cleaned = re.sub(r"[^A-Za-z0-9._ -]", "_", base).strip(" .")
    return cleaned[:120] or "document"


def parse_upload(filename: str, data: bytes, max_bytes: int, max_pages: int) -> ParsedDocument:
    name = safe_filename(filename)
    suffix = PurePath(name).suffix.lower()
    if suffix not in ALLOWED_TYPES:
        raise InvalidDocument(f"Unsupported file type '{suffix or 'none'}'. Upload PDF, TXT or Markdown.")
    if not data:
        raise InvalidDocument("The file is empty.")
    if len(data) > max_bytes:
        raise InvalidDocument(f"The file is larger than the {max_bytes // (1024 * 1024)} MB limit.")

    file_type = ALLOWED_TYPES[suffix]
    page_count = None
    if file_type == "pdf":
        segments, page_count = extract_pdf(data, max_pages)
    else:
        text = decode_text(data)
        segments = split_markdown(text) if file_type == "md" else [Segment(text)]

    chunks = [c for segment in segments for c in chunk_segment(segment)]
    if not chunks:
        raise InvalidDocument("No readable text was found in the file. Scanned PDFs need OCR first.")
    return ParsedDocument(name, file_type, hashlib.sha256(data).hexdigest(), len(data), page_count, chunks)


def decode_text(data: bytes) -> str:
    if b"\x00" in data[:4096]:
        raise InvalidDocument("The file looks binary, not text.")
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise InvalidDocument("Text files must be UTF-8 encoded.") from error


def extract_pdf(data: bytes, max_pages: int) -> tuple[list[Segment], int]:
    if not data.startswith(b"%PDF-"):
        raise InvalidDocument("The file has a .pdf name but is not a PDF.")
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise InvalidDocument("Encrypted PDFs are not supported.")
        pages = reader.pages
        if len(pages) > max_pages:
            raise InvalidDocument(f"The PDF has {len(pages)} pages; the limit is {max_pages}.")
        segments = [Segment(page.extract_text() or "", page=number) for number, page in enumerate(pages, start=1)]
    except PdfReadError as error:
        raise InvalidDocument("The PDF could not be read.") from error
    return segments, len(pages)


HEADING = re.compile(r"^(#{1,6})\s+(.+?)\s*#*\s*$")


def split_markdown(text: str) -> list[Segment]:
    """One segment per heading, labelled with the heading path, e.g. 'Indexing > B-trees'."""
    segments: list[Segment] = []
    path: list[tuple[int, str]] = []
    lines: list[str] = []

    def flush():
        body = "\n".join(lines).strip()
        if body:
            segments.append(Segment(body, section=" > ".join(title for _, title in path) or None))
        lines.clear()

    in_code = False
    for line in text.splitlines():
        if line.strip().startswith("```"):
            in_code = not in_code
        match = None if in_code else HEADING.match(line)
        if match:
            flush()
            level = len(match.group(1))
            path = [(lvl, title) for lvl, title in path if lvl < level]
            path.append((level, match.group(2).strip()))
        else:
            lines.append(line)
    flush()
    return segments


SENTENCE_END = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'(])")


def split_sentences(text: str) -> list[str]:
    """Sentences never cross a paragraph break, so a heading line stays on its own."""
    return [s.strip() for paragraph in re.split(r"\n\s*\n", text)
            for s in SENTENCE_END.split(normalize_whitespace(paragraph)) if s.strip()]


def normalize_whitespace(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def chunk_segment(segment: Segment, max_chars: int = MAX_CHUNK_CHARS) -> list[Chunk]:
    """Pack whole paragraphs into chunks; split a paragraph by sentence only when it is too long."""
    paragraphs = [normalize_whitespace(p) for p in re.split(r"\n\s*\n", segment.text)]
    pieces: list[str] = []
    for paragraph in filter(None, paragraphs):
        if len(paragraph) <= max_chars:
            pieces.append(paragraph)
        else:
            pieces.extend(_pack(split_sentences(paragraph), max_chars, " "))
    texts = _pack(pieces, max_chars, "\n\n")
    return [Chunk(t, segment.page, segment.section) for t in texts if len(t) >= MIN_CHUNK_CHARS]


def _pack(parts: list[str], max_chars: int, joiner: str) -> list[str]:
    packed: list[str] = []
    current = ""
    for part in parts:
        while len(part) > max_chars:  # a single sentence longer than a chunk
            if current:
                packed.append(current)
                current = ""
            packed.append(part[:max_chars])
            part = part[max_chars:]
        if current and len(current) + len(joiner) + len(part) > max_chars:
            packed.append(current)
            current = part
        else:
            current = f"{current}{joiner}{part}" if current else part
    if current:
        packed.append(current)
    return packed
