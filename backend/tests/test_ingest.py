"""Ingest smoke tests against both stores, plus the CLI."""

from __future__ import annotations

from pathlib import Path

import pytest

from mi_legal.graph import (
    DEFAULT_CORPUS_ID,
    InMemoryGraphStore,
    LegalGraphStore,
    NodeKind,
    SqliteGraphStore,
)
from mi_legal.ingest import ingest_fixture
from mi_legal.ingest.__main__ import main

CORPUS_ID = "mi-corpus"
MCL_DIVISION_ID = "mi-mcl-ch750"
MCR_DIVISION_ID = "mi-mcr-division"
MCL_LEAF_ID = "mi-mcl-750-316"
MCR_LEAF_ID = "mi-mcr-2-116"

EXPECTED_NODES = 12
EXPECTED_PARENT_EDGES = 11


@pytest.fixture(params=["memory", "sqlite"])
def store(request: pytest.FixtureRequest):
    if request.param == "memory":
        yield InMemoryGraphStore()
        return

    sqlite_store = SqliteGraphStore(":memory:")
    try:
        yield sqlite_store
    finally:
        sqlite_store.close()


def test_ingest_counts_and_paths(store: LegalGraphStore) -> None:
    counts = ingest_fixture(store)
    assert (counts.nodes, counts.parent_edges) == (
        EXPECTED_NODES,
        EXPECTED_PARENT_EDGES,
    )

    mcl_path = store.ancestor_path(MCL_LEAF_ID)
    assert [item.id for item in mcl_path] == [CORPUS_ID, MCL_DIVISION_ID, MCL_LEAF_ID]
    assert [item.kind for item in mcl_path] == [
        NodeKind.Corpus,
        NodeKind.Division,
        NodeKind.Section,
    ]
    assert mcl_path[-1].cite_key == "MCL 750.316"

    mcr_path = store.ancestor_path(MCR_LEAF_ID)
    assert [item.id for item in mcr_path] == [CORPUS_ID, MCR_DIVISION_ID, MCR_LEAF_ID]
    assert [item.kind for item in mcr_path] == [
        NodeKind.Corpus,
        NodeKind.Division,
        NodeKind.CourtRule,
    ]
    assert mcr_path[-1].cite_key == "MCR 2.116"


def test_ingest_is_idempotent(store: LegalGraphStore) -> None:
    first = ingest_fixture(store)
    second = ingest_fixture(store)
    assert first == second
    assert (second.nodes, second.parent_edges) == (
        EXPECTED_NODES,
        EXPECTED_PARENT_EDGES,
    )
    assert len(store.search_cite_key("", DEFAULT_CORPUS_ID, 100)) == EXPECTED_NODES


def test_every_non_root_path_starts_at_corpus(store: LegalGraphStore) -> None:
    ingest_fixture(store)
    nodes = store.search_cite_key("", DEFAULT_CORPUS_ID, 100)
    assert len(nodes) == EXPECTED_NODES

    for item in nodes:
        if item.id == CORPUS_ID:
            continue
        path = store.ancestor_path(item.id)
        assert path
        assert path[0].id == CORPUS_ID
        assert path[0].kind == NodeKind.Corpus
        assert path[-1].id == item.id


def test_cli_ingests_into_sqlite_file(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    db_path = tmp_path / "cli.db"
    assert main(["--db", str(db_path)]) == 0

    output = capsys.readouterr().out
    assert f"{EXPECTED_NODES} nodes" in output
    assert f"{EXPECTED_PARENT_EDGES} parent edges" in output

    with SqliteGraphStore(str(db_path)) as store:
        assert store.get_node(MCL_LEAF_ID) is not None
        assert len(store.ancestor_path(MCR_LEAF_ID)) == 3
