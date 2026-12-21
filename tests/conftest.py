"""Shared fixtures. Tests never call a real model or download the embedding model:
FakeEmbedder hashes words into vectors, and FakeProvider returns prepared outputs."""

import hashlib
import re
from collections.abc import Callable
from pathlib import Path

import numpy as np
import pytest

from learnassist.config import Settings
from learnassist.library import CourseLibrary
from learnassist.llm import ProviderRegistry
from learnassist.seed import seed

DIM = 384


class FakeEmbedder:
    """Bag-of-words hashing embedder: texts that share words get similar vectors."""

    def _vector(self, text: str) -> np.ndarray:
        vector = np.zeros(DIM, dtype="float32")
        for word in re.findall(r"[a-z0-9]+", text.lower()):
            vector[int(hashlib.md5(word.encode()).hexdigest(), 16) % DIM] += 1.0
        norm = np.linalg.norm(vector)
        return vector / norm if norm else vector

    def embed_passages(self, texts: list[str]) -> np.ndarray:
        return np.array([self._vector(t) for t in texts], dtype="float32").reshape(len(texts), DIM)

    def embed_query(self, text: str) -> np.ndarray:
        return self._vector(text)


class FakeProvider:
    """Returns whatever `respond(system, prompt, schema)` builds, and records every call."""

    def __init__(self, respond: Callable, name: str = "anthropic", model: str = "fake-model"):
        self.respond = respond
        self.name = name
        self.model = model
        self.calls: list[dict] = []

    def generate(self, system, prompt, schema):
        self.calls.append({"system": system, "prompt": prompt, "schema": schema})
        result = self.respond(system, prompt, schema)
        if isinstance(result, Exception):
            raise result
        return schema.model_validate(result) if isinstance(result, dict) else result


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(data_dir=tmp_path / "data", min_relevance=0.15, default_provider="extractive", env_file=None)


@pytest.fixture
def library(settings) -> CourseLibrary:
    return CourseLibrary(settings, embedder=FakeEmbedder())


@pytest.fixture
def seeded(library) -> tuple[CourseLibrary, dict[str, int]]:
    return library, seed(library)


@pytest.fixture
def providers(settings) -> ProviderRegistry:
    return ProviderRegistry(settings)
