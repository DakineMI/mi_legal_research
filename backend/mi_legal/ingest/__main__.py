"""CLI: ``python -m mi_legal.ingest --db PATH [--fixture PATH]``."""

from __future__ import annotations

import argparse
from collections.abc import Sequence

from mi_legal.graph import SqliteGraphStore

from .loader import ingest_fixture


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Ingest the MCL/MCR fixture into SQLite"
    )
    parser.add_argument(
        "--db", required=True, help="SQLite path (':memory:' is allowed)"
    )
    parser.add_argument(
        "--fixture",
        default=None,
        help="fixture JSON (defaults to the packaged fixture)",
    )
    args = parser.parse_args(argv)

    with SqliteGraphStore(args.db) as store:
        counts = ingest_fixture(store, args.fixture)

    print(
        f"Ingested {counts.nodes} nodes and {counts.parent_edges} parent edges "
        f"into {args.db}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
