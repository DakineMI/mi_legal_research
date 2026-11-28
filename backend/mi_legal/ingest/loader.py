"""Fixture loader. All writes go through the LegalGraphStore port."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from mi_legal.graph import LegalGraphStore, Node, NodeKind

DEFAULT_FIXTURE_PATH = Path(__file__).parent / "fixtures" / "mcl_mcr_slice.json"


@dataclass(frozen=True)
class IngestCounts:
    nodes: int
    parent_edges: int


def load_fixture(path: str | Path | None = None) -> dict[str, Any]:
    """Read fixture JSON. ``None`` selects the packaged fixture."""
    fixture_path = DEFAULT_FIXTURE_PATH if path is None else Path(path)
    with fixture_path.open(encoding="utf-8") as handle:
        return json.load(handle)


def _node_from_record(record: dict[str, Any], corpus_id: str) -> Node:
    return Node(
        id=record["id"],
        kind=NodeKind(record["kind"]),
        cite_key=record["cite_key"],
        title=record["title"],
        corpus_id=record.get("corpus_id", corpus_id),
        text=record.get("text"),
        source_uri=record.get("source_uri"),
        version_tag=record.get("version_tag"),
    )


def ingest_fixture(
    store: LegalGraphStore, fixture_path: str | Path | None = None
) -> IngestCounts:
    """Upsert every node first, then every PARENT edge.

    Re-running with the same fixture is idempotent: ids and edges are
    stable, so counts stay the same and no uniqueness conflict arises.
    """
    data = load_fixture(fixture_path)
    corpus_id = data["corpus_id"]
    records = data["nodes"]
    nodes = [_node_from_record(record, corpus_id) for record in records]

    for node in nodes:
        store.upsert_node(node)

    edges = 0
    for record in records:
        parent_id = record.get("parent_id")
        if parent_id is not None:
            store.upsert_parent(record["id"], parent_id)
            edges += 1

    return IngestCounts(nodes=len(nodes), parent_edges=edges)
