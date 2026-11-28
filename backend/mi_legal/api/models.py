"""Pydantic v2 DTOs mirroring docs/api/chat-v1.openapi.yaml (commit 31027db).

These are API-layer DTOs over the frozen ADR-001 port; the port ``Node`` is
never changed to fit them.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from mi_legal.graph.port import NodeKind

RefusalReason = Literal["no_cited_path", "out_of_scope"]
ProblemCode = Literal[
    "validation_error",
    "not_found",
    "rate_limited",
    "internal_error",
    "store_unavailable",
    "answer_timeout",
]


class PathNode(BaseModel):
    id: str
    kind: NodeKind
    cite_key: str
    title: str


class NodeDto(BaseModel):
    id: str
    kind: NodeKind
    cite_key: str
    title: str
    corpus_id: str
    version_tag: str | None = None
    text: str | None = None
    parent_id: str | None = None
    source_uri: str | None = None


class NodePath(BaseModel):
    node_id: str
    path: list[PathNode] = Field(min_length=1)


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: str = Field(min_length=1, max_length=2000)
    corpus_id: str | None = None
    conversation_id: UUID | None = None


class Citation(BaseModel):
    marker: int = Field(ge=1)
    node_id: str
    cite_key: str
    path: list[PathNode] = Field(min_length=1)


class AnsweredResponse(BaseModel):
    status: Literal["answered"] = "answered"
    conversation_id: UUID
    message_id: UUID
    answer_text: str
    citations: list[Citation] = Field(min_length=1)


class RefusedResponse(BaseModel):
    status: Literal["refused"] = "refused"
    conversation_id: UUID
    message_id: UUID
    reason: RefusalReason
    message: str
    citations: list[Any] = Field(default_factory=list, max_length=0)


ChatResponse = Annotated[
    AnsweredResponse | RefusedResponse, Field(discriminator="status")
]


class Problem(BaseModel):
    type: str = "about:blank"
    title: str
    status: int
    code: ProblemCode
    detail: str | None = None
