"""Prepare a data folder ahead of time: seed the sample courses and embed every sentence the
extractive baseline can quote. Run during the Docker build so a small server starts fast.

    LEARNASSIST_DATA_DIR=/data python -m learnassist.warm
"""

from learnassist.config import get_settings
from learnassist.library import CourseLibrary
from learnassist.rag import candidate_sentences
from learnassist.seed import seed


def warm(library: CourseLibrary) -> int:
    seed(library)
    texts = [row["text"] for row in library.conn.execute("SELECT text FROM chunks")]
    sentences = sorted({s for text in texts for s in candidate_sentences(text)})
    library.embedder.embed_passages(sentences)
    return len(sentences)


if __name__ == "__main__":
    count = warm(CourseLibrary(get_settings()))
    print(f"Seeded the sample courses and cached {count} sentence vectors.")
