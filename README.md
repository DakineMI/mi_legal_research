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

## Chat API v1 (ADR-002)

The backend also serves the non-streaming chat API (FastAPI + uvicorn) at
`/api/v1`, bound to `127.0.0.1` by default. Ingest first, then run:

```sh
cd backend
uv run python -m mi_legal.ingest --db ./mi_legal.db
uv run uvicorn mi_legal.api.server:app --host 127.0.0.1 --port 8000
```

Answerer configuration (`ANSWERER_BASE_URL`, `ANSWERER_MODEL`, optional
`ANSWERER_API_KEY`), the default local model and why, and the `HOST` override
are documented in [`backend/README.md`](backend/README.md). The API is
private/local only, with no auth or CORS; the contract is
`docs/api/chat-v1.openapi.yaml`.
