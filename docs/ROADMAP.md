# Roadmap

Last reviewed: 2026-11-28

Priority order; incomplete features come before polish.

1. Land Order 1 PR #1 (`python/order1-ingest` → `main`) so the chat branch has
   a clean base.
2. Review and merge the chat API v1 branch. Keep it local/private until auth
   exists; do not expose the unauthenticated server publicly.
3. Validate the production adapter against a live Ollama/LM Studio endpoint
   with `ANSWERER_BASE_URL` (and confirm the default model's JSON reliability
   on Jonathan's Mac).
4. Wire the web client to generated types from `docs/api/chat-v1.openapi.yaml`
   using the Vite `/api` dev proxy.
5. Implement ADR-003 retrieval: semantic/full-text search behind the same
   backend boundary, keeping citation validation unchanged.
6. Add auth before any non-local exposure; then add rate limiting so the
   reserved 429 `rate_limited` mapper becomes reachable.
7. Consider streaming/SSE v2 only after v1 is stable; it must end with the same
   final response shape.
