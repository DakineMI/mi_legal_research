# MI Legal backend — graph ingest and chat API v1

Python package (`mi_legal`) that loads a small MCL/MCR hierarchy into the
ADR-001 `LegalGraphStore` port and serves the ADR-002 v1 chat API over it.
The graph layer is stdlib-only; the API adds FastAPI, uvicorn, and Pydantic v2.

## Setup and tests

```sh
cd backend
uv venv --python 3.12
uv sync
uv run pytest -q
```

API tests run the same graph-backed assertions on the in-memory stub and
SQLite and validate real responses against `../docs/api/chat-v1.openapi.yaml`
with openapi-core; no live model is called. Ruff is not configured in this
repo.

Plain `pip install -e '.[dev]'` / `python -m pytest -q` also works. Python
3.11+; the graph layer uses only the standard library (`sqlite3`), and the
API adds FastAPI, uvicorn, and Pydantic v2.

## Ingest

```sh
cd backend
uv run python -m mi_legal.ingest --db ./mi_legal.db
uv run python -m mi_legal.ingest --db :memory: --fixture path/to/other.json
```

The CLI prints the number of nodes and parent edges loaded. `--db :memory:`
is allowed. Re-running with the same fixture is idempotent: ids and edges
are stable, so the counts stay the same. A custom fixture uses the same
JSON shape as the packaged one: `{"corpus_id": ..., "nodes": [...]}` with
`{"id", "kind", "cite_key", "title", "text", "source_uri", "version_tag",
"parent_id"}` records (`parent_id` is `null` for the root). The loader
writes only through `LegalGraphStore`, never direct SQL.

## Chat API v1 (ADR-002, amendments 1–4)

Ingest a database first, then serve the API:

```sh
cd backend
uv run python -m mi_legal.ingest --db ./mi_legal.db
uv run uvicorn mi_legal.api.server:app --host 127.0.0.1 --port 8000
# equivalent: uv run python -m mi_legal.api.server
```

The server binds **`127.0.0.1`** by default; set `HOST` (and optionally `PORT`,
default `8000`) to override. `MI_LEGAL_DB` selects the SQLite file (default
`./mi_legal.db`). v1 is non-streaming, unauthenticated, and for private/local
use only. There is no CORS middleware: the web app uses a Vite dev proxy for
`/api` and is otherwise same-origin. Do not expose this server publicly.

Endpoints (mounted at `/api/v1`, exactly as in
`../docs/api/chat-v1.openapi.yaml`):

- `POST /api/v1/chat` — `200` with `answered` or `refused`; refusals are a
  normal outcome (`no_cited_path` when nothing citable was retrieved or the
  citations fail validation, `out_of_scope` when the model sets that flag).
- `GET /api/v1/nodes/{id}` — API node DTO with nullable `parent_id`, derived
  from `ancestor_path`; no port changes.
- `GET /api/v1/nodes/{id}/path` — root-to-leaf breadcrumb.

Errors are RFC 9457 `application/problem+json` with `type: about:blank` and a
machine-readable `code`. The answerer deadline is 25 s (under the client's
30 s); exceeding it returns `504` / `answer_timeout`. Every `answered` body
has at least one citation whose `node_id` was actually retrieved and whose
path checks out against the store; otherwise the response is a `no_cited_path`
refusal. Conversation history is stored in `conversations` and `messages`
tables in the **same** SQLite file as the graph, and the answerer receives the
last six stored message rows.

### Answerer configuration

| Env var | Default | Purpose |
| --- | --- | --- |
| `ANSWERER_BASE_URL` | `http://127.0.0.1:11434/v1` | OpenAI-compatible chat-completions endpoint (Ollama default; LM Studio also works) |
| `ANSWERER_MODEL` | `qwen2.5:3b-instruct` | Local instruct model |
| `ANSWERER_API_KEY` | unset | Optional bearer token |

The default model is **`qwen2.5:3b-instruct`**: a ~3B-parameter instruct model
(~4B class), small enough for Jonathan's Mac (roughly 2 GB of weights, well
under the ~9B local ceiling), and reliable at the strict JSON-output shape the
backend requires. Anything up to ~9B can be selected by setting
`ANSWERER_MODEL`. The model only sees retrieved node ids and texts; it returns
`{answer_text, citations: [{marker, node_id}], out_of_scope}`. The backend
fills `cite_key` and `path` and validates every citation. `uv run python -m
mi_legal.ingest` and the API tests never call a live model; the adapter's live
test is skipped unless `ANSWERER_BASE_URL` is set.

## Port summary

`mi_legal.graph` re-exports `Node`, `NodeKind`, `LegalGraphStore`,
`InMemoryGraphStore`, `SqliteGraphStore`, and `DEFAULT_CORPUS_ID`
(`michigan-mcl-mcr`). Node kinds are `Corpus`, `Division`, `Section`,
`CourtRule`; `cite_key` is unique per corpus.

The port has exactly seven operations: `upsert_node`, `upsert_parent`,
`get_node`, `get_node_by_cite_key`, `children`, `ancestor_path`, and
`search_cite_key` (see `graph/port.py` for the exact signatures). There
is deliberately no `parent_id` accessor. `upsert_parent` sets a single PARENT edge: re-pointing a child
replaces the old edge. Unknown ids raise `KeyError`; self-parenting,
cycles, cross-corpus parents, and duplicate `(corpus_id, cite_key)` for a
different id raise `ValueError`. `children` and `search_cite_key` are
deterministically ordered by `cite_key` then `id`; `ancestor_path` runs
root..leaf inclusive of the node.

## Fixture and text honesty

`mi_legal/ingest/fixtures/mcl_mcr_slice.json` contains a corpus root, an
MCL chapter 750 division with five well-known sections, and a court-rules
division with four MCR rules. Every `text` value is **verbatim text fetched
from the official source**: MCL sections from `legislature.mi.gov` (site
states complete through PA 114 of 2026) and MCR rules from the Michigan
Courts Chapter 2 HTML rule book (updated effective 2026-09-01). HTML
entities were decoded and whitespace normalized; site navigation and
history notes are not part of the stored text. No statutory language was
invented or paraphrased; `source_uri` on each leaf points to its official
page, and `version_tag` is `fixture-2026-11-28`.
