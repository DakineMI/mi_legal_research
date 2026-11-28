"""Unit tests for retrieval, answer parsing, citation validation, errors."""

from __future__ import annotations

import os

import pytest

from api_support import BAD_PATH_ID, ROOT_ID, SECTION_ID, BrokenPathStore, seed_graph
from mi_legal.api.answerer import (
    AnswererError,
    Proposal,
    ProposedCitation,
    parse_proposal,
)
from mi_legal.api.citations import build_citations
from mi_legal.api.errors import ApiProblem
from mi_legal.api.retrieval import extract_cite_keys, retrieve_candidates
from mi_legal.graph import DEFAULT_CORPUS_ID, InMemoryGraphStore, Node, NodeKind

DEFAULT_CORPUS = DEFAULT_CORPUS_ID


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        ("MCL 750.316", ["MCL 750.316"]),
        ("mcl 750.316(1)(a)", ["MCL 750.316"]),
        ("MCR 2.116(C)(10)", ["MCR 2.116"]),
        ("MCL § 750.316", ["MCL 750.316"]),
        ("mcl  § 750 . 316", ["MCL 750.316"]),
        ("MCL750.316 and MCR 2.116", ["MCL 750.316", "MCR 2.116"]),
        ("nothing cited here", []),
    ],
)
def test_extract_cite_keys(question: str, expected: list[str]) -> None:
    assert extract_cite_keys(question) == expected


def test_retrieval_uses_only_the_port() -> None:
    store = InMemoryGraphStore()
    seed_graph(store)
    candidates = retrieve_candidates("MCL § 750.316?", DEFAULT_CORPUS, store)
    ids = [node.id for node in candidates]
    assert SECTION_ID in ids
    assert ROOT_ID not in ids


def test_parse_proposal_requires_fields() -> None:
    proposal = parse_proposal(
        '{"answer_text":"See [1]","citations":[{"marker":1,"node_id":"x"}],'
        '"out_of_scope":false}'
    )
    assert proposal == Proposal(
        answer_text="See [1]",
        citations=[ProposedCitation(marker=1, node_id="x")],
        out_of_scope=False,
    )
    with pytest.raises(AnswererError):
        parse_proposal("{not json")
    with pytest.raises(AnswererError):
        parse_proposal('{"answer_text":"See [1]"}')


def test_citation_validator_rejects_bad_paths() -> None:
    store = InMemoryGraphStore()
    seed_graph(store)
    proposal = Proposal(
        answer_text="Cited [1]",
        citations=[ProposedCitation(marker=1, node_id=BAD_PATH_ID)],
    )
    assert build_citations(proposal, {BAD_PATH_ID}, store, DEFAULT_CORPUS) is None

    empty_path = BrokenPathStore(store, [], BAD_PATH_ID)
    assert build_citations(proposal, {BAD_PATH_ID}, empty_path, DEFAULT_CORPUS) is None

    partial_path = BrokenPathStore(
        store, store.ancestor_path(SECTION_ID)[:-1], SECTION_ID
    )
    section_proposal = Proposal(
        answer_text="Cited [1]",
        citations=[ProposedCitation(marker=1, node_id=SECTION_ID)],
    )
    assert (
        build_citations(section_proposal, {SECTION_ID}, partial_path, DEFAULT_CORPUS)
        is None
    )
    citations = build_citations(section_proposal, {SECTION_ID}, store, DEFAULT_CORPUS)
    assert citations is not None
    assert [item.id for item in citations[0].path][0] == ROOT_ID


def test_citation_validator_rejects_unretrieved_and_marker_mismatch() -> None:
    store = InMemoryGraphStore()
    seed_graph(store)
    proposal = Proposal(
        answer_text="Cited [1]",
        citations=[ProposedCitation(marker=1, node_id=SECTION_ID)],
    )
    assert build_citations(proposal, set(), store, DEFAULT_CORPUS) is None

    mismatch = Proposal(
        answer_text="Cited [1] and [2]",
        citations=[ProposedCitation(marker=1, node_id=SECTION_ID)],
    )
    assert build_citations(mismatch, {SECTION_ID}, store, DEFAULT_CORPUS) is None


@pytest.mark.parametrize(
    ("status", "code"),
    [
        (400, "validation_error"),
        (404, "not_found"),
        (429, "rate_limited"),
        (500, "internal_error"),
        (503, "store_unavailable"),
        (504, "answer_timeout"),
    ],
)
def test_problem_mapper_shape(status: int, code: str) -> None:
    body = ApiProblem(status, code, "title", "detail").body()
    assert body["type"] == "about:blank"
    assert body["status"] == status
    assert body["code"] == code
    assert set(body) == {"type", "title", "status", "code", "detail"}


@pytest.mark.skipif(
    not os.environ.get("ANSWERER_BASE_URL"),
    reason="no live OpenAI-compatible endpoint configured",
)
def test_live_adapter() -> None:
    """Skipped in CI; run manually with ANSWERER_BASE_URL set."""
    from mi_legal.api.answerer import OpenAICompatibleAnswerer

    adapter = OpenAICompatibleAnswerer.from_env()
    raw = adapter.complete(
        "MCL 750.316?",
        [
            Node(
                "leaf",
                NodeKind.Section,
                "MCL 750.316",
                "Murder",
                text="Sec. 316.",
            )
        ],
        [],
    )
    proposal = parse_proposal(raw)
    assert isinstance(proposal, Proposal)
