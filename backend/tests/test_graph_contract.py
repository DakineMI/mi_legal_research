"""One contract suite, run against both LegalGraphStore implementations."""

from __future__ import annotations

from dataclasses import fields

import pytest

from mi_legal.graph import (
    DEFAULT_CORPUS_ID,
    InMemoryGraphStore,
    LegalGraphStore,
    Node,
    NodeKind,
    SqliteGraphStore,
)

OTHER_CORPUS = "other-corpus"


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


def node(
    node_id: str,
    cite_key: str,
    *,
    kind: NodeKind = NodeKind.Section,
    corpus_id: str = DEFAULT_CORPUS_ID,
    title: str | None = None,
    text: str | None = None,
    source_uri: str | None = None,
    version_tag: str | None = None,
) -> Node:
    return Node(
        id=node_id,
        kind=kind,
        cite_key=cite_key,
        title=title or cite_key,
        text=text,
        corpus_id=corpus_id,
        source_uri=source_uri,
        version_tag=version_tag,
    )


def test_node_field_names_exact() -> None:
    assert {field.name for field in fields(Node)} == {
        "id",
        "kind",
        "cite_key",
        "title",
        "text",
        "corpus_id",
        "source_uri",
        "version_tag",
    }


def test_protocol_conformance(store: LegalGraphStore) -> None:
    assert isinstance(store, LegalGraphStore)


def test_upsert_get_roundtrip_all_fields(store: LegalGraphStore) -> None:
    full = node(
        "full",
        "MCL 750.316",
        title="First degree murder",
        text="Sec. 316. Verbatim text here.",
        source_uri="https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-750-316",
        version_tag="fixture-2026-11-28",
    )
    store.upsert_node(full)
    assert store.get_node("full") == full

    defaults = node("defaults", "MCL 750.317")
    store.upsert_node(defaults)
    fetched = store.get_node("defaults")
    assert fetched is not None
    assert fetched.text is None
    assert fetched.source_uri is None
    assert fetched.version_tag is None
    assert fetched.corpus_id == DEFAULT_CORPUS_ID


def test_get_node_unknown(store: LegalGraphStore) -> None:
    assert store.get_node("nope") is None


def test_children_order_and_empty(store: LegalGraphStore) -> None:
    root = node("root", "MI", kind=NodeKind.Corpus)
    store.upsert_node(root)
    assert store.children("root") == []
    assert store.children("nope") == []

    for child_id, cite_key in [
        ("c2", "MCL 750.2"),
        ("c1", "MCL 750.1"),
        ("c3", "MCL 750.3"),
    ]:
        store.upsert_node(node(child_id, cite_key))
        store.upsert_parent(child_id, "root")

    assert [child.id for child in store.children("root")] == ["c1", "c2", "c3"]


def test_reparenting_replaces_old_parent(store: LegalGraphStore) -> None:
    for node_id, cite_key in [
        ("a", "A"),
        ("b", "B"),
        ("child", "C"),
    ]:
        store.upsert_node(node(node_id, cite_key))

    store.upsert_parent("child", "a")
    assert [child.id for child in store.children("a")] == ["child"]
    assert store.children("b") == []

    store.upsert_parent("child", "b")
    assert store.children("a") == []
    assert [child.id for child in store.children("b")] == ["child"]
    assert [item.id for item in store.ancestor_path("child")] == ["b", "child"]


def test_self_parent_rejected(store: LegalGraphStore) -> None:
    store.upsert_node(node("solo", "SOLO"))
    with pytest.raises(ValueError):
        store.upsert_parent("solo", "solo")


def test_cycle_rejected(store: LegalGraphStore) -> None:
    for node_id in ("a", "b", "c"):
        store.upsert_node(node(node_id, node_id.upper()))
    store.upsert_parent("b", "a")
    store.upsert_parent("c", "b")

    with pytest.raises(ValueError):
        store.upsert_parent("a", "c")
    with pytest.raises(ValueError):
        store.upsert_parent("a", "b")

    assert [item.id for item in store.ancestor_path("c")] == ["a", "b", "c"]


def test_unknown_ids_rejected(store: LegalGraphStore) -> None:
    store.upsert_node(node("known", "KNOWN"))
    with pytest.raises(KeyError):
        store.upsert_parent("known", "missing")
    with pytest.raises(KeyError):
        store.upsert_parent("missing", "known")


def test_cross_corpus_parent_rejected(store: LegalGraphStore) -> None:
    store.upsert_node(node("child", "SAME"))
    store.upsert_node(node("parent", "OTHER", corpus_id=OTHER_CORPUS))
    with pytest.raises(ValueError):
        store.upsert_parent("child", "parent")


def test_ancestor_path_order_includes_self(store: LegalGraphStore) -> None:
    root = node("root", "MI", kind=NodeKind.Corpus)
    division = node("div", "MCL 750", kind=NodeKind.Division)
    leaf = node("leaf", "MCL 750.316")
    for item in (leaf, division, root):
        store.upsert_node(item)
    store.upsert_parent("div", "root")
    store.upsert_parent("leaf", "div")

    assert [item.id for item in store.ancestor_path("leaf")] == [
        "root",
        "div",
        "leaf",
    ]
    assert store.ancestor_path("root") == [root]
    assert store.ancestor_path("missing") == []


def test_cite_key_uniqueness_is_per_corpus(store: LegalGraphStore) -> None:
    first = node("first", "MCL 750.316")
    store.upsert_node(first)

    twin = node("twin", "MCL 750.316", corpus_id=OTHER_CORPUS)
    store.upsert_node(twin)
    assert store.get_node_by_cite_key("MCL 750.316", OTHER_CORPUS) == twin

    conflict = node("conflict", "MCL 750.316")
    with pytest.raises(ValueError):
        store.upsert_node(conflict)

    updated = node("first", "MCL 750.317", title="Updated")
    store.upsert_node(updated)
    assert store.get_node("first") == updated
    assert store.get_node_by_cite_key("MCL 750.316", DEFAULT_CORPUS_ID) is None
    store.upsert_node(node("reused", "MCL 750.316"))
    assert store.get_node_by_cite_key("MCL 750.316", DEFAULT_CORPUS_ID) is not None


def test_get_node_by_cite_key_is_scoped(store: LegalGraphStore) -> None:
    store.upsert_node(node("here", "MCR 2.116"))
    store.upsert_node(node("there", "MCR 2.116", corpus_id=OTHER_CORPUS))

    assert store.get_node_by_cite_key("MCR 2.116", DEFAULT_CORPUS_ID).id == "here"  # type: ignore[union-attr]
    assert store.get_node_by_cite_key("MCR 2.116", OTHER_CORPUS).id == "there"  # type: ignore[union-attr]
    assert store.get_node_by_cite_key("MCR 2.116", "unknown-corpus") is None
    assert store.get_node_by_cite_key("MCR 2.999", DEFAULT_CORPUS_ID) is None


def test_search_cite_key_prefix_scope_limit_and_order(store: LegalGraphStore) -> None:
    for node_id, cite_key, corpus_id in [
        ("a", "MCL 750.10", DEFAULT_CORPUS_ID),
        ("b", "MCL 750.1", DEFAULT_CORPUS_ID),
        ("c", "MCL 750.2", DEFAULT_CORPUS_ID),
        ("d", "MCR 2.116", DEFAULT_CORPUS_ID),
        ("e", "MCL 750.100", OTHER_CORPUS),
    ]:
        store.upsert_node(node(node_id, cite_key, corpus_id=corpus_id))

    assert [
        item.id for item in store.search_cite_key("MCL 750.1", DEFAULT_CORPUS_ID, 10)
    ] == ["b", "a"]
    assert [
        item.id for item in store.search_cite_key("MCL 750.1", DEFAULT_CORPUS_ID, 1)
    ] == ["b"]
    assert [
        item.id for item in store.search_cite_key("MCL 750.1", OTHER_CORPUS, 10)
    ] == ["e"]
    assert store.search_cite_key("MCL 750.1", "unknown-corpus", 10) == []
    assert store.search_cite_key("MCL 999", DEFAULT_CORPUS_ID, 10) == []
    assert store.search_cite_key("MCL 750.1", DEFAULT_CORPUS_ID, 0) == []
    assert store.search_cite_key("", DEFAULT_CORPUS_ID, 10) == [
        store.get_node(item_id) for item_id in ("b", "a", "c", "d")
    ]


def test_search_cite_key_wildcards_are_literal(store: LegalGraphStore) -> None:
    for node_id, cite_key in [
        ("percent", "MCL %1"),
        ("underscore", "MCL _1"),
        ("plain", "MCL X1"),
    ]:
        store.upsert_node(node(node_id, cite_key))

    assert [
        item.id for item in store.search_cite_key("MCL %", DEFAULT_CORPUS_ID, 10)
    ] == ["percent"]
    assert [
        item.id for item in store.search_cite_key("MCL _", DEFAULT_CORPUS_ID, 10)
    ] == ["underscore"]
