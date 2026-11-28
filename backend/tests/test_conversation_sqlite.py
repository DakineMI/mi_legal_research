"""Conversation history lives in the same SQL store as the graph."""

from __future__ import annotations

from pathlib import Path

from api_support import (
    DEFAULT_CORPUS,
    SECTION_ID,
    make_client,
    seed_graph,
)
from mi_legal.api.answerer import FakeAnswerer
from mi_legal.api.conversation import SqliteConversationStore
from mi_legal.graph.sqlite import SqliteGraphStore

NO_CITED_PATH = (
    "I couldn't find a Michigan statute or court rule that supports an answer, "
    "so I won't guess."
)


def test_last_six_turns_and_full_history(tmp_path: Path) -> None:
    db_path = tmp_path / "chat.db"
    store = SqliteGraphStore(str(db_path))
    seed_graph(store)
    conversations = SqliteConversationStore(store.connection, store.lock)
    answerer = FakeAnswerer()
    client = make_client(store, conversations, answerer)

    conversation_id = ""
    for _ in range(4):
        payload: dict[str, str] = {"question": "MCL 750.316?"}
        if conversation_id:
            payload["conversation_id"] = conversation_id
        response = client.post("/api/v1/chat", json=payload)
        assert response.status_code == 200
        conversation_id = response.json()["conversation_id"]

    rows = store.connection.execute(
        "SELECT role, status, text FROM messages ORDER BY rowid"
    ).fetchall()
    assert len(rows) == 8
    assert [row["role"] for row in rows] == [
        "user",
        "assistant",
    ] * 4
    assert [row["status"] for row in rows[::2]] == [None] * 4
    assert [row["status"] for row in rows[1::2]] == ["answered"] * 4

    client.post(
        "/api/v1/chat",
        json={"question": "MCL 750.316 again", "conversation_id": conversation_id},
    )
    # The current question is stored before the answerer runs, so the six
    # rows it sees are the previous five plus that question.
    seen = answerer.calls[-1][2]
    assert len(seen) == 6
    assert [message.text for message in seen] == [row["text"] for row in rows[-5:]] + [
        "MCL 750.316 again"
    ]

    store.close()
    with SqliteGraphStore(str(db_path)) as reopened:
        assert reopened.get_node(SECTION_ID) is not None
        restored = SqliteConversationStore(reopened.connection, reopened.lock)
        conversation = restored.get_conversation(conversation_id)
        assert conversation is not None
        assert conversation.corpus_id == DEFAULT_CORPUS
        assert len(restored.recent_messages(conversation_id, 100)) == 10


def test_refusals_are_persisted(tmp_path: Path) -> None:
    with SqliteGraphStore(str(tmp_path / "chat.db")) as store:
        seed_graph(store)
        conversations = SqliteConversationStore(store.connection, store.lock)
        client = make_client(store, conversations, FakeAnswerer())
        first = client.post("/api/v1/chat", json={"question": "MCL 750.316?"})
        conversation_id = first.json()["conversation_id"]
        second = client.post(
            "/api/v1/chat",
            json={"question": "MCL 999.999?", "conversation_id": conversation_id},
        )
        assert second.json()["status"] == "refused"
        messages = conversations.recent_messages(conversation_id, 100)
        assert len(messages) == 4
        assert messages[-1].role == "assistant"
        assert messages[-1].status == "refused"
        assert messages[-1].text == NO_CITED_PATH
        assert messages[-1].citations == []
