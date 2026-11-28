"""Conversation persistence beside the graph tables in the same SQL store.

The tables are declared in ``graph/sqlite.py``; this module only reads and
writes them through that store's existing SQLite connection.
"""

from __future__ import annotations

import functools
import json
import sqlite3
import threading
from dataclasses import dataclass
from typing import Any, Callable, Protocol, TypeVar, runtime_checkable

T = TypeVar("T")


def _locked(method: Callable[..., T]) -> Callable[..., T]:
    @functools.wraps(method)
    def wrapper(self: Any, *args: Any, **kwargs: Any) -> T:
        with self._lock:
            return method(self, *args, **kwargs)

    return wrapper


@dataclass(frozen=True)
class Conversation:
    id: str
    corpus_id: str
    created_at: str


@dataclass(frozen=True)
class MessageRecord:
    id: str
    conversation_id: str
    role: str
    text: str
    status: str | None
    citations: list[dict[str, Any]]
    created_at: str


@runtime_checkable
class ConversationStore(Protocol):
    def create_conversation(self, conversation_id: str, corpus_id: str) -> None: ...

    def get_conversation(self, conversation_id: str) -> Conversation | None: ...

    def add_message(
        self,
        message_id: str,
        conversation_id: str,
        role: str,
        text: str,
        status: str | None,
        citations: list[dict[str, Any]],
        created_at: str,
    ) -> None: ...

    def recent_messages(
        self, conversation_id: str, limit: int = 6
    ) -> list[MessageRecord]: ...


class SqliteConversationStore:
    """Conversation history in the same database connection as the graph."""

    def __init__(
        self,
        connection: sqlite3.Connection,
        lock: threading.RLock | None = None,
    ) -> None:
        self._conn = connection
        self._lock = lock or threading.RLock()

    @_locked
    def create_conversation(self, conversation_id: str, corpus_id: str) -> None:
        with self._conn:
            self._conn.execute(
                "INSERT INTO conversations (id, corpus_id, created_at) "
                "VALUES (?, ?, datetime('now'))",
                (conversation_id, corpus_id),
            )

    @_locked
    def get_conversation(self, conversation_id: str) -> Conversation | None:
        row = self._conn.execute(
            "SELECT id, corpus_id, created_at FROM conversations WHERE id = ?",
            (conversation_id,),
        ).fetchone()
        if row is None:
            return None
        return Conversation(
            id=row["id"], corpus_id=row["corpus_id"], created_at=row["created_at"]
        )

    @_locked
    def add_message(
        self,
        message_id: str,
        conversation_id: str,
        role: str,
        text: str,
        status: str | None,
        citations: list[dict[str, Any]],
        created_at: str,
    ) -> None:
        with self._conn:
            self._conn.execute(
                """
                INSERT INTO messages
                    (id, conversation_id, role, text, status, citations, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    message_id,
                    conversation_id,
                    role,
                    text,
                    status,
                    json.dumps(citations),
                    created_at,
                ),
            )

    @_locked
    def recent_messages(
        self, conversation_id: str, limit: int = 6
    ) -> list[MessageRecord]:
        rows = self._conn.execute(
            "SELECT * FROM messages WHERE conversation_id = ? "
            "ORDER BY rowid DESC LIMIT ?",
            (conversation_id, limit),
        ).fetchall()
        return [
            MessageRecord(
                id=row["id"],
                conversation_id=row["conversation_id"],
                role=row["role"],
                text=row["text"],
                status=row["status"],
                citations=json.loads(row["citations"]),
                created_at=row["created_at"],
            )
            for row in reversed(rows)
        ]
