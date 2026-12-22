# Lodestar Backend

## Rate Limiting

The backend uses `express-rate-limit` for anti-spam protection on public write endpoints (e.g., `POST /reputation/:id`, `POST /agents/register`).

### Deployment Considerations

By default, rate limiting uses an in-memory store, which means limits are applied per process. When running multiple replicas behind a load balancer, the effective limit is multiplied by the number of replicas.

To enforce limits in aggregate across multiple instances, configure a shared Redis store by setting the `REDIS_URL` environment variable.

## x402 payment proof consistency

The paid demo endpoints (`GET /demo/weather` and `GET /demo/search`) reconcile
payment identity, verification and settlement before returning data or recording
side effects.

- **Boundary validation:** `PAYMENT-SIGNATURE` must be base64-encoded x402 v2 JSON
  for scheme `exact`, network `stellar:testnet`, the route's exact USDC price,
  testnet USDC (`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`), and
  the configured `PAYMENT_ADDRESS`. Wrong version, scheme, network, asset,
  recipient or amount, or a missing transaction, is rejected with HTTP `402` and
  a stable `code` (`PAYMENT_PROOF_MALFORMED`,
  `PAYMENT_PROOF_UNSUPPORTED_VERSION`, `PAYMENT_SCHEME_MISMATCH`,
  `PAYMENT_NETWORK_MISMATCH`, `PAYMENT_ASSET_MISMATCH`,
  `PAYMENT_RECIPIENT_MISMATCH`, `PAYMENT_AMOUNT_MISMATCH`). These checks happen
  before the facilitator, upstream provider, activity feed or on-chain credit
  are called.
- **Unique proof identity:** A proof is identified by `x402_` plus the SHA-256 of
  `scheme|network|transaction`. The backend atomically claims that identity in an
  in-memory ledger before verification. A concurrent or repeated proof gets HTTP
  `409` with `PAYMENT_PROOF_IN_PROGRESS`, `PAYMENT_PROOF_REUSED` (already
  settled), `PAYMENT_PROOF_UNCERTAIN` or `PAYMENT_PROOF_FAILED`. Settled proofs
  are never downgraded or credited again, and unresolved claims expire after
  24 hours.
- **Aligned outcomes:** On-chain agent credit and activity-feed recording run
  only after the facilitator confirms settlement for `stellar:testnet` with a
  non-empty transaction hash, and each runs at most once per proof. If settlement
  throws, reports a failed submitted transaction, returns another network, omits
  the transaction hash, or post-settlement credit/activity fails, the response
  and ledger report uncertainty instead of success: HTTP `402` with
  `PAYMENT_SETTLEMENT_UNCERTAIN` for failed settlement responses, or
  `x-payment-uncertain: true` with `x-payment-verification-status:
  settled_uncertain` when payment settled but credit or activity is uncertain.
  Clients must not retry with the same proof.
- **Response contract:** Paid responses include `x-payment-proof-id`,
  `x-payment-network`, `x-payment-verification-status` (`pending`, `verified`,
  `settled`, `settled_uncertain`, `failed` or `uncertain`),
  `x-payment-transaction` (authoritative transaction hash when known),
  `x-payment-credit-status` (`credited`, `skipped` or `uncertain`) and
  `x-payment-uncertain` when true. The x402 `PAYMENT-RESPONSE` header echoes the
  reconciled result (`proofId`, `network`, `transaction`, `creditStatus`,
  `uncertain`).

Focused coverage lives in `src/lib/x402Proof.test.js` and
`test/x402Proof.integration.test.js`; the integration suite mocks the facilitator
and never submits live Stellar transactions.

## Demo-run caching

`POST /api/demo-run` caches the on-chain service record in Redis for 15 seconds by default (`DEMO_RUN_CACHE_TTL_SECONDS` overrides the positive-integer TTL). Set `REDIS_URL` to enable the shared cache; if Redis is unavailable, the route falls back to the contract lookup. The paid demo request and activity recording are never cached or skipped. Successful responses include a private `Cache-Control` header and a weak `ETag`; a matching `If-None-Match` receives `304` only after the demo run has executed. Cache lookups and hit rates are emitted as structured `demo_service_cache` logs and are available at `GET /api/demo-run/metrics`.

## Request deadlines, caching and throttling

`POST /api/reputation/:id` gives up on a slow RPC node after `REPUTATION_TIMEOUT_MS` (default 20000) and answers `504 UPSTREAM_TIMEOUT`; the expiry is counted and exposed at `GET /api/metrics`. `GET /api/health` is cached for `HEALTH_CACHE_TTL_SECONDS` (default 5, Redis-backed when `REDIS_URL` is set), serves `Cache-Control` + `ETag`, answers a matching `If-None-Match` with `304`, and replays a repeat carrying the same `Idempotency-Key` for `HEALTH_IDEMPOTENCY_TTL_SECONDS` (default 300). `GET /demo/weather` is throttled by the shared limiter at `WEATHER_RATE_LIMIT_MAX` per `WEATHER_RATE_LIMIT_WINDOW_MS` (default 30 per 60 s per IP) and answers `429` with `Retry-After`.

## Demo Scripts

`scripts/demo/boost-scores.js` is a demo-only utility that inflates agent scores for UI demonstrations. It refuses to run unless `DEMO_MODE=true` and rejects any contract ID listed in `contract/deployments.json`. Do not use this script against a real deployment.
