"""Regressions: required corpus_id, atomic ingest, and re-ingest reconciliation."""

from __future__ import annotations

import json
import re
import threading
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from mi_legal.graph import (
    InMemoryGraphStore,
    Node,
    NodeKind,
    SqliteGraphStore,
    TransactionalGraphStore,
)
from mi_legal.ingest import ingest_fixture, load_fixture

CORPUS_ID = "test-corpus"
OTHER_CORPUS = "other-corpus"


def node_ids(corpus_id: str = CORPUS_ID) -> tuple[str, str, str, str]:
    slug = corpus_id.replace("-", "_")
    return (
        f"{slug}-root",
        f"{slug}-parent",
        f"{slug}-leaf-a",
        f"{slug}-leaf-b",
    )


def base_fixture(corpus_id: str = CORPUS_ID) -> dict[str, Any]:
    root_id, parent_id, leaf_a_id, leaf_b_id = node_ids(corpus_id)

    def record(
        node_id: str, kind: str, cite_key: str, parent: str | None
    ) -> dict[str, Any]:
        return {
            "id": node_id,
            "kind": kind,
            "cite_key": cite_key,
            "title": cite_key,
            "corpus_id": corpus_id,
            "parent_id": parent,
        }

    return {
        "corpus_id": corpus_id,
        "nodes": [
            record(root_id, "Corpus", "ROOT", None),
            record(parent_id, "Division", "PARENT", root_id),
            record(leaf_a_id, "Section", "A", parent_id),
            record(leaf_b_id, "Section", "B", parent_id),
        ],
    }


def fixture_file(tmp_path: Path, name: str, data: dict[str, Any]) -> Path:
    path = tmp_path / name
    path.write_text(json.dumps(data), encoding="utf-8")
    return path


def record_for(data: dict[str, Any], node_id: str) -> dict[str, Any]:
    return next(item for item in data["nodes"] if item["id"] == node_id)


def ids_in_corpus(
    store: TransactionalGraphStore, corpus_id: str = CORPUS_ID
) -> list[str]:
    return [node.id for node in store.search_cite_key("", corpus_id, 100)]


@pytest.fixture(params=["memory", "sqlite"])
def store(request: pytest.FixtureRequest, tmp_path: Path):
    if request.param == "memory":
        yield InMemoryGraphStore()
        return

    sqlite_store = SqliteGraphStore(str(tmp_path / "graph.db"))
    try:
        yield sqlite_store
    finally:
        sqlite_store.close()


@pytest.mark.parametrize(
    ("bad_corpus_id", "expected_text"),
    [(OTHER_CORPUS, OTHER_CORPUS), (None, "None")],
)
def test_record_corpus_id_must_match_fixture(
    store: TransactionalGraphStore,
    tmp_path: Path,
    bad_corpus_id: str | None,
    expected_text: str,
) -> None:
    data = base_fixture()
    leaf_a_id = node_ids()[2]
    record = record_for(data, leaf_a_id)
    if bad_corpus_id is None:
        del record["corpus_id"]
    else:
        record["corpus_id"] = bad_corpus_id

    with pytest.raises(ValueError) as exc:
        ingest_fixture(store, fixture_file(tmp_path, "bad-corpus.json", data))

    message = str(exc.value)
    assert leaf_a_id in message
    assert expected_text in message
    assert CORPUS_ID in message
    assert ids_in_corpus(store) == []


def test_failed_ingest_rolls_back_all_writes(
    store: TransactionalGraphStore, tmp_path: Path
) -> None:
    data = base_fixture()
    record_for(data, node_ids()[2])["parent_id"] = "missing-parent"
    path = fixture_file(tmp_path, "bad-edge.json", data)

    with pytest.raises(KeyError):
        ingest_fixture(store, path)

    root_id = node_ids()[0]
    assert store.get_node(root_id) is None
    assert ids_in_corpus(store) == []
    assert store.children(root_id) == []

    if isinstance(store, SqliteGraphStore):
        with SqliteGraphStore(str(tmp_path / "graph.db")) as reopened:
            assert reopened.get_node(root_id) is None
            assert ids_in_corpus(reopened) == []
            assert reopened.children(root_id) == []


def test_reingest_removes_dropped_node(
    store: TransactionalGraphStore, tmp_path: Path
) -> None:
    ingest_fixture(store, fixture_file(tmp_path, "full.json", base_fixture()))
    root_id, parent_id, leaf_a_id, leaf_b_id = node_ids()

    reduced = base_fixture()
    reduced["nodes"] = [item for item in reduced["nodes"] if item["id"] != leaf_b_id]
    ingest_fixture(store, fixture_file(tmp_path, "reduced.json", reduced))

    assert store.get_node_by_cite_key("B", CORPUS_ID) is None
    assert leaf_b_id not in ids_in_corpus(store)
    assert [child.id for child in store.children(parent_id)] == [leaf_a_id]
    assert store.children(root_id)[0].id == parent_id
    assert store.get_node_by_cite_key("A", CORPUS_ID) is not None


def test_reingest_leaves_other_corpus_untouched(
    store: TransactionalGraphStore, tmp_path: Path
) -> None:
    ingest_fixture(store, fixture_file(tmp_path, "here.json", base_fixture(CORPUS_ID)))
    ingest_fixture(
        store, fixture_file(tmp_path, "there.json", base_fixture(OTHER_CORPUS))
    )

    reduced = base_fixture(CORPUS_ID)
    reduced["nodes"] = [
        item for item in reduced["nodes"] if item["id"] != node_ids()[2]
    ]
    ingest_fixture(store, fixture_file(tmp_path, "here-reduced.json", reduced))

    assert store.get_node_by_cite_key("A", CORPUS_ID) is None
    assert set(ids_in_corpus(store, OTHER_CORPUS)) == set(node_ids(OTHER_CORPUS))
    for cite_key in ("ROOT", "PARENT", "A", "B"):
        assert store.get_node_by_cite_key(cite_key, OTHER_CORPUS) is not None


def test_explicit_null_root_detaches_previous_parent(
    store: TransactionalGraphStore, tmp_path: Path
) -> None:
    ingest_fixture(store, fixture_file(tmp_path, "full.json", base_fixture()))
    parent_id, leaf_a_id = node_ids()[1], node_ids()[2]

    detached = base_fixture()
    record_for(detached, leaf_a_id)["parent_id"] = None
    ingest_fixture(store, fixture_file(tmp_path, "detached.json", detached))

    assert store.get_node_by_cite_key("A", CORPUS_ID) is not None
    assert [child.id for child in store.children(parent_id)] == [node_ids()[3]]
    assert [item.id for item in store.ancestor_path(leaf_a_id)] == [leaf_a_id]


def test_missing_parent_id_is_rejected_before_writes(
    store: TransactionalGraphStore, tmp_path: Path
) -> None:
    data = base_fixture()
    del record_for(data, node_ids()[2])["parent_id"]

    with pytest.raises(ValueError, match=node_ids()[2]):
        ingest_fixture(store, fixture_file(tmp_path, "missing-parent.json", data))

    assert ids_in_corpus(store) == []


def test_transaction_rolls_back_on_exception(store: TransactionalGraphStore) -> None:
    with pytest.raises(RuntimeError):
        with store.transaction():
            store.upsert_node(
                Node(
                    id="rollback",
                    kind=NodeKind.Section,
                    cite_key="ROLLBACK",
                    title="Rollback",
                    corpus_id=CORPUS_ID,
                )
            )
            raise RuntimeError("boom")

    assert store.get_node("rollback") is None


def test_nested_transaction_keeps_store_usable(store: TransactionalGraphStore) -> None:
    nested = Node(
        id="nested",
        kind=NodeKind.Section,
        cite_key="NESTED",
        title="Nested",
        corpus_id=CORPUS_ID,
    )
    after = Node(
        id="after",
        kind=NodeKind.Section,
        cite_key="AFTER",
        title="After",
        corpus_id=CORPUS_ID,
    )

    with store.transaction():
        with store.transaction():
            store.upsert_node(nested)
        assert store.get_node("nested") == nested
    assert store.get_node("nested") == nested

    store.upsert_node(after)
    assert store.get_node("after") == after


def make_node(node_id: str, cite_key: str, corpus_id: str = CORPUS_ID) -> Node:
    return Node(
        id=node_id,
        kind=NodeKind.Section,
        cite_key=cite_key,
        title=cite_key,
        corpus_id=corpus_id,
    )


def write_connections(
    store: TransactionalGraphStore, tmp_path: Path, count: int
) -> list[TransactionalGraphStore]:
    if not isinstance(store, SqliteGraphStore):
        return [store] * count
    return [SqliteGraphStore(str(tmp_path / "graph.db")) for _ in range(count)]


def run_threaded(
    actions: list[tuple[Any, ...]], call: Callable[..., None]
) -> list[BaseException | None]:
    gate = threading.Event()
    outcomes: list[BaseException | None] = []

    def run(*args: Any) -> None:
        try:
            gate.wait(timeout=10)
            call(*args)
        except BaseException as exc:
            outcomes.append(exc)
        else:
            outcomes.append(None)

    threads = [threading.Thread(target=run, args=args, daemon=True) for args in actions]
    for thread in threads:
        thread.start()
    gate.set()
    for thread in threads:
        thread.join(timeout=15)
    assert all(not thread.is_alive() for thread in threads)
    return outcomes


def test_linked_child_cannot_change_corpus(store: TransactionalGraphStore) -> None:
    parent_id, leaf_a_id = node_ids()[1], node_ids()[2]
    store.upsert_node(make_node(parent_id, "PARENT"))
    store.upsert_node(make_node(leaf_a_id, "A"))
    store.upsert_parent(leaf_a_id, parent_id)

    with pytest.raises(ValueError, match="cannot move"):
        store.upsert_node(make_node(leaf_a_id, "A", OTHER_CORPUS))

    moved = store.get_node(leaf_a_id)
    assert moved is not None and moved.corpus_id == CORPUS_ID
    assert store.get_node_by_cite_key("A", CORPUS_ID) == moved
    assert store.get_node_by_cite_key("A", OTHER_CORPUS) is None


def test_linked_parent_cannot_change_corpus(store: TransactionalGraphStore) -> None:
    parent_id, leaf_a_id = node_ids()[1], node_ids()[2]
    store.upsert_node(make_node(parent_id, "PARENT"))
    store.upsert_node(make_node(leaf_a_id, "A"))
    store.upsert_parent(leaf_a_id, parent_id)

    with pytest.raises(ValueError, match="cannot move"):
        store.upsert_node(make_node(parent_id, "PARENT", OTHER_CORPUS))

    moved = store.get_node(parent_id)
    assert moved is not None and moved.corpus_id == CORPUS_ID
    assert [child.id for child in store.children(parent_id)] == [leaf_a_id]


def test_unlinked_node_may_change_corpus(store: TransactionalGraphStore) -> None:
    node_id = "unlinked"
    store.upsert_node(make_node(node_id, "UNLINKED"))

    store.upsert_node(make_node(node_id, "UNLINKED", OTHER_CORPUS))

    moved = store.get_node(node_id)
    assert moved is not None and moved.corpus_id == OTHER_CORPUS
    assert store.get_node_by_cite_key("UNLINKED", CORPUS_ID) is None
    assert store.get_node_by_cite_key("UNLINKED", OTHER_CORPUS) == moved


def test_opposite_parent_assignments_serialize(
    store: TransactionalGraphStore, tmp_path: Path
) -> None:
    child_id, parent_id = "race-child", "race-parent"
    store.upsert_node(make_node(child_id, "CHILD"))
    store.upsert_node(make_node(parent_id, "PARENT"))

    writers = write_connections(store, tmp_path, 2)
    try:
        outcomes = run_threaded(
            [
                (writers[0], child_id, parent_id),
                (writers[1], parent_id, child_id),
            ],
            lambda writer, child, parent: writer.upsert_parent(child, parent),
        )
    finally:
        for writer in writers[1:]:
            if isinstance(writer, SqliteGraphStore):
                writer.close()

    assert outcomes.count(None) == 1
    for outcome in outcomes:
        if outcome is not None:
            assert isinstance(outcome, ValueError)
            assert "cycle" in str(outcome).lower()
    assert len(store.ancestor_path(child_id)) <= 2
    assert len(store.ancestor_path(parent_id)) <= 2


def test_concurrent_same_cite_key_has_one_winner(
    store: TransactionalGraphStore, tmp_path: Path
) -> None:
    writers = write_connections(store, tmp_path, 4)
    try:
        outcomes = run_threaded(
            [(writer, f"winner-{index}") for index, writer in enumerate(writers)],
            lambda writer, node_id: writer.upsert_node(make_node(node_id, "SAME")),
        )
    finally:
        for writer in writers[1:]:
            if isinstance(writer, SqliteGraphStore):
                writer.close()

    assert outcomes.count(None) == 1
    for outcome in outcomes:
        if outcome is not None:
            assert isinstance(outcome, ValueError)
            assert "already used" in str(outcome)

    found = store.search_cite_key("SAME", CORPUS_ID, 100)
    assert len(found) == 1
    assert found[0].id.startswith("winner-")


def test_prefix_search_preserves_embedded_nul(store: TransactionalGraphStore) -> None:
    nul_key = "MCL\x00750.316"
    store.upsert_node(make_node("nul-node", nul_key))
    store.upsert_node(make_node("plain-node", "MCL 750.316"))

    assert [item.id for item in store.search_cite_key("MCL\x00", CORPUS_ID, 10)] == [
        "nul-node"
    ]
    assert [item.id for item in store.search_cite_key("MCL\x0075", CORPUS_ID, 10)] == [
        "nul-node"
    ]
    assert store.get_node_by_cite_key(nul_key, CORPUS_ID) is not None
    assert len(store.search_cite_key("MCL", CORPUS_ID, 10)) == 2


def test_fixture_text_has_no_foreign_rule_headings() -> None:
    fixture = load_fixture()
    for node in fixture["nodes"]:
        cite_key = node["cite_key"]
        if not cite_key.startswith("MCR "):
            continue
        own_rule = cite_key.removeprefix("MCR ")
        for heading in re.findall(r"(?:Rule|Subchapter)\s+(\d+\.\d+)", node["text"]):
            assert heading == own_rule

    rule_2119 = next(
        node for node in fixture["nodes"] if node["cite_key"] == "MCR 2.119"
    )
    for foreign_heading in ("Subchapter 2.200", "Rule 2.201", "Rule 2.209"):
        assert foreign_heading not in rule_2119["text"]
