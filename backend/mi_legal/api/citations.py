"""Citation validation: no ``answered`` body without a store-checked path."""

from __future__ import annotations

import re

from mi_legal.graph.port import LegalGraphStore, NodeKind

from .answerer import Proposal
from .models import Citation, PathNode

_MARKER = re.compile(r"\[(\d+)\]")
_LEAF_KINDS = {NodeKind.Section, NodeKind.CourtRule}


def build_citations(
    proposal: Proposal,
    retrieved_ids: set[str],
    store: LegalGraphStore,
    corpus_id: str,
) -> list[Citation] | None:
    """Fill cite_key/path from the store, or return ``None`` to refuse."""
    if not proposal.citations or not retrieved_ids:
        return None

    markers = [int(match) for match in _MARKER.findall(proposal.answer_text)]
    if len(set(markers)) != len(markers) or any(marker < 1 for marker in markers):
        return None
    proposed_markers = [item.marker for item in proposal.citations]
    if set(markers) != set(proposed_markers) or len(set(proposed_markers)) != len(
        proposed_markers
    ):
        return None

    citations: list[Citation] = []
    for proposed in proposal.citations:
        if proposed.marker < 1 or proposed.node_id not in retrieved_ids:
            return None
        node = store.get_node(proposed.node_id)
        path = store.ancestor_path(proposed.node_id)
        if node is None or not path:
            return None
        if path[0].kind != NodeKind.Corpus or path[0].corpus_id != corpus_id:
            return None
        if path[-1].id != node.id or path[-1].kind not in _LEAF_KINDS:
            return None
        if path[-1].cite_key != node.cite_key:
            return None
        if any(item.corpus_id != corpus_id for item in path):
            return None

        citations.append(
            Citation(
                marker=proposed.marker,
                node_id=node.id,
                cite_key=node.cite_key,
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
        )
    return citations
