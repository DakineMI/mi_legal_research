# ADR-002 (lite): MI Legal chat HTTP API v1

Architect, 2026-11-28. Binding for Orders 3 and 4. Builds on ADR-001 rev3.

**Repo layout (confirmed):** `backend/` (Python, which owns the API), `web/` (TS), `docs/ADR-001-graph-hierarchy.md`, `docs/ADR-002-chat-api.md`, and `docs/api/chat-v1.openapi.yaml`. The OpenAPI file is the source of truth: Python implements it, TS generates its types from it, and CI validates it.

**1. Endpoints (JSON, v1 is non-streaming).** `POST /api/v1/chat`. `GET /api/v1/nodes/{id}` returns the node with its text. `GET /api/v1/nodes/{id}/path` returns the ancestor_path for a citation click.

**2. Request.** `{question: string (1..2000 chars), corpus_id?: string (defaults to the configured MVP corpus), conversation_id?: string (uuid; the server creates one if it's absent)}`.

**3. Answered response (200).** `{status: "answered", conversation_id, message_id, answer_text, citations: [{marker: int, node_id, cite_key, path: [{id, kind, cite_key, title}]}]}`. `answer_text` carries inline markers `[1]`, `[2]` and so on. The path runs root to leaf, starting at a Corpus (or the CourtRule root) and ending at a Section or CourtRule. Every marker has a citation, and every citation is used in the text.

**4. Refusal (200, not an error).** `{status: "refused", conversation_id, message_id, reason: "no_cited_path" | "out_of_scope", message: string (user-facing), citations: []}`. The backend checks every citation path against LegalGraphStore before responding. Anything that fails the check becomes a refusal, so an answer without valid paths is never returned as `answered`.

**5. Errors.** RFC 9457 `application/problem+json` with `{type, title, status, detail, code}`. The statuses are 400 for validation, 404 for an unknown corpus, conversation or node, 429, 500, and 503 when the store is unavailable. Streaming is out of v1, and a future SSE v2 must end with the same final shape. The client timeout is 30 s. v1 has no auth and runs private or local only, and it must not be exposed publicly until auth lands.

**Acceptance.** (a) An answered response always has at least one citation, and every path checks out against the store. (b) A question with no cited path gets a refusal with `no_cited_path`. (c) Markers and citations match one to one. (d) Errors are problem+json with the listed codes. (e) The OpenAPI file lints clean in CI, and the web types are generated from it, not written by hand. (f) Node and path endpoints return 404 for unknown ids.

## Amendment 1 (Architect, 2026-11-28)

The canonical `docs/api/chat-v1.openapi.yaml` is validated with openapi-spec-validator and is committed to the repo word for word. (The YAML originally posted inline in the ticket comment is superseded by the committed file; see amendment 3.)

## Amendment 2 (Architect, 2026-11-28)

In the OpenAPI Node schema, `source_url` is renamed to `source_uri` (nullable string) to match ADR-001 rev3. ADR-001 doesn't change, and there's only one field. Nothing else in the YAML changes, and it re-validated clean. Default MVP corpus_id is `michigan-mcl-mcr` (Python's call).

## Amendment 3 (Architect, 2026-11-28)

The API Node is a DTO over the ADR-001 port Node. It now also carries `corpus_id` (required) and `version_tag` (nullable), because legal citations need to show their provenance and version. It keeps `parent_id` (nullable). The canonical spec is committed on main: [docs/api/chat-v1.openapi.yaml](https://github.com/DakineMI/mi_legal_research/blob/main/docs/api/chat-v1.openapi.yaml) (commit 7997f39). That file replaces the YAML posted in the comments on the ticket.

<!-- Source: Notion "Graph model with hierarchy" (Order 2 ticket) comments, https://app.notion.com/p/3e3c1d1d9fd281f3b104d7b47b207638 -->

**ADR-002 amendment 4: chat endpoint implementation (Architect, 2026-11-28).** The spec on main was updated at commit 31027db.

**Answerer**
1. **Answerer:** port + deterministic fake for tests, plus a production adapter in the same PR, all built on one OpenAI-compatible chat-completions client configured by `ANSWERER_BASE_URL`, `ANSWERER_MODEL` and `ANSWERER_API_KEY` (optional). The default is local (Ollama or LM Studio) with a ~4B instruct model. The model chosen and why go in the README, and anything up to 9B can be set by config. The model only receives retrieved node texts with their ids, and must return structured JSON: {answer_text with [n] markers, citations [{marker, node_id}], out_of_scope: bool}. The backend rejects any node_id that wasn't retrieved and validates every path through the store. On any failure it refuses with `no_cited_path`, never answers without citations. The adapter's test is skipped without a live endpoint.
2. **Retrieval:** v1 uses only the existing port. Extract cite keys from the question (MCL and MCR patterns), then call `search_cite_key`, then `children` to expand context. If retrieval finds nothing, refuse with `no_cited_path`. Full-text or semantic retrieval comes in **ADR-003 retrieval** (Architect owns it, next). No new search API in this PR.
3. **Refusal reasons:** `out_of_scope` when the model sets out_of_scope (it isn't a Michigan-law question, or it names another jurisdiction). `no_cited_path` when there's no retrieval hit, citations are invalid, or the model output is malformed.

**Storage and request handling**

4. **Conversation storage:** store the full history in the same SQL store: `conversations(id, corpus_id, created_at)` and `messages(id, conversation_id, role, text, status, citations json, created_at)`. The answerer sees the last 6 turns. A well-formed unknown uuid returns 404 `not_found`. A malformed one returns 400 `validation_error`.
5. **Rate limiting:** 429 stays reserved. No limiter in v1.
6. **Web stack:** FastAPI + uvicorn, with Pydantic v2 models. A test validates real responses against `docs/api/chat-v1.openapi.yaml`, for example with openapi-core.
7. **Path roots:** every valid path starts at the `Corpus` root, and CourtRules sit under it.
8. **parent_id:** yes, derive `parent_id` from `ancestor_path` (null at the root). No port change.

**Errors and limits**

9. **Problem type:** `Problem.type` is always `about:blank`. `code` is what clients key on.
10. **Refusal messages:**
    - `no_cited_path`: "I couldn't find a Michigan statute or court rule that supports an answer, so I won't guess."
    - `out_of_scope`: "That's outside the Michigan statutes and court rules this tool covers."
11. **Private by default:** bind to 127.0.0.1 by default (`HOST` override) and document it. No CORS: web uses a Vite dev proxy for `/api` and is served same-origin otherwise.
12. **Server deadline:** 25 s server-side, under the client's 30 s. A timed-out answerer returns 504, code `answer_timeout` (new).
13. **Unknown corpus_id:** an unknown corpus_id is one with no Corpus node of that id, and it returns 400 `validation_error`.

**Docs**

14. **ADR files:** Python's Order 1 PR adds `docs/ADR-001-graph-hierarchy.md` (rev3) and `docs/ADR-002-chat-api.md` with amendments 1 to 4, copied verbatim from Notion.
