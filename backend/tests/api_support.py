"""Shared fixtures/helpers for ADR-002 API tests (no live model calls)."""

from __future__ import annotations

import sqlite3
from pathlib import Path

import httpx
from fastapi.testclient import TestClient
from openapi_core import OpenAPI
from openapi_core.configurations import Config
from openapi_core.contrib.starlette import (
    StarletteOpenAPIRequest,
    StarletteOpenAPIResponse,
)
from openapi_core.deserializing.media_types import json_loads
from starlette.requests import Request as StarletteRequest
from starlette.responses import Response as StarletteResponse

from mi_legal.api.app import create_app
from mi_legal.api.answerer import Answerer
from mi_legal.api.conversation import (
    Conversation,
    ConversationStore,
    MessageRecord,
)
from mi_legal.graph.port import LegalGraphStore, Node, NodeKind

DEFAULT_CORPUS = "michigan-mcl-mcr"
OTHER_CORPUS = "other-corpus"
ROOT_ID = "mi-corpus"
SECTION_ID = "mi-mcl-750-316"
RULE_ID = "mi-mcr-2-116"
EXTRA_ID = "mi-mcl-750-317"
BAD_PATH_ID = "mi-mcl-750-999"

SPEC_PATH = Path(__file__).resolve().parents[2] / "docs/api/chat-v1.openapi.yaml"
SPEC = OpenAPI.from_file_path(
    str(SPEC_PATH),
    config=Config(
        extra_media_type_deserializers={"application/problem+json": json_loads}
    ),
)


def seed_graph(store: LegalGraphStore) -> None:
    """Small ADR-001 hierarchy, including a CourtRule under the Corpus root."""
    nodes = [
        Node(ROOT_ID, NodeKind.Corpus, "MI", "Michigan Primary Law"),
        Node("mi-mcl-ch750", NodeKind.Division, "MCL 750", "Crimes"),
        Node(
            SECTION_ID,
            NodeKind.Section,
            "MCL 750.316",
            "First degree murder",
            text="Sec. 316. A person who commits first degree murder is guilty.",
            source_uri="https://www.legislature.mi.gov/Laws/MCL?objectName=mcl-750-316",
            version_tag="fixture-2026-11-28",
        ),
        Node(
            EXTRA_ID,
            NodeKind.Section,
            "MCL 750.317",
            "Second degree murder",
            text="Sec. 317.",
        ),
        Node(
            BAD_PATH_ID,
            NodeKind.Section,
            "MCL 750.999",
            "Unattached section",
            text="Sec. 999.",
        ),
        Node("mi-mcr-div", NodeKind.Division, "MCR", "Court rules"),
        Node(
            RULE_ID,
            NodeKind.CourtRule,
            "MCR 2.116",
            "Summary Disposition",
            text="Rule 2.116. A party may move for summary disposition.",
        ),
        Node(
            "other-corpus-root",
            NodeKind.Corpus,
            "OTHER",
            "Other corpus",
            corpus_id=OTHER_CORPUS,
        ),
    ]
    for node in nodes:
        store.upsert_node(node)
    for child, parent in [
        ("mi-mcl-ch750", ROOT_ID),
        (SECTION_ID, "mi-mcl-ch750"),
        (EXTRA_ID, "mi-mcl-ch750"),
        ("mi-mcr-div", ROOT_ID),
        (RULE_ID, "mi-mcr-div"),
    ]:
        store.upsert_parent(child, parent)


class InMemoryConversationStore:
    """Test-only conversation stub for graph cases run on the memory stub."""

    def __init__(self) -> None:
        self.conversations: dict[str, Conversation] = {}
        self.messages: list[MessageRecord] = []

    def create_conversation(self, conversation_id: str, corpus_id: str) -> None:
        self.conversations[conversation_id] = Conversation(
            id=conversation_id, corpus_id=corpus_id, created_at="now"
        )

    def get_conversation(self, conversation_id: str) -> Conversation | None:
        return self.conversations.get(conversation_id)

    def add_message(
        self,
        message_id: str,
        conversation_id: str,
        role: str,
        text: str,
        status: str | None,
        citations: list[dict],
        created_at: str,
    ) -> None:
        self.messages.append(
            MessageRecord(
                id=message_id,
                conversation_id=conversation_id,
                role=role,
                text=text,
                status=status,
                citations=citations,
                created_at=created_at,
            )
        )

    def recent_messages(
        self, conversation_id: str, limit: int = 6
    ) -> list[MessageRecord]:
        matches = [m for m in self.messages if m.conversation_id == conversation_id]
        return matches[-limit:]


class BrokenPathStore:
    """Proxy that returns a bad ancestor_path for one node."""

    def __init__(self, inner: LegalGraphStore, path: list[Node], node_id: str) -> None:
        self.inner = inner
        self.path = path
        self.node_id = node_id

    def ancestor_path(self, node_id: str) -> list[Node]:
        if node_id == self.node_id:
            return self.path
        return self.inner.ancestor_path(node_id)

    def __getattr__(self, name: str):  # noqa: ANN204 - delegating proxy
        return getattr(self.inner, name)


class UnavailableStore:
    """Port-shaped store that always fails like a closed connection."""

    def __getattr__(self, name: str):  # noqa: ANN204 - delegating proxy
        def fail(*_args: object, **_kwargs: object) -> None:
            raise sqlite3.OperationalError("store is unavailable")

        return fail


def make_client(
    store: LegalGraphStore,
    conversations: ConversationStore,
    answerer: Answerer,
    *,
    answer_timeout: float | None = None,
) -> TestClient:
    kwargs = {"answer_timeout": answer_timeout} if answer_timeout is not None else {}
    return TestClient(
        create_app(
            store=store,
            conversations=conversations,
            answerer=answerer,
            **kwargs,
        )
    )


def validate_contract(response: httpx.Response) -> None:
    """Validate a real response body against the committed OpenAPI spec."""
    url = response.request.url
    scope = {
        "type": "http",
        "http_version": "1.1",
        "method": response.request.method,
        "scheme": "http",
        "path": url.path,
        "raw_path": url.path.encode(),
        "query_string": url.query
        if isinstance(url.query, bytes)
        else url.query.encode(),
        "headers": [
            (key.lower().encode(), value.encode())
            for key, value in response.request.headers.items()
        ],
        "client": ("testclient", 1),
        "server": ("testserver", 80),
    }

    async def receive() -> dict:
        return {
            "type": "http.request",
            "body": response.request.content,
            "more_body": False,
        }

    openapi_request = StarletteOpenAPIRequest(
        StarletteRequest(scope, receive), body=response.request.content
    )
    openapi_response = StarletteOpenAPIResponse(
        StarletteResponse(
            content=response.content,
            status_code=response.status_code,
            media_type=response.headers.get("content-type"),
        )
    )
    SPEC.validate_response(openapi_request, openapi_response)


def assert_problem(response, status: int, code: str) -> dict:  # noqa: ANN001
    assert response.status_code == status
    assert response.headers["content-type"].startswith("application/problem+json")
    body = response.json()
    assert body["type"] == "about:blank"
    assert body["title"]
    assert body["status"] == status
    assert body["code"] == code
    validate_contract(response)
    return body
