# MI Legal Research

Graph-backed research for Michigan primary law. The authoritative decisions
are `docs/ADR-001-graph-hierarchy.md` (graph/runtime) and
`docs/ADR-002-chat-api.md` plus `docs/api/chat-v1.openapi.yaml` (chat API).

## Backend (Order 1 ingest)

The stdlib-only `backend/` package implements the ADR-001 `LegalGraphStore`
port with in-memory and SQLite adjacency-list stores and loads a small,
verified MCL/MCR fixture. Setup, tests, CLI usage, the port summary, and the
fixture text-honesty note are in [`backend/README.md`](backend/README.md).

```sh
cd backend
uv venv --python 3.12
uv sync
uv run pytest -q
uv run python -m mi_legal.ingest --db ./mi_legal.db
```

The HTTP/chat endpoint is **out of scope for Order 1**; it is specified in
`docs/ADR-002-chat-api.md` and will be built in later orders.
