"""Answerer port, deterministic test fake, and OpenAI-compatible adapter.

One client shape serves all three: an answerer returns raw JSON text with
``answer_text``, ``citations`` (marker + node_id only), and ``out_of_scope``.
The backend, never the model, fills cite_key/path and validates citations.
"""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from typing import Protocol, runtime_checkable

from pydantic import BaseModel, ValidationError

from mi_legal.graph.port import Node

from .conversation import MessageRecord

DEADLINE_SECONDS = 25.0
DEFAULT_BASE_URL = "http://127.0.0.1:11434/v1"
DEFAULT_MODEL = "qwen2.5:3b-instruct"

SYSTEM_PROMPT = """You answer questions about Michigan statutes and court rules.
Use only the numbered source excerpts supplied by the user. Return JSON only,
with exactly these fields:
{"answer_text": "... [1] ...", "citations": [{"marker": 1, "node_id": "..."}], "out_of_scope": false}
Each inline [n] marker must have one citation and each citation must be used in
answer_text. node_id must be copied exactly from a supplied source id. If the
question is not about Michigan statutes or court rules, or names another
jurisdiction, return {"answer_text": "", "citations": [], "out_of_scope": true}.
Never invent or paraphrase statutory text into a citation."""


class ProposedCitation(BaseModel):
    marker: int
    node_id: str


class Proposal(BaseModel):
    answer_text: str
    citations: list[ProposedCitation]
    out_of_scope: bool = False


class AnswererError(Exception):
    """Malformed output or an answerer transport failure (not a timeout)."""


@runtime_checkable
class Answerer(Protocol):
    def complete(
        self, question: str, nodes: list[Node], history: list[MessageRecord]
    ) -> str:
        """Return raw JSON text matching ``Proposal``."""
        ...


def parse_proposal(raw: str) -> Proposal:
    text = raw.strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.lower().startswith("json"):
            text = text[4:]
    try:
        return Proposal.model_validate_json(text)
    except ValidationError as exc:
        raise AnswererError(f"malformed answerer output: {exc}") from exc


def _default_proposal(nodes: list[Node]) -> str:
    leaf = next(
        (node for node in nodes if node.kind.value in {"Section", "CourtRule"}),
        nodes[0] if nodes else None,
    )
    node_id = leaf.id if leaf is not None else "unknown-node"
    return json.dumps(
        {
            "answer_text": f"Michigan law supplies a cited answer [1] ({node_id}).",
            "citations": [{"marker": 1, "node_id": node_id}],
            "out_of_scope": False,
        }
    )


class FakeAnswerer:
    """Canned proposals keyed by question tokens; never calls a model.

    Tokens: ``[fake:unretrieved]``, ``[fake:badpath]``, ``[fake:empty]``,
    ``[fake:malformed]``, ``[fake:markers]``, ``[fake:out_of_scope]``,
    ``[fake:hang]``. ``raw`` overrides all tokens; ``hang_for`` is the delay
    used by ``[fake:hang]`` (tests shorten it instead of waiting 25 s).
    """

    def __init__(
        self,
        *,
        raw: str | None = None,
        hang_for: float = 0.2,
        unretrieved_node_id: str = "not-retrieved",
        bad_path_node_id: str = "bad-path-node",
    ) -> None:
        self.raw = raw
        self.hang_for = hang_for
        self.unretrieved_node_id = unretrieved_node_id
        self.bad_path_node_id = bad_path_node_id
        self.calls: list[tuple[str, list[str], list[MessageRecord]]] = []

    def complete(
        self, question: str, nodes: list[Node], history: list[MessageRecord]
    ) -> str:
        self.calls.append((question, [node.id for node in nodes], list(history)))
        if self.raw is not None:
            return self.raw
        if "[fake:hang]" in question:
            time.sleep(self.hang_for)
        if "[fake:out_of_scope]" in question:
            return json.dumps(
                {"answer_text": "", "citations": [], "out_of_scope": True}
            )
        if "[fake:malformed]" in question:
            return "{not json"
        if "[fake:empty]" in question:
            return json.dumps(
                {"answer_text": "No support.", "citations": [], "out_of_scope": False}
            )
        if "[fake:markers]" in question:
            proposal = json.loads(_default_proposal(nodes))
            proposal["answer_text"] += " [2]"
            return json.dumps(proposal)
        if "[fake:unretrieved]" in question or "[fake:badpath]" in question:
            node_id = (
                self.unretrieved_node_id
                if "[fake:unretrieved]" in question
                else self.bad_path_node_id
            )
            return json.dumps(
                {
                    "answer_text": f"Cited answer [1] ({node_id}).",
                    "citations": [{"marker": 1, "node_id": node_id}],
                    "out_of_scope": False,
                }
            )
        return _default_proposal(nodes)


class OpenAICompatibleAnswerer:
    """Ollama / LM Studio / any OpenAI-compatible chat-completions endpoint."""

    def __init__(
        self,
        *,
        base_url: str = DEFAULT_BASE_URL,
        model: str = DEFAULT_MODEL,
        api_key: str | None = None,
        timeout: float = DEADLINE_SECONDS + 5,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.api_key = api_key
        self.timeout = timeout

    @classmethod
    def from_env(cls) -> OpenAICompatibleAnswerer:
        return cls(
            base_url=os.environ.get("ANSWERER_BASE_URL", DEFAULT_BASE_URL),
            model=os.environ.get("ANSWERER_MODEL", DEFAULT_MODEL),
            api_key=os.environ.get("ANSWERER_API_KEY") or None,
        )

    def complete(
        self, question: str, nodes: list[Node], history: list[MessageRecord]
    ) -> str:
        sources = "\n".join(f"- {node.id}: {node.text or ''}" for node in nodes)
        messages = [{"role": "system", "content": SYSTEM_PROMPT}]
        messages.extend({"role": m.role, "content": m.text} for m in history)
        messages.append(
            {
                "role": "user",
                "content": f"Question: {question}\n\nSources (id: text):\n{sources}",
            }
        )
        payload = {
            "model": self.model,
            "messages": messages,
            "response_format": {"type": "json_object"},
            "temperature": 0,
        }
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        request = urllib.request.Request(
            f"{self.base_url}/chat/completions",
            data=json.dumps(payload).encode("utf-8"),
            headers=headers,
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                body = json.load(response)
            content = body["choices"][0]["message"]["content"]
        except TimeoutError:
            raise
        except (OSError, ValueError, KeyError, IndexError, TypeError) as exc:
            raise AnswererError(f"answerer request failed: {exc}") from exc
        if not isinstance(content, str):
            raise AnswererError("answerer returned no text content")
        return content
