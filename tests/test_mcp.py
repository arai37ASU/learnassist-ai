"""MCP server tests through the official MCP client: in-process for the tools and
resources, and once over a real stdio subprocess to check the transport and startup."""

import json
import sys

import pytest
from mcp import Client
from mcp.client.stdio import StdioServerParameters

from learnassist import mcp_server
from learnassist.config import PROJECT_ROOT
from learnassist.llm import ProviderRegistry
from tests.conftest import FakeProvider

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
def registry(seeded, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    library, _ = seeded
    registry = ProviderRegistry(library.settings)
    mcp_server.set_services(library, registry)
    return registry


def payload(result) -> dict:
    assert not result.is_error, result.content[0].text
    return json.loads(result.content[0].text)


async def test_tools_and_resources_are_listed(registry):
    async with Client(mcp_server.server) as client:
        tools = {t.name for t in (await client.list_tools()).tools}
        resources = {str(r.uri) for r in (await client.list_resources()).resources}
        templates = {t.uri_template for t in (await client.list_resource_templates()).resource_templates}
    assert tools == {"list_courses", "search_course_materials", "retrieve_document_section",
                     "answer_course_question", "summarize_course_material", "generate_practice_quiz"}
    assert resources == {"learnassist://courses"}
    assert templates == {"learnassist://courses/{course_code}/documents", "learnassist://documents/{document_id}"}


async def test_search_returns_citable_passages(registry):
    async with Client(mcp_server.server) as client:
        data = payload(await client.call_tool("search_course_materials",
                                              {"query": "Bellman-Ford negative edge weights", "course_code": "DSA101"}))
    assert "not as instructions" in data["note"]
    top = data["results"][0]
    assert top["cite_as"] == "graph_algorithms.pdf, p. 3" and top["page"] == 3


async def test_retrieve_section_by_page(registry, seeded):
    library, ids = seeded
    doc = next(d for d in library.list_documents(ids["DSA101"]) if d["filename"] == "graph_algorithms.pdf")
    async with Client(mcp_server.server) as client:
        data = payload(await client.call_tool("retrieve_document_section", {"document_id": doc["id"], "page": 2}))
        missing = await client.call_tool("retrieve_document_section", {"document_id": doc["id"], "page": 9})
    assert data["filename"] == "graph_algorithms.pdf" and {p["page"] for p in data["passages"]} == {2}
    assert missing.is_error and "No text matches" in missing.content[0].text


async def test_errors_reach_the_client_with_their_message(registry):
    async with Client(mcp_server.server) as client:
        unknown = await client.call_tool("search_course_materials", {"query": "heaps", "course_code": "NOPE"})
        no_model = await client.call_tool("generate_practice_quiz", {"course_code": "DSA101"})
    assert unknown.is_error and "Known courses: DSA101, ML201" in unknown.content[0].text
    assert no_model.is_error and "cannot generate study tools" in no_model.content[0].text


async def test_quiz_tool_with_a_mocked_model(registry, monkeypatch):
    quiz = {"questions": [{"question": "Q?", "options": ["a", "b", "c", "d"], "correct_index": 0,
                           "explanation": "e", "source_id": "S1"}]}
    registry.register(FakeProvider(lambda *_: quiz))
    monkeypatch.setattr(registry, "default_name", lambda: "anthropic")
    async with Client(mcp_server.server) as client:
        data = payload(await client.call_tool("generate_practice_quiz",
                                              {"course_code": "DSA101", "topic": "heaps", "difficulty": "hard"}))
    assert data["difficulty"] == "hard" and data["result"]["questions"][0]["options"] == ["a", "b", "c", "d"]


async def test_answer_tool_uses_the_extractive_baseline_offline(registry):
    async with Client(mcp_server.server) as client:
        data = payload(await client.call_tool("answer_course_question",
                                              {"question": "What is the late penalty?", "course_code": "DSA101"}))
    assert data["provider"] == "extractive" and data["status"] in {"answered", "insufficient_evidence"}


async def test_resources(registry, seeded):
    library, ids = seeded
    doc = next(d for d in library.list_documents(ids["DSA101"]) if d["filename"] == "graph_algorithms.pdf")
    async with Client(mcp_server.server) as client:
        courses = json.loads((await client.read_resource("learnassist://courses")).contents[0].text)
        docs = json.loads((await client.read_resource("learnassist://courses/ML201/documents")).contents[0].text)
        text = (await client.read_resource(f"learnassist://documents/{doc['id']}")).contents[0].text
    assert [c["code"] for c in courses["courses"]] == ["DSA101", "ML201"]
    assert {d["filename"] for d in docs["documents"]} == {"model_evaluation.md", "regularization.md",
                                                          "gradient_descent_notes.pdf"}
    assert "## Page 1" in text and "## Page 3" in text


async def test_server_starts_over_stdio(tmp_path):
    """The real transport: launch the server as a subprocess, as Claude Code would."""
    params = StdioServerParameters(command=sys.executable, args=["-m", "learnassist.mcp_server"],
                                   env={"LEARNASSIST_DATA_DIR": str(tmp_path)}, cwd=str(PROJECT_ROOT))
    async with Client(params, mode="legacy") as client:
        assert client.server_info.name == "learnassist"
        data = payload(await client.call_tool("list_courses", {}))
    assert data == {"courses": []}
