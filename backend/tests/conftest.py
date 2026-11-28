"""Fixtures for the ADR-002 API suite."""

from __future__ import annotations

from collections.abc import Iterator

import pytest

from mi_legal.api.answerer import FakeAnswerer
from mi_legal.api.conversation import ConversationStore, SqliteConversationStore
from mi_legal.graph.port import LegalGraphStore
from mi_legal.graph.sqlite import SqliteGraphStore

from api_support import (
    BAD_PATH_ID,
    EXTRA_ID,
    InMemoryConversationStore,
    make_client,
    seed_graph,
)


@pytest.fixture(params=["memory", "sqlite"])
def graph_store(request: pytest.FixtureRequest) -> Iterator[LegalGraphStore]:
    if request.param == "memory":
        from mi_legal.graph import InMemoryGraphStore

        store: LegalGraphStore = InMemoryGraphStore()
    else:
        store = SqliteGraphStore(":memory:")
    seed_graph(store)
    yield store
    if isinstance(store, SqliteGraphStore):
        store.close()


@pytest.fixture
def conversation_store(graph_store: LegalGraphStore) -> ConversationStore:
    if isinstance(graph_store, SqliteGraphStore):
        return SqliteConversationStore(graph_store.connection, graph_store.lock)
    return InMemoryConversationStore()


@pytest.fixture
def fake_answerer() -> FakeAnswerer:
    return FakeAnswerer(unretrieved_node_id=EXTRA_ID, bad_path_node_id=BAD_PATH_ID)


@pytest.fixture
def client(graph_store, conversation_store, fake_answerer):
    return make_client(graph_store, conversation_store, fake_answerer)
