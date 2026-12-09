"""SQLite adjacency-list implementation of the ADR-001 port."""

from __future__ import annotations

import sqlite3
from collections.abc import Iterable, Iterator
from contextlib import contextmanager

from .port import Node, NodeKind

_SCHEMA = """
CREATE TABLE IF NOT EXISTS nodes (
    id          TEXT PRIMARY KEY,
    kind        TEXT NOT NULL CHECK(kind IN ('Corpus', 'Division', 'Section', 'CourtRule')),
    cite_key    TEXT NOT NULL,
    title       TEXT NOT NULL,
    text        TEXT,
    corpus_id   TEXT NOT NULL,
    source_uri  TEXT,
    version_tag TEXT,
    parent_id   TEXT REFERENCES nodes(id),
    UNIQUE(corpus_id, cite_key)
);
CREATE INDEX IF NOT EXISTS idx_nodes_parent_id ON nodes(parent_id);
CREATE INDEX IF NOT EXISTS idx_nodes_corpus_cite_key ON nodes(corpus_id, cite_key);
CREATE UNIQUE INDEX IF NOT EXISTS idx_nodes_corpus_cite_key_unique
    ON nodes(corpus_id, cite_key);
"""


def _cite_key_conflict(node: Node, owner_id: str) -> ValueError:
    return ValueError(
        f"cite_key {node.cite_key!r} is already used in corpus "
        f"{node.corpus_id!r} by {owner_id!r}"
    )


class SqliteGraphStore:
    """SQLite store. ``parent_id`` is written only via ``upsert_parent``."""

    def __init__(self, path: str = ":memory:") -> None:
        self._conn = sqlite3.connect(path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA foreign_keys = ON")
        self._conn.execute("PRAGMA busy_timeout = 10000")
        self._conn.executescript(_SCHEMA)
        self._tx_depth = 0
        self._tx_failed = False

    @contextmanager
    def transaction(self) -> Iterator[SqliteGraphStore]:
        """One real SQLite transaction; nested calls join the outer one."""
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

        self._tx_depth = 1
        self._tx_failed = False
        self._conn.execute("BEGIN IMMEDIATE")
        try:
            yield self
        except BaseException:
            self._tx_failed = True
            raise
        finally:
            try:
                if self._tx_failed:
                    self._conn.rollback()
                else:
                    self._conn.commit()
            finally:
                self._tx_depth = 0
                self._tx_failed = False

    @contextmanager
    def _auto_tx(self) -> Iterator[None]:
        """Take a write lock for standalone writes; outer transactions own theirs."""
        if self._tx_depth:
            yield
            return

        self._conn.execute("BEGIN IMMEDIATE")
        try:
            yield
        except BaseException:
            self._conn.rollback()
            raise
        else:
            self._conn.commit()

    def remove_nodes(self, node_ids: Iterable[str]) -> None:
        """Delete nodes and their edges; reject orphaning a surviving child."""
        ids = set(node_ids)
        with self._auto_tx():
            for node_id in ids:
                for child in self._conn.execute(
                    "SELECT id FROM nodes WHERE parent_id = ?", (node_id,)
                ).fetchall():
                    if child["id"] not in ids:
                        raise ValueError(
                            f"cannot remove {node_id!r}: "
                            f"child {child['id']!r} would be orphaned"
                        )
            for node_id in ids:
                self._conn.execute(
                    "UPDATE nodes SET parent_id = NULL WHERE parent_id = ?", (node_id,)
                )
                self._conn.execute("DELETE FROM nodes WHERE id = ?", (node_id,))

    def clear_parent(self, child_id: str) -> None:
        with self._auto_tx():
            if self._get_row(child_id) is None:
                raise KeyError(child_id)
            self._conn.execute(
                "UPDATE nodes SET parent_id = NULL WHERE id = ?", (child_id,)
            )

    def close(self) -> None:
        self._conn.close()

    def __enter__(self) -> SqliteGraphStore:
        return self

    def __exit__(self, exc_type: object, exc: object, tb: object) -> None:
        self.close()

    def _row_to_node(self, row: sqlite3.Row) -> Node:
        return Node(
            id=row["id"],
            kind=NodeKind(row["kind"]),
            cite_key=row["cite_key"],
            title=row["title"],
            corpus_id=row["corpus_id"],
            text=row["text"],
            source_uri=row["source_uri"],
            version_tag=row["version_tag"],
        )

    def _get_row(self, node_id: str) -> sqlite3.Row | None:
        return self._conn.execute(
            "SELECT * FROM nodes WHERE id = ?", (node_id,)
        ).fetchone()

    def _is_linked(self, node_id: str) -> bool:
        row = self._get_row(node_id)
        if row is None or row["parent_id"] is not None:
            return row is not None
        return (
            self._conn.execute(
                "SELECT 1 FROM nodes WHERE parent_id = ? LIMIT 1", (node_id,)
            ).fetchone()
            is not None
        )

    def upsert_node(self, node: Node) -> None:
        try:
            with self._auto_tx():
                old = self._get_row(node.id)
                if (
                    old is not None
                    and old["corpus_id"] != node.corpus_id
                    and self._is_linked(node.id)
                ):
                    raise ValueError(
                        f"cannot move {node.id!r} to corpus {node.corpus_id!r}: "
                        "node has a parent or children"
                    )

                conflict = self._conn.execute(
                    "SELECT id FROM nodes WHERE corpus_id = ? AND cite_key = ?",
                    (node.corpus_id, node.cite_key),
                ).fetchone()
                if conflict is not None and conflict["id"] != node.id:
                    raise _cite_key_conflict(node, conflict["id"])

                self._conn.execute(
                    """
                    INSERT INTO nodes
                        (id, kind, cite_key, title, text, corpus_id, source_uri, version_tag)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        kind = excluded.kind,
                        cite_key = excluded.cite_key,
                        title = excluded.title,
                        text = excluded.text,
                        corpus_id = excluded.corpus_id,
                        source_uri = excluded.source_uri,
                        version_tag = excluded.version_tag
                    """,
                    (
                        node.id,
                        node.kind.value,
                        node.cite_key,
                        node.title,
                        node.text,
                        node.corpus_id,
                        node.source_uri,
                        node.version_tag,
                    ),
                )
        except sqlite3.IntegrityError as exc:
            conflict = self._conn.execute(
                "SELECT id FROM nodes WHERE corpus_id = ? AND cite_key = ?",
                (node.corpus_id, node.cite_key),
            ).fetchone()
            if conflict is not None and conflict["id"] != node.id:
                raise _cite_key_conflict(node, conflict["id"]) from exc
            raise ValueError(f"could not upsert node {node.id!r}: {exc}") from exc

    def upsert_parent(self, child_id: str, parent_id: str) -> None:
        """Set the one PARENT edge; any previous parent edge is replaced."""
        with self._auto_tx():
            if child_id == parent_id:
                raise ValueError("a node cannot be its own parent")

            child = self._get_row(child_id)
            parent = self._get_row(parent_id)
            if child is None:
                raise KeyError(child_id)
            if parent is None:
                raise KeyError(parent_id)
            if child["corpus_id"] != parent["corpus_id"]:
                raise ValueError("parent and child must be in the same corpus")

            seen: set[str] = set()
            cursor: str | None = parent_id
            while cursor is not None:
                if cursor == child_id:
                    raise ValueError("parent edge would create a cycle")
                if cursor in seen:
                    raise ValueError("existing cycle in parent edges")
                seen.add(cursor)
                row = self._get_row(cursor)
                if row is None:
                    break
                cursor = row["parent_id"]

            self._conn.execute(
                "UPDATE nodes SET parent_id = ? WHERE id = ?", (parent_id, child_id)
            )

    def get_node(self, id: str) -> Node | None:
        row = self._get_row(id)
        return None if row is None else self._row_to_node(row)

    def get_node_by_cite_key(self, cite_key: str, corpus_id: str) -> Node | None:
        row = self._conn.execute(
            "SELECT * FROM nodes WHERE cite_key = ? AND corpus_id = ?",
            (cite_key, corpus_id),
        ).fetchone()
        return None if row is None else self._row_to_node(row)

    def children(self, node_id: str) -> list[Node]:
        rows = self._conn.execute(
            "SELECT * FROM nodes WHERE parent_id = ? ORDER BY cite_key, id",
            (node_id,),
        ).fetchall()
        return [self._row_to_node(row) for row in rows]

    def ancestor_path(self, node_id: str) -> list[Node]:
        path: list[Node] = []
        seen: set[str] = set()
        cursor: str | None = node_id
        while cursor is not None and cursor not in seen:
            row = self._get_row(cursor)
            if row is None:
                return []
            path.append(self._row_to_node(row))
            seen.add(cursor)
            cursor = row["parent_id"]
        path.reverse()
        return path

    def search_cite_key(self, prefix: str, corpus_id: str, limit: int) -> list[Node]:
        if limit <= 0:
            return []
        # Filter in Python so embedded NULs (and LIKE/GLOB metacharacters) stay literal.
        rows = self._conn.execute(
            "SELECT * FROM nodes WHERE corpus_id = ? ORDER BY cite_key, id",
            (corpus_id,),
        ).fetchall()
        return [
            self._row_to_node(row) for row in rows if row["cite_key"].startswith(prefix)
        ][:limit]
