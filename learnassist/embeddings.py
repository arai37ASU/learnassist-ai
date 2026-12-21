"""Local sentence embeddings with FastEmbed (ONNX, no GPU or API key needed).

bge-small-en-v1.5 is a 384-dimension model that does well on retrieval benchmarks
for its size. Queries and passages are embedded differently: the query side adds
the instruction prefix the model was trained with.
"""

import hashlib
from functools import lru_cache
from pathlib import Path

import numpy as np

MODEL_NAME = "BAAI/bge-small-en-v1.5"
DIMENSIONS = 384


@lru_cache(maxsize=1)
def _model():
    from fastembed import TextEmbedding  # imported lazily so tests that fake embeddings stay fast

    return TextEmbedding(MODEL_NAME)


def embed_passages(texts: list[str]) -> np.ndarray:
    if not texts:
        return np.zeros((0, DIMENSIONS), dtype="float32")
    return _normalize(np.array(list(_model().passage_embed(texts)), dtype="float32"))


def embed_query(text: str) -> np.ndarray:
    return _normalize(np.array(list(_model().query_embed([text])), dtype="float32"))[0]


def _normalize(vectors: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(vectors, axis=1, keepdims=True)
    return vectors / np.clip(norms, 1e-12, None)


class DiskCachedEmbedder:
    """Remembers passage vectors in a file, keyed by a hash of the text.

    The vectors are the model's own, so answers don't change; only repeated work is skipped.
    This matters on small servers: the Docker image fills the cache at build time, so a
    0.1-CPU host doesn't re-embed the courses on every start or the sentences on every question."""

    def __init__(self, path: Path, embedder):
        self.path = path
        self.embedder = embedder
        self.vectors: dict[str, np.ndarray] = {}
        if path.exists():
            with np.load(path) as data:
                self.vectors = {key: data[key] for key in data.files}

    @staticmethod
    def _key(text: str) -> str:
        return hashlib.sha256(text.encode("utf-8")).hexdigest()

    def embed_passages(self, texts: list[str]) -> np.ndarray:
        if not texts:
            return np.zeros((0, DIMENSIONS), dtype="float32")
        keys = [self._key(t) for t in texts]
        missing = [(k, t) for k, t in dict(zip(keys, texts, strict=True)).items() if k not in self.vectors]
        if missing:
            fresh = self.embedder.embed_passages([t for _, t in missing])
            self.vectors.update({k: v for (k, _), v in zip(missing, fresh, strict=True)})
            self._save()
        return np.array([self.vectors[k] for k in keys], dtype="float32")

    def embed_query(self, text: str) -> np.ndarray:
        return self.embedder.embed_query(text)

    def _save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_name(self.path.stem + ".tmp.npz")
        np.savez(tmp, **self.vectors)
        tmp.replace(self.path)
