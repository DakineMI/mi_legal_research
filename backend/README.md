# MI Legal backend — Order 1 ingest

Stdlib-only Python package (`mi_legal`) that loads a small MCL/MCR hierarchy
into the ADR-001 `LegalGraphStore` port. There is no HTTP server here; the
chat API is Orders 3–4 (see `../docs/ADR-002-chat-api.md`).

## Setup and tests

```sh
cd backend
uv venv --python 3.12
uv sync
uv run pytest -q
```

Plain `pip install -e '.[dev]'` / `python -m pytest -q` also works. Runtime
dependencies: none (Python 3.11+ standard library only; `sqlite3`).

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
`{"id", "kind", "cite_key", "title", "corpus_id", "text", "source_uri",
"version_tag", "parent_id"}` records. Every record's `corpus_id` must equal
the file's; `parent_id` is required and is `null` for roots. The loader
writes only through the store, never direct SQL, and re-ingesting a fixture
removes nodes of that corpus that are no longer listed. Writes are atomic:
a failed ingest leaves the store unchanged.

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
