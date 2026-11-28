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
