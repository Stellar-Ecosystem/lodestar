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

The backend applies the same rule to direct x402 calls: a unique proof is
settled at most once, and reused or in-flight proofs return HTTP `409`. A
settlement failure response with `PAYMENT_SETTLEMENT_UNCERTAIN`, or a response
with `x-payment-uncertain: true`, means the outcome could not be fully
confirmed. Check activity and the transaction on Stellar Explorer before using
a new proof; do not resubmit the uncertain proof.

On an agent profile, the spending policy shows the per-transaction cap, daily
cap, and remaining daily allowance. Switching wallets reloads the policy and
discards responses from the previous load. If loading fails, **Retry loading
spending policy** reads the policy again. A draft stays available when switching
back to the owner wallet. Saving is available only to that wallet.
