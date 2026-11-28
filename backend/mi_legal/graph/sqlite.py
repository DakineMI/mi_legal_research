"""SQLite adjacency-list implementation of the ADR-001 port."""

from __future__ import annotations

import functools
import sqlite3
import threading
from typing import Any, Callable, TypeVar

from .port import Node, NodeKind

T = TypeVar("T")


def _locked(method: Callable[..., T]) -> Callable[..., T]:
    """One connection shared with chat routes: serialize access across threads."""

    @functools.wraps(method)
    def wrapper(self: Any, *args: Any, **kwargs: Any) -> T:
        with self._lock:
            return method(self, *args, **kwargs)

    return wrapper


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

-- Chat conversation tables live beside the graph tables, in this same store.
CREATE TABLE IF NOT EXISTS conversations (
    id          TEXT PRIMARY KEY,
    corpus_id   TEXT NOT NULL,
    created_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
    id              TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id),
    role            TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
    text            TEXT NOT NULL,
    status          TEXT CHECK(status IS NULL OR status IN ('answered', 'refused')),
    citations       TEXT NOT NULL DEFAULT '[]',
    created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at);
"""


class SqliteGraphStore:
    """SQLite store. ``parent_id`` is written only via ``upsert_parent``."""

    def __init__(self, path: str = ":memory:") -> None:
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA foreign_keys = ON")
        self._conn.executescript(_SCHEMA)

    @_locked
    def close(self) -> None:
        self._conn.close()

    @property
    @_locked
    def connection(self) -> sqlite3.Connection:
        """The same SQL connection, for the conversation tables in this store."""
        return self._conn

    @property
    def lock(self) -> threading.RLock:
        """Shared lock, used by the conversation repository on this connection."""
        return self._lock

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

    @_locked
    def upsert_node(self, node: Node) -> None:
        try:
            with self._conn:
                conflict = self._conn.execute(
                    "SELECT id FROM nodes WHERE corpus_id = ? AND cite_key = ?",
                    (node.corpus_id, node.cite_key),
                ).fetchone()
                if conflict is not None and conflict["id"] != node.id:
                    raise ValueError(
                        f"cite_key {node.cite_key!r} is already used in corpus "
                        f"{node.corpus_id!r} by {conflict['id']!r}"
                    )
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
            raise ValueError(f"could not upsert node {node.id!r}: {exc}") from exc

    @_locked
    def upsert_parent(self, child_id: str, parent_id: str) -> None:
        """Set the one PARENT edge; any previous parent edge is replaced."""
        with self._conn:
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

    @_locked
    def get_node(self, id: str) -> Node | None:
        row = self._get_row(id)
        return None if row is None else self._row_to_node(row)

    @_locked
    def get_node_by_cite_key(self, cite_key: str, corpus_id: str) -> Node | None:
        row = self._conn.execute(
            "SELECT * FROM nodes WHERE cite_key = ? AND corpus_id = ?",
            (cite_key, corpus_id),
        ).fetchone()
        return None if row is None else self._row_to_node(row)

    @_locked
    def children(self, node_id: str) -> list[Node]:
        rows = self._conn.execute(
            "SELECT * FROM nodes WHERE parent_id = ? ORDER BY cite_key, id",
            (node_id,),
        ).fetchall()
        return [self._row_to_node(row) for row in rows]

    @_locked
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

    @_locked
    def search_cite_key(self, prefix: str, corpus_id: str, limit: int) -> list[Node]:
        if limit <= 0:
            return []
        # substr(...) = ? keeps '%' and '_' literal (no LIKE wildcards).
        rows = self._conn.execute(
            """
            SELECT * FROM nodes
            WHERE corpus_id = ? AND substr(cite_key, 1, length(?)) = ?
            ORDER BY cite_key, id
            LIMIT ?
            """,
            (corpus_id, prefix, prefix, limit),
        ).fetchall()
        return [self._row_to_node(row) for row in rows]
