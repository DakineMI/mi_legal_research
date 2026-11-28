"""Chat orchestration for ADR-002 v1."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any, Callable, TypeVar
from uuid import UUID, uuid4

from mi_legal.graph.port import DEFAULT_CORPUS_ID, LegalGraphStore, NodeKind

from .answerer import (
    DEADLINE_SECONDS,
    Answerer,
    AnswererError,
    parse_proposal,
)
from .citations import build_citations
from .conversation import ConversationStore
from .errors import (
    STORE_ERRORS,
    StoreUnavailable,
    not_found_problem,
    store_problem,
    timeout_problem,
    validation_problem,
)
from .models import (
    AnsweredResponse,
    ChatRequest,
    ChatResponse,
    NodeDto,
    NodePath,
    PathNode,
    RefusedResponse,
)
from .retrieval import retrieve_candidates

HISTORY_LIMIT = 6
CORPUS_LOOKUP_LIMIT = 1000
NO_CITED_PATH = (
    "I couldn't find a Michigan statute or court rule that supports an answer, "
    "so I won't guess."
)
OUT_OF_SCOPE = "That's outside the Michigan statutes and court rules this tool covers."

T = TypeVar("T")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _guard(call: Callable[..., T], *args: Any, **kwargs: Any) -> T:
    try:
        return call(*args, **kwargs)
    except (*STORE_ERRORS, StoreUnavailable) as exc:
        raise store_problem() from exc


def _has_corpus(store: LegalGraphStore, corpus_id: str) -> bool:
    """A corpus is known when the store holds a Corpus node for that corpus_id.

    The root's node id is not necessarily the corpus_id (the shipped fixture
    uses ``mi-corpus`` / ``michigan-mcl-mcr``), so both spellings are checked
    through the port only.
    """
    by_id = store.get_node(corpus_id)
    if by_id is not None and by_id.kind == NodeKind.Corpus:
        return True
    return any(
        node.kind == NodeKind.Corpus
        for node in store.search_cite_key("", corpus_id, CORPUS_LOOKUP_LIMIT)
    )


class ChatService:
    def __init__(
        self,
        store: LegalGraphStore,
        conversations: ConversationStore,
        answerer: Answerer,
        answer_timeout: float = DEADLINE_SECONDS,
    ) -> None:
        self.store = store
        self.conversations = conversations
        self.answerer = answerer
        self.answer_timeout = answer_timeout

    async def chat(self, request: ChatRequest) -> ChatResponse:
        corpus_id = request.corpus_id or DEFAULT_CORPUS_ID
        if not _guard(_has_corpus, self.store, corpus_id):
            raise validation_problem(f"Unknown corpus_id: {corpus_id!r}")

        if request.conversation_id is None:
            conversation_id = str(uuid4())
            _guard(self.conversations.create_conversation, conversation_id, corpus_id)
        else:
            conversation_id = str(request.conversation_id)
            conversation = _guard(self.conversations.get_conversation, conversation_id)
            if conversation is None:
                raise not_found_problem(f"Unknown conversation_id: {conversation_id}")
            if conversation.corpus_id != corpus_id:
                raise validation_problem(
                    f"conversation_id {conversation_id} belongs to corpus "
                    f"{conversation.corpus_id!r}, not {corpus_id!r}"
                )

        _guard(
            self.conversations.add_message,
            str(uuid4()),
            conversation_id,
            "user",
            request.question,
            None,
            [],
            _now(),
        )
        history = _guard(
            self.conversations.recent_messages, conversation_id, HISTORY_LIMIT
        )
        nodes = _guard(retrieve_candidates, request.question, corpus_id, self.store)

        if not nodes:
            response = self._refused(conversation_id, "no_cited_path")
        else:
            try:
                raw = await asyncio.wait_for(
                    asyncio.to_thread(
                        self.answerer.complete, request.question, nodes, history
                    ),
                    timeout=self.answer_timeout,
                )
            except TimeoutError as exc:
                raise timeout_problem() from exc
            except Exception:
                # Any answerer failure other than the deadline is a refusal.
                response = self._refused(conversation_id, "no_cited_path")
            else:
                response = self._from_proposal(
                    raw, conversation_id, corpus_id, {node.id for node in nodes}
                )

        citations_json = (
            [item.model_dump(mode="json") for item in response.citations]
            if isinstance(response, AnsweredResponse)
            else []
        )
        _guard(
            self.conversations.add_message,
            str(uuid4()),
            conversation_id,
            "assistant",
            response.answer_text
            if isinstance(response, AnsweredResponse)
            else response.message,
            response.status,
            citations_json,
            _now(),
        )
        return response

    def _from_proposal(
        self,
        raw: str,
        conversation_id: str,
        corpus_id: str,
        retrieved_ids: set[str],
    ) -> ChatResponse:
        try:
            proposal = parse_proposal(raw)
        except AnswererError:
            return self._refused(conversation_id, "no_cited_path")
        if proposal.out_of_scope:
            return self._refused(conversation_id, "out_of_scope")
        citations = _guard(
            build_citations, proposal, retrieved_ids, self.store, corpus_id
        )
        if not citations:
            return self._refused(conversation_id, "no_cited_path")
        return AnsweredResponse(
            conversation_id=UUID(conversation_id),
            message_id=uuid4(),
            answer_text=proposal.answer_text,
            citations=citations,
        )

    @staticmethod
    def _refused(conversation_id: str, reason: str) -> RefusedResponse:
        return RefusedResponse(
            conversation_id=UUID(conversation_id),
            message_id=uuid4(),
            reason=reason,  # type: ignore[arg-type]
            message=NO_CITED_PATH if reason == "no_cited_path" else OUT_OF_SCOPE,
            citations=[],
        )

    def get_node(self, node_id: str) -> NodeDto:
        node = _guard(self.store.get_node, node_id)
        if node is None:
            raise not_found_problem(f"Unknown node: {node_id}")
        path = _guard(self.store.ancestor_path, node_id)
        return NodeDto(
            id=node.id,
            kind=node.kind,
            cite_key=node.cite_key,
            title=node.title,
            corpus_id=node.corpus_id,
            version_tag=node.version_tag,
            text=node.text,
            source_uri=node.source_uri,
            parent_id=path[-2].id if len(path) > 1 else None,
        )

    def get_path(self, node_id: str) -> NodePath:
        node = _guard(self.store.get_node, node_id)
        path = _guard(self.store.ancestor_path, node_id)
        if node is None or not path:
            raise not_found_problem(f"Unknown node: {node_id}")
        return NodePath(
            node_id=node_id,
            path=[
                PathNode(
                    id=item.id,
                    kind=item.kind,
                    cite_key=item.cite_key,
                    title=item.title,
                )
                for item in path
            ],
        )
