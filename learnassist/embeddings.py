"""Local sentence embeddings with FastEmbed (ONNX, no GPU or API key needed).

bge-small-en-v1.5 is a 384-dimension model that does well on retrieval benchmarks
for its size. Queries and passages are embedded differently: the query side adds
the instruction prefix the model was trained with.
"""

from functools import lru_cache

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
