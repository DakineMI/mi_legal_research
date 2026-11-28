"""Contract and behavior tests for the three ADR-002 endpoints."""

from __future__ import annotations

import re
from uuid import UUID, uuid4

import pytest

from api_support import (
    BAD_PATH_ID,
    DEFAULT_CORPUS,
    EXTRA_ID,
    OTHER_CORPUS,
    ROOT_ID,
    RULE_ID,
    SECTION_ID,
    BrokenPathStore,
    UnavailableStore,
    assert_problem,
    make_client,
    validate_contract,
)
from mi_legal.api.answerer import DEADLINE_SECONDS
from mi_legal.graph.port import NodeKind
from mi_legal.graph.sqlite import SqliteGraphStore

NO_CITED_PATH = (
    "I couldn't find a Michigan statute or court rule that supports an answer, "
    "so I won't guess."
)
OUT_OF_SCOPE = "That's outside the Michigan statutes and court rules this tool covers."


def _markers(text: str) -> set[int]:
    return {int(value) for value in re.findall(r"\[(\d+)\]", text)}


def test_answered_contract(client, graph_store) -> None:
    response = client.post(
        "/api/v1/chat",
        json={"question": f"What does {SECTION_ID} say about MCL 750.316?"},
    )
    assert response.status_code == 200
    body = response.json()
    validate_contract(response)
    assert body["status"] == "answered"
    assert UUID(body["conversation_id"]) and UUID(body["message_id"])
    assert body["citations"], "answered requires at least one citation"
    assert _markers(body["answer_text"]) == {
        citation["marker"] for citation in body["citations"]
    }
    for citation in body["citations"]:
        assert citation["marker"] >= 1
        path = [item["id"] for item in citation["path"]]
        assert path == [
            node.id for node in graph_store.ancestor_path(citation["node_id"])
        ]
        assert graph_store.get_node(path[0]).kind == NodeKind.Corpus
        assert graph_store.get_node(path[-1]).kind in (
            NodeKind.Section,
            NodeKind.CourtRule,
        )
        assert (
            citation["cite_key"] == graph_store.get_node(citation["node_id"]).cite_key
        )


def test_court_rule_path_starts_at_corpus(client) -> None:
    response = client.post(
        "/api/v1/chat", json={"question": "MCR 2.116 summary disposition?"}
    )
    assert response.status_code == 200
    body = response.json()
    cited = [c for c in body["citations"] if c["node_id"] == RULE_ID]
    assert cited, "fake should cite the retrieved court rule"
    assert [item["kind"] for item in cited[0]["path"]][0] == "Corpus"
    validate_contract(response)


def test_no_cited_path_on_retrieval_miss(client, fake_answerer) -> None:
    response = client.post("/api/v1/chat", json={"question": "MCL 999.999?"})
    assert response.status_code == 200
    body = response.json()
    validate_contract(response)
    assert body["status"] == "refused"
    assert body["reason"] == "no_cited_path"
    assert body["message"] == NO_CITED_PATH
    assert body["citations"] == []
    assert fake_answerer.calls == [], "no model call when retrieval finds nothing"


def test_no_cited_path_on_empty_or_malformed_output(client) -> None:
    for token in ("[fake:empty]", "[fake:malformed]"):
        response = client.post(
            "/api/v1/chat", json={"question": f"MCL 750.316 {token}"}
        )
        assert response.status_code == 200
        body = response.json()
        assert body["status"] == "refused"
        assert body["reason"] == "no_cited_path"
        assert body["message"] == NO_CITED_PATH
        assert body["citations"] == []
        validate_contract(response)


def test_unretrieved_node_is_never_answered(client, fake_answerer) -> None:
    response = client.post(
        "/api/v1/chat", json={"question": "MCL 750.316 [fake:unretrieved]"}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "refused"
    assert body["reason"] == "no_cited_path"
    validate_contract(response)
    assert EXTRA_ID not in fake_answerer.calls[-1][1], (
        "extra node exists but was not retrieved"
    )


def test_marker_mismatch_is_refused(client) -> None:
    response = client.post(
        "/api/v1/chat", json={"question": "MCL 750.316 [fake:markers]"}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "refused"
    assert body["reason"] == "no_cited_path"
    validate_contract(response)


def test_bad_path_beats_the_answer(
    graph_store, conversation_store, fake_answerer
) -> None:
    broken = BrokenPathStore(graph_store, [], BAD_PATH_ID)
    client = make_client(broken, conversation_store, fake_answerer)
    response = client.post(
        "/api/v1/chat", json={"question": "MCL 750.316 [fake:badpath]"}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "refused"
    assert body["reason"] == "no_cited_path"
    validate_contract(response)


def test_out_of_scope(client) -> None:
    response = client.post(
        "/api/v1/chat", json={"question": "MCL 750.316 [fake:out_of_scope]"}
    )
    assert response.status_code == 200
    body = response.json()
    validate_contract(response)
    assert body["status"] == "refused"
    assert body["reason"] == "out_of_scope"
    assert body["message"] == OUT_OF_SCOPE
    assert body["citations"] == []


@pytest.mark.parametrize(
    "payload",
    [
        {"question": ""},
        {"question": "x" * 2001},
        {"question": "MCL 750.316", "extra": 1},
        {"question": "MCL 750.316", "conversation_id": "not-a-uuid"},
        {"question": "MCL 750.316", "corpus_id": "nope-corpus"},
        {"question": 42},
    ],
)
def test_request_validation_400(client, payload) -> None:
    response = client.post("/api/v1/chat", json=payload)
    assert_problem(response, 400, "validation_error")


def test_known_conversation_with_other_corpus_is_400(client) -> None:
    first = client.post("/api/v1/chat", json={"question": "MCL 750.316?"})
    conversation_id = first.json()["conversation_id"]
    response = client.post(
        "/api/v1/chat",
        json={
            "question": "MCL 750.316?",
            "corpus_id": OTHER_CORPUS,
            "conversation_id": conversation_id,
        },
    )
    assert_problem(response, 400, "validation_error")


def test_unknown_conversation_404(client) -> None:
    response = client.post(
        "/api/v1/chat",
        json={"question": "MCL 750.316?", "conversation_id": str(uuid4())},
    )
    assert_problem(response, 404, "not_found")


def test_unknown_node_404(client) -> None:
    assert_problem(client.get("/api/v1/nodes/missing"), 404, "not_found")
    assert_problem(client.get("/api/v1/nodes/missing/path"), 404, "not_found")


def test_store_unavailable_503(graph_store, conversation_store, fake_answerer) -> None:
    if isinstance(graph_store, SqliteGraphStore):
        graph_store.close()
        unavailable = graph_store
    else:
        unavailable = UnavailableStore()
    client = make_client(unavailable, conversation_store, fake_answerer)
    assert_problem(
        client.post("/api/v1/chat", json={"question": "MCL 750.316?"}),
        503,
        "store_unavailable",
    )
    assert_problem(client.get(f"/api/v1/nodes/{SECTION_ID}"), 503, "store_unavailable")
    assert_problem(
        client.get(f"/api/v1/nodes/{SECTION_ID}/path"), 503, "store_unavailable"
    )


def test_answerer_timeout_504(graph_store, conversation_store, fake_answerer) -> None:
    assert DEADLINE_SECONDS == 25.0
    fake_answerer.hang_for = 0.2
    client = make_client(
        graph_store, conversation_store, fake_answerer, answer_timeout=0.01
    )
    response = client.post("/api/v1/chat", json={"question": "MCL 750.316 [fake:hang]"})
    assert_problem(response, 504, "answer_timeout")


def test_node_dto_and_path(client) -> None:
    node_response = client.get(f"/api/v1/nodes/{SECTION_ID}")
    assert node_response.status_code == 200
    validate_contract(node_response)
    node = node_response.json()
    assert node["corpus_id"] == DEFAULT_CORPUS
    assert node["source_uri"] and "source_url" not in node
    assert node["version_tag"] == "fixture-2026-11-28"
    assert node["parent_id"] == "mi-mcl-ch750"

    root_response = client.get(f"/api/v1/nodes/{ROOT_ID}")
    assert root_response.json()["parent_id"] is None
    validate_contract(root_response)

    rule = client.get(f"/api/v1/nodes/{RULE_ID}").json()
    assert rule["text"] is not None and rule["version_tag"] is None

    path_response = client.get(f"/api/v1/nodes/{RULE_ID}/path")
    assert path_response.status_code == 200
    validate_contract(path_response)
    path = path_response.json()
    assert path["node_id"] == RULE_ID
    assert [item["id"] for item in path["path"]] == [ROOT_ID, "mi-mcr-div", RULE_ID]
    assert set(path["path"][0]) == {"id", "kind", "cite_key", "title"}


def test_default_corpus(client, conversation_store) -> None:
    response = client.post("/api/v1/chat", json={"question": "MCL 750.316?"})
    assert response.status_code == 200
    conversation_id = response.json()["conversation_id"]
    stored = conversation_store.get_conversation(conversation_id)
    assert stored is not None and stored.corpus_id == DEFAULT_CORPUS
