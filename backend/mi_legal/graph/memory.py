"""In-memory LegalGraphStore implementation (tests and spikes)."""

from __future__ import annotations

import threading
from collections.abc import Iterable, Iterator
from contextlib import contextmanager

from .port import Node


class InMemoryGraphStore:
    """Dict-backed implementation of the ADR-001 port."""

    def __init__(self) -> None:
        self._nodes: dict[str, Node] = {}
        self._parents: dict[str, str] = {}
        self._by_cite_key: dict[tuple[str, str], str] = {}
        self._tx_depth = 0
        self._tx_failed = False
        self._lock = threading.RLock()

    @contextmanager
    def transaction(self) -> Iterator[InMemoryGraphStore]:
        """Snapshot the dicts and restore them if this transaction fails."""
        with self._lock:
            if self._tx_depth:
                self._tx_depth += 1
                try:
                    yield self
                except BaseException:
                    self._tx_failed = True
                    raise
                finally:
                    self._tx_depth -= 1
                return

            snapshot = (
                dict(self._nodes),
                dict(self._parents),
                dict(self._by_cite_key),
            )
            self._tx_depth = 1
            self._tx_failed = False
            try:
                yield self
            except BaseException:
                self._tx_failed = True
                raise
            finally:
                if self._tx_failed:
                    self._nodes, self._parents, self._by_cite_key = snapshot
                self._tx_depth = 0
                self._tx_failed = False

    def _is_linked(self, node_id: str) -> bool:
        return node_id in self._parents or any(
            parent_id == node_id for parent_id in self._parents.values()
        )

    def remove_nodes(self, node_ids: Iterable[str]) -> None:
        """Delete nodes and their edges; reject orphaning a surviving child."""
        with self._lock:
            ids = set(node_ids)
            for node_id in ids:
                for child_id, parent_id in self._parents.items():
                    if parent_id == node_id and child_id not in ids:
                        raise ValueError(
                            f"cannot remove {node_id!r}: "
                            f"child {child_id!r} would be orphaned"
                        )
            for node_id in ids:
                node = self._nodes.pop(node_id, None)
                self._parents.pop(node_id, None)
                if node is not None:
                    key = (node.corpus_id, node.cite_key)
                    if self._by_cite_key.get(key) == node_id:
                        del self._by_cite_key[key]

    def clear_parent(self, child_id: str) -> None:
        with self._lock:
            if child_id not in self._nodes:
                raise KeyError(child_id)
            self._parents.pop(child_id, None)

    def upsert_node(self, node: Node) -> None:
        with self._lock:
            old = self._nodes.get(node.id)
            if (
                old is not None
                and old.corpus_id != node.corpus_id
                and self._is_linked(node.id)
            ):
                raise ValueError(
                    f"cannot move {node.id!r} to corpus {node.corpus_id!r}: "
                    "node has a parent or children"
                )

            key = (node.corpus_id, node.cite_key)
            owner = self._by_cite_key.get(key)
            if owner is not None and owner != node.id:
                raise ValueError(
                    f"cite_key {node.cite_key!r} is already used in corpus "
                    f"{node.corpus_id!r} by {owner!r}"
                )

            if old is not None:
                old_key = (old.corpus_id, old.cite_key)
                if self._by_cite_key.get(old_key) == node.id:
                    del self._by_cite_key[old_key]

            self._nodes[node.id] = node
            self._by_cite_key[key] = node.id

    def upsert_parent(self, child_id: str, parent_id: str) -> None:
        """Set the one PARENT edge; any previous parent edge is replaced."""
        with self._lock:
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
