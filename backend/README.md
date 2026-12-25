# Lodestar Backend

## Rate Limiting

The backend uses `express-rate-limit` for anti-spam protection on public write endpoints (e.g., `POST /reputation/:id`, `POST /agents/register`).

### Deployment Considerations

By default, rate limiting uses an in-memory store, which means limits are applied per process. When running multiple replicas behind a load balancer, the effective limit is multiplied by the number of replicas.

To enforce limits in aggregate across multiple instances, configure a shared Redis store by setting the `REDIS_URL` environment variable.

## Demo-run caching

`POST /api/demo-run` caches the on-chain service record in Redis for 15 seconds by default (`DEMO_RUN_CACHE_TTL_SECONDS` overrides the positive-integer TTL). Set `REDIS_URL` to enable the shared cache; if Redis is unavailable, the route falls back to the contract lookup. The paid demo request and activity recording are never cached or skipped. Successful responses include a private `Cache-Control` header and a weak `ETag`; a matching `If-None-Match` receives `304` only after the demo run has executed. Cache lookups and hit rates are emitted as structured `demo_service_cache` logs and are available at `GET /api/demo-run/metrics`.

## Request deadlines, caching and throttling

`POST /api/reputation/:id` gives up on a slow RPC node after `REPUTATION_TIMEOUT_MS` (default 20000) and answers `504 UPSTREAM_TIMEOUT`; the expiry is counted and exposed at `GET /api/metrics`. `GET /api/health` is cached for `HEALTH_CACHE_TTL_SECONDS` (default 5, Redis-backed when `REDIS_URL` is set), serves `Cache-Control` + `ETag`, answers a matching `If-None-Match` with `304`, and replays a repeat carrying the same `Idempotency-Key` for `HEALTH_IDEMPOTENCY_TTL_SECONDS` (default 300). `GET /demo/weather` is throttled by the shared limiter at `WEATHER_RATE_LIMIT_MAX` per `WEATHER_RATE_LIMIT_WINDOW_MS` (default 30 per 60 s per IP) and answers `429` with `Retry-After`.

## Search demo route boundary

`GET /demo/search` validates `params`, `query`, and `body` at the route boundary before calling the upstream search provider or recording activity:

- `q` (required string): trimmed, with control characters replaced by spaces and internal whitespace collapsed to single spaces. The normalized query must be between 1 and 256 characters inclusive.
- `demoRunId` (optional string): trimmed, 1 to 64 characters.
- Unexpected path parameters or request bodies are rejected.

Error responses use HTTP `400` with `{ "error": "<message>", "code": "<code>" }`:

- `MISSING_QUERY` — `q` is omitted or empty.
- `INVALID_QUERY` — `q` is non-string/repeated, empty after trimming, exceeds 256 trimmed characters, or `demoRunId` is invalid.
- `INVALID_PARAMS` / `INVALID_BODY` — unexpected path parameters or body fields were supplied.

Successful responses forward the normalized `q` upstream and return `{ "query": "<normalized q>", "results": [...] }` (with `x-payment-transaction` echoed when present) so forwarded query and response attribution match.

## Demo Scripts

`scripts/demo/boost-scores.js` is a demo-only utility that inflates agent scores for UI demonstrations. It refuses to run unless `DEMO_MODE=true` and rejects any contract ID listed in `contract/deployments.json`. Do not use this script against a real deployment.
