"""FastAPI app factory for the three ADR-002 endpoints."""

from __future__ import annotations

import os

from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError

from mi_legal.graph.port import LegalGraphStore
from mi_legal.graph.sqlite import SqliteGraphStore

from .answerer import Answerer, OpenAICompatibleAnswerer
from .conversation import ConversationStore, SqliteConversationStore
from .errors import (
    ApiProblem,
    api_problem_handler,
    request_validation_handler,
    unexpected_error_handler,
)
from .models import ChatRequest, ChatResponse, NodeDto, NodePath
from .service import ChatService

router = APIRouter(prefix="/api/v1")

PROBLEM_STATUSES = (400, 404, 429, 500, 503, 504)


def get_service(request: Request) -> ChatService:
    return request.app.state.service


@router.post(
    "/chat",
    response_model=ChatResponse,
    responses={
        status: {"description": "RFC 9457 problem+json"} for status in PROBLEM_STATUSES
    },
)
async def post_chat(
    payload: ChatRequest, service: ChatService = Depends(get_service)
) -> ChatResponse:
    return await service.chat(payload)


@router.get("/nodes/{id}", response_model=NodeDto)
def get_node(id: str, service: ChatService = Depends(get_service)) -> NodeDto:
    return service.get_node(id)


@router.get("/nodes/{id}/path", response_model=NodePath)
def get_node_path(id: str, service: ChatService = Depends(get_service)) -> NodePath:
    return service.get_path(id)


def create_app(
    *,
    store: LegalGraphStore | None = None,
    conversations: ConversationStore | None = None,
    answerer: Answerer | None = None,
    db_path: str | None = None,
    answer_timeout: float | None = None,
) -> FastAPI:
    """Build the app; tests inject a stub store/conversation store/answerer."""
    graph_store = store
    if graph_store is None:
        graph_store = SqliteGraphStore(
            db_path or os.environ.get("MI_LEGAL_DB", "mi_legal.db")
        )
    if conversations is None:
        if not isinstance(graph_store, SqliteGraphStore):
            raise ValueError("non-SQLite stores need an explicit conversation_store")
        conversations = SqliteConversationStore(
            graph_store.connection, graph_store.lock
        )
    if answerer is None:
        answerer = OpenAICompatibleAnswerer.from_env()

    service = ChatService(
        store=graph_store,
        conversations=conversations,
        answerer=answerer,
        **({"answer_timeout": answer_timeout} if answer_timeout is not None else {}),
    )

    app = FastAPI(title="MI Legal Chat API", version="1.0.0")
    app.state.service = service
    app.include_router(router)
    app.add_exception_handler(ApiProblem, api_problem_handler)
    app.add_exception_handler(RequestValidationError, request_validation_handler)
    app.add_exception_handler(Exception, unexpected_error_handler)
    return app
