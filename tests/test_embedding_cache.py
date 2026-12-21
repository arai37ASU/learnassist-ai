import numpy as np

from learnassist.embeddings import DiskCachedEmbedder
from tests.conftest import FakeEmbedder


class CountingEmbedder(FakeEmbedder):
    def __init__(self):
        self.embedded: list[str] = []

    def embed_passages(self, texts):
        self.embedded.extend(texts)
        return super().embed_passages(texts)


def test_cache_returns_the_models_vectors_and_skips_repeats(tmp_path):
    base = CountingEmbedder()
    cache = DiskCachedEmbedder(tmp_path / "vectors.npz", base)
    texts = ["Heaps keep the minimum at the root.", "Hash tables use buckets."]

    first = cache.embed_passages(texts)
    assert np.allclose(first, FakeEmbedder().embed_passages(texts))
    cache.embed_passages(texts + ["Graphs have edges."])
    assert base.embedded == texts + ["Graphs have edges."]  # nothing embedded twice


def test_cache_survives_a_restart(tmp_path):
    path = tmp_path / "vectors.npz"
    DiskCachedEmbedder(path, FakeEmbedder()).embed_passages(["A sentence about tries."])
    base = CountingEmbedder()
    reopened = DiskCachedEmbedder(path, base)
    reopened.embed_passages(["A sentence about tries."])
    assert base.embedded == []


def test_queries_are_never_cached(tmp_path):
    cache = DiskCachedEmbedder(tmp_path / "vectors.npz", FakeEmbedder())
    assert np.allclose(cache.embed_query("heaps"), FakeEmbedder().embed_query("heaps"))
    assert not (tmp_path / "vectors.npz").exists()
