"""File-backed SQLite survives close/reopen."""

from __future__ import annotations

from pathlib import Path

from mi_legal.graph import DEFAULT_CORPUS_ID, Node, NodeKind, SqliteGraphStore


def test_sqlite_persistence(tmp_path: Path) -> None:
    db_path = tmp_path / "graph.db"
    root = Node(
        id="root",
        kind=NodeKind.Corpus,
        cite_key="MI",
        title="Corpus",
        corpus_id=DEFAULT_CORPUS_ID,
    )
    leaf = Node(
        id="leaf",
        kind=NodeKind.Section,
        cite_key="MCL 750.316",
        title="Section",
        corpus_id=DEFAULT_CORPUS_ID,
        text="Verbatim text.",
        source_uri="https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-750-316",
        version_tag="fixture-2026-11-28",
    )

    with SqliteGraphStore(str(db_path)) as store:
        store.upsert_node(root)
        store.upsert_node(leaf)
        store.upsert_parent("leaf", "root")

    with SqliteGraphStore(str(db_path)) as reopened:
        assert reopened.get_node("leaf") == leaf
        assert [item.id for item in reopened.children("root")] == ["leaf"]
        assert [item.id for item in reopened.ancestor_path("leaf")] == ["root", "leaf"]
