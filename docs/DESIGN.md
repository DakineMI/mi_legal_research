# Design

Last reviewed: 2026-11-28

## Shape

`backend/mi_legal` has two layers. `graph/` owns the frozen ADR-001
`LegalGraphStore` port and its in-memory/SQLite implementations. `api/` owns
the ADR-002 FastAPI app, Pydantic v2 DTOs, orchestration, retrieval, citation
validation, conversation persistence, and the answerer port. The API never
changes the graph port to fit its DTOs; `NodeDto` and `PathNode` are adapters.

## Request flow

1. `POST /api/v1/chat` validates the request (1–2000 chars, no extra fields,
   uuid conversation id when supplied). Unknown `corpus_id` is a 400; the
   default is `michigan-mcl-mcr`.
2. A conversation row is created when needed, and the question is written to
   `messages`. The last six stored message rows are passed to the answerer.
3. `retrieval.py` extracts MCL/MCR cite keys, calls `search_cite_key`, then
   `children`. No other search mechanism is used in v1.
4. `Answerer.complete` runs in a worker thread with a 25 s deadline. Timeout
   maps to 504 `answer_timeout`; every other answerer failure becomes a
   `no_cited_path` refusal.
5. `build_citations` requires 1:1 inline markers and citations, retrieved-only
   node ids, and a path from a Corpus root to a Section/CourtRule leaf. It
   fills `cite_key`/`path` from the store. Any failure is a 200 refusal.
6. The assistant message is persisted with status `answered`/`refused` and
   JSON citations. Failures in graph/conversation storage map to 503
   `store_unavailable`.

`GET /nodes/{id}` derives nullable `parent_id` from `ancestor_path`;
`GET /nodes/{id}/path` returns that path root-to-leaf.

## Key decisions

- OpenAPI is the contract. Tests validate real FastAPI responses against the
  committed YAML with openapi-core.
- Refusals are normal 200 outcomes with fixed user-facing messages; clients
  key on `status`/`reason`, while error clients key on problem `code`.
- `Problem.type` is always `about:blank`; `429`/`rate_limited` and
  `500`/`internal_error` mappers exist, but v1 adds no limiter.
- SQLite uses one connection shared by graph and conversation stores. It is
  opened with `check_same_thread=False` and guarded by one `RLock` because
  FastAPI's TestClient runs routes in another thread.
- Default answerer is local `qwen2.5:3b-instruct` (~4B class) through any
  OpenAI-compatible endpoint; `ANSWERER_BASE_URL`, `ANSWERER_MODEL`, and
  optional `ANSWERER_API_KEY` override it. The model returns only ids and
  markers; the backend owns citation truth.
- The server binds `127.0.0.1` (override via `HOST`) and adds no CORS or auth.
