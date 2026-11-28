"""In-memory LegalGraphStore implementation (tests and spikes)."""

from __future__ import annotations

from .port import Node


class InMemoryGraphStore:
    """Dict-backed implementation of the ADR-001 port."""

    def __init__(self) -> None:
        self._nodes: dict[str, Node] = {}
        self._parents: dict[str, str] = {}
        self._by_cite_key: dict[tuple[str, str], str] = {}

    def upsert_node(self, node: Node) -> None:
        key = (node.corpus_id, node.cite_key)
        owner = self._by_cite_key.get(key)
        if owner is not None and owner != node.id:
            raise ValueError(
                f"cite_key {node.cite_key!r} is already used in corpus "
                f"{node.corpus_id!r} by {owner!r}"
            )

        old = self._nodes.get(node.id)
        if old is not None:
            old_key = (old.corpus_id, old.cite_key)
            if self._by_cite_key.get(old_key) == node.id:
                del self._by_cite_key[old_key]

        self._nodes[node.id] = node
        self._by_cite_key[key] = node.id

    def upsert_parent(self, child_id: str, parent_id: str) -> None:
        """Set the one PARENT edge; any previous parent edge is replaced."""
        if child_id == parent_id:
            raise ValueError("a node cannot be its own parent")

        child = self._nodes.get(child_id)
        parent = self._nodes.get(parent_id)
        if child is None:
            raise KeyError(child_id)
        if parent is None:
            raise KeyError(parent_id)
        if child.corpus_id != parent.corpus_id:
            raise ValueError("parent and child must be in the same corpus")

        seen: set[str] = set()
        cursor: str | None = parent_id
        while cursor is not None:
            if cursor == child_id:
                raise ValueError("parent edge would create a cycle")
            if cursor in seen:
                raise ValueError("existing cycle in parent edges")
            seen.add(cursor)
            cursor = self._parents.get(cursor)

        self._parents[child_id] = parent_id

    def get_node(self, id: str) -> Node | None:
        return self._nodes.get(id)

    def get_node_by_cite_key(self, cite_key: str, corpus_id: str) -> Node | None:
        node_id = self._by_cite_key.get((corpus_id, cite_key))
        return None if node_id is None else self._nodes.get(node_id)

    def children(self, node_id: str) -> list[Node]:
        return sorted(
            (
                node
                for node in self._nodes.values()
                if self._parents.get(node.id) == node_id
            ),
            key=lambda node: (node.cite_key, node.id),
        )

    def ancestor_path(self, node_id: str) -> list[Node]:
        if node_id not in self._nodes:
            return []

        path: list[Node] = []
        seen: set[str] = set()
        cursor: str | None = node_id
        while cursor is not None and cursor not in seen:
            node = self._nodes.get(cursor)
            if node is None:
                break
            path.append(node)
            seen.add(cursor)
            cursor = self._parents.get(cursor)
        path.reverse()
        return path

    def search_cite_key(self, prefix: str, corpus_id: str, limit: int) -> list[Node]:
        if limit <= 0:
            return []
        return sorted(
            (
                node
                for node in self._nodes.values()
                if node.corpus_id == corpus_id and node.cite_key.startswith(prefix)
            ),
            key=lambda node: (node.cite_key, node.id),
        )[:limit]
