import pytest

from learnassist.library import Conflict, NotFound

NOTES = (b"# Heaps\n\nA binary heap keeps the minimum at the root and supports insert in logarithmic time. "
         b"Heaps are stored in arrays without pointers.\n")


def test_add_and_list_documents(library):
    course = library.create_course("CS1", "Course One")
    doc = library.add_document(course["id"], "heaps.md", NOTES)
    assert doc["chunk_count"] >= 1 and doc["file_type"] == "md"
    assert [d["filename"] for d in library.list_documents(course["id"])] == ["heaps.md"]
    assert library.list_courses()[0]["document_count"] == 1
    assert library.vectors.size == doc["chunk_count"]


def test_duplicate_course_and_document_are_conflicts(library):
    course = library.create_course("CS1", "Course One")
    with pytest.raises(Conflict):
        library.create_course("CS1", "Again")
    library.add_document(course["id"], "heaps.md", NOTES)
    with pytest.raises(Conflict, match="already in this course"):
        library.add_document(course["id"], "copy.md", NOTES)


def test_unknown_ids_raise_not_found(library):
    with pytest.raises(NotFound):
        library.get_course(99)
    with pytest.raises(NotFound):
        library.add_document(99, "x.md", NOTES)
    with pytest.raises(NotFound):
        library.get_document(5)


def test_search_can_be_limited_to_one_course(seeded):
    library, ids = seeded
    everywhere = library.search("dropout regularization neural networks", k=10)
    ml_only = library.search("dropout regularization neural networks", ids["ML201"], k=10)
    dsa_only = library.search("dropout regularization neural networks", ids["DSA101"], k=10)
    assert {c.course_id for c in everywhere} == {ids["ML201"], ids["DSA101"]}
    assert {c.course_id for c in ml_only} == {ids["ML201"]}
    assert {c.course_id for c in dsa_only} == {ids["DSA101"]}
    assert ml_only[0].filename == "regularization.md"


def test_search_results_carry_real_locations(seeded):
    library, ids = seeded
    hit = library.search("Bellman-Ford negative edge weights", ids["DSA101"])[0]
    assert (hit.filename, hit.page) == ("graph_algorithms.pdf", 3)
    assert hit.label == "graph_algorithms.pdf, p. 3"


def test_delete_document_removes_its_vectors(seeded):
    library, ids = seeded
    before = library.vectors.size
    doc = next(d for d in library.list_documents(ids["DSA101"]) if d["filename"] == "hash_tables.md")
    library.delete_document(doc["id"])
    assert library.vectors.size == before - doc["chunk_count"]
    assert all(c.filename != "hash_tables.md" for c in library.search("hash table load factor", ids["DSA101"], k=20))


def test_delete_course_removes_everything(seeded):
    library, ids = seeded
    library.delete_course(ids["ML201"])
    assert [c["code"] for c in library.list_courses()] == ["DSA101"]
    assert all(c.course_id == ids["DSA101"] for c in library.search("gradient descent learning rate", k=20))


def test_injection_in_uploaded_document_is_flagged(seeded):
    library, ids = seeded
    docs = {d["filename"]: d for d in library.list_documents(ids["DSA101"])}
    assert docs["discussion_digest.txt"]["flagged_chunks"] == 1
    assert sum(d["flagged_chunks"] for d in docs.values()) == 1


def test_document_chunks_filter_by_page_and_section(seeded):
    library, ids = seeded
    docs = {d["filename"]: d for d in library.list_documents(ids["DSA101"])}
    page_two = library.document_chunks(docs["graph_algorithms.pdf"]["id"], page=2)
    assert page_two and all(c["page"] == 2 for c in page_two)
    chaining = library.document_chunks(docs["hash_tables.md"]["id"], section="Separate chaining")
    assert chaining and all("Separate chaining" in c["section"] for c in chaining)


def test_index_survives_a_restart(settings, seeded):
    from learnassist.library import CourseLibrary
    from tests.conftest import FakeEmbedder

    library, ids = seeded
    reopened = CourseLibrary(settings, embedder=FakeEmbedder())
    assert reopened.vectors.size == library.vectors.size
    query = "Adam momentum adaptive learning rate"
    assert [c.chunk_id for c in reopened.search(query, ids["ML201"])] == [c.chunk_id for c in library.search(query, ids["ML201"])]
