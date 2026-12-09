"""Fixture loader. All writes go through the LegalGraphStore extensions."""

from __future__ import annotations

import json
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from mi_legal.graph import Node, NodeKind, TransactionalGraphStore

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
    if "corpus_id" not in record:
        raise ValueError(
            f"record {record['id']!r} is missing corpus_id "
            f"(record corpus {None!r}, fixture corpus {corpus_id!r})"
        )
    if record["corpus_id"] != corpus_id:
        raise ValueError(
            f"record {record['id']!r} has corpus_id {record['corpus_id']!r} "
            f"but fixture corpus_id is {corpus_id!r}"
        )
    return Node(
        id=record["id"],
        kind=NodeKind(record["kind"]),
        cite_key=record["cite_key"],
        title=record["title"],
        corpus_id=record["corpus_id"],
        text=record.get("text"),
        source_uri=record.get("source_uri"),
        version_tag=record.get("version_tag"),
    )


def ingest_fixture(
    store: TransactionalGraphStore, fixture_path: str | Path | None = None
) -> IngestCounts:
    """Reconcile the corpus to the fixture in one all-or-nothing transaction.

    Every record is validated before the first write. Nodes absent from the
    fixture are removed along with their edges; records with an explicit
    ``parent_id: null`` detach from any previous parent.
    """
    data = load_fixture(fixture_path)
    corpus_id = data["corpus_id"]
    records = data["nodes"]

    nodes: list[Node] = []
    parents: list[tuple[str, str | None]] = []
    desired_ids: set[str] = set()
    for record in records:
        node = _node_from_record(record, corpus_id)
        if "parent_id" not in record:
            raise ValueError(f"record {node.id!r} is missing parent_id")
        nodes.append(node)
        desired_ids.add(node.id)
        parents.append((node.id, record["parent_id"]))

    with store.transaction():
        # Detach fixture nodes first; every surviving edge is rebuilt below.
        for child_id, _ in parents:
            existing = store.get_node(child_id)
            if existing is not None and existing.corpus_id == corpus_id:
                store.clear_parent(child_id)

        stale_ids = {
            node.id
            for node in store.search_cite_key("", corpus_id, sys.maxsize)
            if node.id not in desired_ids
        }
        store.remove_nodes(stale_ids)

        for node in nodes:
            store.upsert_node(node)

        edges = 0
        for child_id, parent_id in parents:
            if parent_id is not None:
                store.upsert_parent(child_id, parent_id)
                edges += 1

    return IngestCounts(nodes=len(nodes), parent_edges=edges)
