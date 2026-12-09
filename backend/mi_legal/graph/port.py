"""The ADR-001 graph port: Node, NodeKind, and LegalGraphStore.

The port contains exactly seven operations. In particular, there is no
``parent_id`` accessor: containment is written only through
``upsert_parent`` and read through ``children`` / ``ancestor_path``.
``TransactionalGraphStore`` below is a separate, optional extension.
"""

from __future__ import annotations

from collections.abc import Iterable
from contextlib import AbstractContextManager
from dataclasses import dataclass
from enum import Enum
from typing import Protocol, runtime_checkable

DEFAULT_CORPUS_ID = "michigan-mcl-mcr"


class NodeKind(str, Enum):
    """MVP node kinds from ADR-001 rev 3."""

    Corpus = "Corpus"
    Division = "Division"
    Section = "Section"
    CourtRule = "CourtRule"


@dataclass(frozen=True)
class Node:
    """A graph node. ``cite_key`` is unique per corpus, not globally."""

    id: str
    kind: NodeKind
    cite_key: str
    title: str
    corpus_id: str
    text: str | None = None
    source_uri: str | None = None
    version_tag: str | None = None


@runtime_checkable
class LegalGraphStore(Protocol):
    """Storage interface shared by ingest and (later) the chat backend."""

    def upsert_node(self, node: Node) -> None:
        """Insert or update a node by id.

        Raises ``ValueError`` if a different id already owns
        ``(node.corpus_id, node.cite_key)``.
        """
        ...

    def upsert_parent(self, child_id: str, parent_id: str) -> None:
        """Set the single PARENT edge for ``child_id``.

        Re-pointing a child to a different parent REPLACES the old parent
        edge; a node has at most one parent. A node cannot be its own
        parent, cycles are rejected, both ids must exist, and both nodes
        must belong to the same corpus. Violations raise ``ValueError``;
        unknown ids raise ``KeyError``.
        """
        ...

    def get_node(self, id: str) -> Node | None:
        """Return the node with this id, or ``None`` if unknown."""
        ...

    def get_node_by_cite_key(self, cite_key: str, corpus_id: str) -> Node | None:
        """Return the node with this cite key in this corpus, or ``None``."""
        ...

    def children(self, node_id: str) -> list[Node]:
        """Return direct children, ordered by cite_key then id."""
        ...

    def ancestor_path(self, node_id: str) -> list[Node]:
        """Return root..leaf inclusive of ``node_id``; ``[]`` if unknown."""
        ...

    def search_cite_key(self, prefix: str, corpus_id: str, limit: int) -> list[Node]:
        """Return at most ``limit`` corpus nodes whose cite_key starts with
        ``prefix``, ordered by cite_key. The prefix is matched literally.
        """
        ...


@runtime_checkable
class TransactionalGraphStore(LegalGraphStore, Protocol):
    """Optional extension used by ingest for atomic writes and removals.

    This is deliberately separate from the seven-operation port: stores that
    only implement the port remain valid, while ingest requires this extension.
    """

    def transaction(self) -> AbstractContextManager[TransactionalGraphStore]:
        """Group writes into one all-or-nothing unit."""
        ...

    def remove_nodes(self, node_ids: Iterable[str]) -> None:
        """Delete nodes (and their parent edges); raise if a survivor is orphaned."""
        ...

    def clear_parent(self, child_id: str) -> None:
        """Remove the PARENT edge of an existing node."""
        ...
