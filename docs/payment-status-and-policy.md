# Payment status and spending policy

In the Live Agent Demo, choose a service category and activate **Run Agent**.
The demo lists the selected service and its USDC quote. While the demo runs,
focus moves to **Stop watching** and the status region announces progress.
Stopping while a payment request is in flight can leave settlement unknown.

When the backend returns a transaction hash, the status says **Payment settled**
and shows the full payment reference with a Stellar Explorer link. If settlement
polling expires without a hash, the demo shows **Settlement unknown** and
**Payment reference unavailable**. Check recent activity before starting
another run.

This settlement-polling status is separate from x402 proof verification. The
backend logs each supplied proof's normalized verification outcome with its
request ID. `verification_timeout` means the facilitator call timed out;
`rejected`, `reused_proof`, and `wrong_network` indicate an explicit
verification rejection. Proof material and facilitator error text are not
included in those logs.

On an agent profile, the spending policy shows the per-transaction cap, daily
cap, and remaining daily allowance. Switching wallets reloads the policy and
discards responses from the previous load. If loading fails, **Retry loading
spending policy** reads the policy again. A draft stays available when switching
back to the owner wallet. Saving is available only to that wallet.
