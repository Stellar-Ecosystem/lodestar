# Registry signed-tx submission outcomes

`POST /api/registry/submit-signed-tx` emits exactly one structured log line per
request, `registry signed tx submission processed`, so operators can tell a
confirmation timeout from a rejection without reading prose (#1146).

| Field | Meaning |
| --- | --- |
| `requestId` | Same value as the `X-Request-Id` response header |
| `route` | `POST /api/registry/submit-signed-tx` |
| `outcome` | `success`, `rejected`, `timeout`, or `failed` |
| `durationMs` | Wall-clock duration of the request |
| `action` | Prepared action (`register`, `deactivate`, `reactivate`) once the submit token is validated |
| `txHash` | Transaction hash, when one is known |
| `id` | Service id returned by the contract (`success` only) |
| `code` | Error code returned to the client (`rejected` / `timeout`) |
| `errName` | Error class name (`failed` only) |

| `outcome` | Level | HTTP | What it means |
| --- | --- | --- | --- |
| `success` | info | 200 | Confirmed on-chain. |
| `rejected` | warn | 400 | Invalid body, expired/unknown submit token, XDR mismatch, or the network/contract rejected the tx. |
| `timeout` | warn | 504 | Sent but not confirmed in time (`TRANSACTION_TIMEOUT`). The tx **may still land**: look up `txHash` before asking the provider to sign again. |
| `failed` | error | 500 | Unexpected error (`SUBMIT_TX_ERROR`). |

Redaction: the signed XDR, the submit token, error messages and raw error
objects are never logged — only the error `code` or class name. Raw errors from
the RPC client can carry the request payload, which is why they are left out.
