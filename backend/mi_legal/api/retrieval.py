"""v1 retrieval: MCL/MCR cite keys through the existing graph port only.

No embeddings, full-text search, or new store methods: ``search_cite_key``
finds the cited nodes and ``children`` expands their immediate context.
"""

from __future__ import annotations

import re

from mi_legal.graph.port import LegalGraphStore, Node

SEARCH_LIMIT = 20

_CITE_PATTERN = re.compile(
    r"\b(?P<prefix>MCL|MCR)\s*§?\s*"
    r"(?P<number>\d{1,4}(?:\s*\.\s*\d+[A-Za-z]?)?)"
    r"(?:\s*\([^)]*\))*",
    re.IGNORECASE,
)


def extract_cite_keys(question: str) -> list[str]:
    """Return normalized cite keys, in order, without duplicate keys."""
    keys: list[str] = []
    for match in _CITE_PATTERN.finditer(question):
        number = re.sub(r"\s+", "", match.group("number")).upper()
        key = f"{match.group('prefix').upper()} {number}"
        if key not in keys:
            keys.append(key)
    return keys


def retrieve_candidates(
    question: str, corpus_id: str, store: LegalGraphStore
) -> list[Node]:
    """Search cited prefixes, then add each match's direct children."""
    candidates: list[Node] = []
    seen: set[str] = set()

    def add(node: Node) -> None:
        if node.id not in seen:
            seen.add(node.id)
            candidates.append(node)

    for key in extract_cite_keys(question):
        for node in store.search_cite_key(key, corpus_id, SEARCH_LIMIT):
            add(node)
    for node in list(candidates):
        for child in store.children(node.id):
            add(child)
    return candidates
