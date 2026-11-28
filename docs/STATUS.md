# Status

Last reviewed: 2026-11-28

## Working

- ADR-001 graph hierarchy: frozen `LegalGraphStore` port plus in-memory and
  SQLite adjacency-list stores, verified MCL/MCR fixture, and ingest CLI.
- ADR-002 chat API v1 on `python/chat-endpoint`: FastAPI/uvicorn service at
  `/api/v1` with `POST /chat`, `GET /nodes/{id}`, and `GET /nodes/{id}/path`.
- Contract at `docs/api/chat-v1.openapi.yaml` synced verbatim from main commit
  `31027db` (amendment 4).
- Retrieval uses only `search_cite_key` and `children`; every answered response
  has store-checked citations and root-to-leaf paths.
- Deterministic fake answerer and OpenAI-compatible adapter; default local
  model `qwen2.5:3b-instruct`.
- Conversation history stored in `conversations`/`messages` tables in the same
  SQLite file as the graph.
- Test suite: 98 passed, 1 skipped (live adapter), 1 warning (Starlette's
  httpx TestClient deprecation) on Python 3.13.

## In progress

- Order 1 PR #1 (`python/order1-ingest` → `main`) is still open; this branch is
  based on it and has not been pushed or proposed as a PR.
- Live answerer smoke test with a real Ollama/LM Studio endpoint; the adapter
  test skips unless `ANSWERER_BASE_URL` is set.

## Not implemented / known limits

- No auth, CORS, streaming, or rate limiting in v1 by design. 429 remains
  reserved. The server binds `127.0.0.1` by default and is private/local only.
- No semantic/full-text retrieval; that is ADR-003.
- The web app is not wired in this branch.
