# Service detail and payment recovery

The service detail route is a read-only registry lookup. A failed detail request
can be retried directly without invoking the x402 payment endpoint. The return
link accepts only a same-origin `/registry` path and retains its query string,
so users can return to their prior registry context without trusting an
arbitrary redirect URL.

The agent demo uses an idempotency key for each `POST /api/demo-run`. The
backend reserves that key before awaiting service discovery or contacting an
x402 endpoint. Concurrent requests with the same key are rejected while the
first request is pending, and completed or failed results are replayed rather
than executing another paid request.

The browser stores the unresolved key in session storage. If the response is
lost or the server cannot confirm settlement, the demo remains locked and
instructs the user to inspect the activity feed or Stellar testnet transaction
before proceeding. A new payment run is enabled again only after a response
contains a transaction hash. The idempotency store follows the backend's
existing in-memory 24-hour mechanism; deployments with multiple backend
processes should share a durable store before relying on cross-process
deduplication.

All recovery tests use mocked HTTP responses; no live funds are used.
