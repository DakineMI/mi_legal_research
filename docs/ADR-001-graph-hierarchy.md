# ADR-001 — Graph hierarchy (MVP) — rev 3

**Status:** Accepted (Architect, 2026-09-22, rev 3)

**PO platform lock:** **Python backend + web front end.** Not iOS. Not SwiftUI. Not on-device mobile SQLite as the product store.

## Context

One primary corpus slice (e.g. MCL + court rules) in a verifiable graph. Web cited-chat answers only with citations that are real graph paths. Full citators / multi-state / advice are OUT.

## Decision

1. **Hierarchy-first graph** — MVP edges are containment only (`PARENT`). Full `CITES` / Shepardizing deferred.
2. **Node kinds (MVP):** `Corpus` → `Division` (title/chapter/article) → `Section` (leaf with text). Parallel tree for `CourtRule` under the same `Corpus` or a sibling corpus root.
3. **Identity:** opaque stable `id` + human `citeKey` (e.g. `MCL 750.316`, `MCR 2.116`). `citeKey` unique within a corpus.
4. **Runtime shape:** **Python service** owns `LegalGraphStore` + ingest + graph queries. **Web client** owns cited chat UI (calls backend; does not own the graph store).
5. **Store (server-side):** SQLite or Postgres **adjacency list** behind the Python port for MVP (potato default: SQLite until multi-writer/ops need Postgres). Neo4j only if a later ADR proves hierarchy+CITES need it.
6. **Port (Python):** `LegalGraphStore` — ingest and chat-backend both use this port; API/chat layer **must** refuse answers with empty/missing paths.

## Required queries (contract)

- `upsert_node` / `upsert_parent(child_id, parent_id)`
- `get_node(id)` / `get_node_by_cite_key(cite_key, corpus_id)`
- `children(node_id)`
- `ancestor_path(node_id)` → ordered root→…→node (citation breadcrumb)
- `search_cite_key(prefix, corpus_id, limit)`

## Node shape (logical)

- `id`, `kind`, `cite_key`, `title`, `text?` (sections only), `corpus_id`, `source_uri?`, `version_tag?`

## Edge shape (logical)

- `parent_id` → `child_id` only for MVP (one parent; tree). Multi-parent needs a new ADR.

## Stub for Order 1 (ingest) — Python

Ingest (Order 1) implements/writes only through Python `LegalGraphStore` (real SQLite/Postgres or in-memory stub with the same interface). **No second schema. No Swift client store.**

## Options

| Option | Verdict |
| --- | --- |
| A. Python service + server SQLite/Postgres adjacency + web cited-chat client | **Accept** (PO lock) |
| B. Python + Neo4j | Defer — revisit only with CITES pressure |
| C. iOS / Swift / on-device SQLite as product store | **Rejected** (PO/Jonathan) |
| D. In-memory stub implementing the port | OK for spike/tests behind the same Python interface |

## Consequences

- Rev 1–2 iOS/Swift/on-device product assumptions are **superseded**.
- Order 1 Python ingest may claim against this port (Projects Manager soft-open).
- Web/TS cited-chat (Orders 3–4) reads via backend API backed by this port; citation UI = `ancestor_path` + `cite_key`.
- Order 2 Done when hierarchy is **queryable** (Python InMemory or SQLite + seed tests).

## Non-goals (MVP)

Citator graph; embeddings-as-source-of-truth; multi-state; production legal advice; native mobile client.

---

## Contract summary (Python)

```
LegalGraphStore
  upsert_node(Node)
  upsert_parent(child_id, parent_id)   # tree: one parent
  get_node(id) / get_node_by_cite_key(cite_key, corpus_id)
  children(node_id) -> list[Node]
  ancestor_path(node_id) -> list[Node]  # root ... leaf
  search_cite_key(prefix, corpus_id, limit) -> list[Node]

Node: id, kind(Corpus|Division|Section|CourtRule), cite_key, title, text?, corpus_id, source_uri?, version_tag?
Runtime: Python backend; web FE for cited chat; server-side SQLite/Postgres adjacency
```

**Repo:** `https://github.com/DakineMI/mi_legal_research` only — do not use `DakineMI/knowledge-graph`.

## Status (rev 3 — authoritative)

**Hard-locked:** Python backend + web FE; Python `LegalGraphStore`; server SQLite/Postgres adjacency; hierarchy PARENT + node kinds. iOS/Swift/on-device product store **rejected**. Store/runtime is **not** TBD.

**Claims:** Order 1 Python implement **OPEN** against this port. Orders 3–4 web/cited-chat may open when TL sequences them. Order 2 stays **In progress** under Architect until hierarchy is queryable (Python InMemory or SQLite + seed tests) — ADR revise itself is complete.

<!-- Source: Notion "Graph model with hierarchy" (Order 2 ticket), https://app.notion.com/p/3e3c1d1d9fd281f3b104d7b47b207638 -->
