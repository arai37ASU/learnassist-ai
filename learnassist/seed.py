"""Load the synthetic sample courses into a library.

    python -m learnassist.seed
"""

from pathlib import Path

from learnassist.config import PROJECT_ROOT, get_settings
from learnassist.library import CourseLibrary

SAMPLE_DIR = PROJECT_ROOT / "data" / "sample_courses"
SAMPLE_COURSES = {
    "DSA101": ("Foundations of Data Structures", "Hash tables, trees, heaps and graph algorithms."),
    "ML201": ("Introduction to Machine Learning", "Model evaluation, regularization and optimization."),
}


def seed(library: CourseLibrary, sample_dir: Path = SAMPLE_DIR) -> dict[str, int]:
    """Create each sample course that does not exist yet. Returns course code -> id."""
    ids = {}
    for code, (title, description) in SAMPLE_COURSES.items():
        course = library.find_course(code)
        if course is None:
            course = library.create_course(code, title, description)
            for path in sorted((sample_dir / code).iterdir()):
                if path.is_file():
                    library.add_document(course["id"], path.name, path.read_bytes())
        ids[code] = course["id"]
    return ids


if __name__ == "__main__":
    library = CourseLibrary(get_settings())
    for code, course_id in seed(library).items():
        docs = library.list_documents(course_id)
        print(f"{code}: {len(docs)} documents, {sum(d['chunk_count'] for d in docs)} chunks")
