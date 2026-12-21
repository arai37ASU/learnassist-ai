"""FAISS index of chunk vectors, keyed by the chunk's SQLite id.

IndexFlatIP does exact inner-product search; with unit-length vectors that is
cosine similarity. Exact search is fine at course scale (thousands of chunks)
and avoids the recall loss of approximate indexes.
"""

import threading
from pathlib import Path

import faiss
import numpy as np


class VectorStore:
    def __init__(self, path: Path, dimensions: int):
        self.path = path
        self.dimensions = dimensions
        self._lock = threading.Lock()
        self._loaded_mtime: float | None = None
        self._index = self._load()

    def _load(self) -> faiss.IndexIDMap2:
        if self.path.exists():
            self._loaded_mtime = self.path.stat().st_mtime
            return faiss.read_index(str(self.path))
        return faiss.IndexIDMap2(faiss.IndexFlatIP(self.dimensions))

    def _refresh(self) -> None:
        """Another process (the MCP server or the API) may have written the index."""
        if self.path.exists() and self.path.stat().st_mtime != self._loaded_mtime:
            self._index = self._load()

    def _save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        faiss.write_index(self._index, str(tmp))
        tmp.replace(self.path)
        self._loaded_mtime = self.path.stat().st_mtime

    @property
    def size(self) -> int:
        return self._index.ntotal

    def add(self, ids: list[int], vectors: np.ndarray) -> None:
        with self._lock:
            self._refresh()
            self._index.add_with_ids(vectors.astype("float32"), np.array(ids, dtype="int64"))
            self._save()

    def remove(self, ids: list[int]) -> None:
        if not ids:
            return
        with self._lock:
            self._refresh()
            self._index.remove_ids(np.array(ids, dtype="int64"))
            self._save()

    def search(self, query: np.ndarray, k: int, allowed_ids: list[int] | None = None) -> list[tuple[int, float]]:
        """(chunk_id, cosine similarity) pairs, best first. allowed_ids restricts the search to one course."""
        with self._lock:
            self._refresh()
            if self._index.ntotal == 0 or allowed_ids == []:
                return []
            params = None
            if allowed_ids is not None:
                params = faiss.SearchParameters(sel=faiss.IDSelectorBatch(np.array(allowed_ids, dtype="int64")))
            scores, ids = self._index.search(query.reshape(1, -1).astype("float32"), k, params=params)
        return [(int(i), float(s)) for i, s in zip(ids[0], scores[0], strict=True) if i != -1]
