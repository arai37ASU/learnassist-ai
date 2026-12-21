import pytest

from learnassist.ingest import (
    MAX_CHUNK_CHARS,
    InvalidDocument,
    Segment,
    chunk_segment,
    parse_upload,
    safe_filename,
    split_markdown,
    split_sentences,
)
from learnassist.seed import SAMPLE_DIR

MB = 1024 * 1024


def parse(name: str, data: bytes, max_bytes: int = MB, max_pages: int = 50):
    return parse_upload(name, data, max_bytes, max_pages)


def test_safe_filename_strips_paths_and_odd_characters():
    assert safe_filename("../../etc/passwd.md") == "passwd.md"
    assert safe_filename("C:\\Users\\x\\notes<1>.txt") == "notes_1_.txt"
    assert safe_filename("...") == "document"


@pytest.mark.parametrize("name, data, message", [
    ("notes.docx", b"hello", "Unsupported file type"),
    ("notes", b"hello", "Unsupported file type"),
    ("notes.txt", b"", "empty"),
    ("notes.txt", b"\xff\xfe\x00\x00binary", "binary"),
    ("notes.txt", "caf\u00e9".encode("latin-1") * 20, "UTF-8"),
    ("fake.pdf", b"this is not a pdf at all", "not a PDF"),
])
def test_rejects_invalid_uploads(name, data, message):
    with pytest.raises(InvalidDocument, match=message):
        parse(name, data)


def test_rejects_files_over_the_size_limit():
    with pytest.raises(InvalidDocument, match="larger than"):
        parse("big.txt", b"a" * (MB + 1))


def test_text_without_enough_content_is_rejected():
    with pytest.raises(InvalidDocument, match="No readable text"):
        parse("short.txt", b"hi")


def test_markdown_sections_keep_the_heading_path():
    segments = split_markdown("# Course\nintro\n## Hashing\nbody one\n### Chaining\nbody two\n## Trees\nbody three")
    assert [(s.section, s.text) for s in segments] == [
        ("Course", "intro"),
        ("Course > Hashing", "body one"),
        ("Course > Hashing > Chaining", "body two"),
        ("Course > Trees", "body three"),
    ]


def test_headings_inside_code_blocks_are_not_sections():
    segments = split_markdown("# Real\n```\n# not a heading\n```\ntext")
    assert len(segments) == 1 and segments[0].section == "Real"


def test_chunks_respect_size_and_keep_page_metadata():
    paragraph = "This sentence is about hash tables and buckets. " * 40
    chunks = chunk_segment(Segment(f"{paragraph}\n\n{paragraph}", page=7, section=None))
    assert len(chunks) > 1
    assert all(len(c.text) <= MAX_CHUNK_CHARS for c in chunks)
    assert {c.page for c in chunks} == {7}


def test_small_paragraphs_are_packed_together():
    text = "\n\n".join(f"Paragraph number {i} has enough words to count as content." for i in range(3))
    chunks = chunk_segment(Segment(text))
    assert len(chunks) == 1 and chunks[0].text.count("\n\n") == 2


def test_sentences_do_not_cross_paragraph_breaks():
    assert split_sentences("Exams\n\nThe final is cumulative. Notes are allowed.") == [
        "Exams", "The final is cumulative.", "Notes are allowed."]


def test_pdf_pages_become_page_numbers():
    pdf = (SAMPLE_DIR / "DSA101" / "graph_algorithms.pdf").read_bytes()
    parsed = parse("graph_algorithms.pdf", pdf)
    assert parsed.file_type == "pdf" and parsed.page_count == 3
    assert {c.page for c in parsed.chunks} == {1, 2, 3}
    dijkstra = [c for c in parsed.chunks if "Bellman-Ford" in c.text]
    assert dijkstra and all(c.page == 3 for c in dijkstra)


def test_pdf_page_limit():
    pdf = (SAMPLE_DIR / "DSA101" / "graph_algorithms.pdf").read_bytes()
    with pytest.raises(InvalidDocument, match="limit is 2"):
        parse("graph_algorithms.pdf", pdf, max_pages=2)


def test_text_files_have_no_invented_pages_or_sections():
    parsed = parse("notes.txt", ("Plain notes about binary heaps and priority queues. " * 5).encode())
    assert all(c.page is None and c.section is None for c in parsed.chunks)
