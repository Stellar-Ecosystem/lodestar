# Payment status and spending policy

In the Live Agent Demo, choose a service category and activate **Run Agent**.
The demo lists the selected service and its USDC quote. While the demo runs,
focus moves to **Stop watching** and the status region announces progress.
Stopping while a payment request is in flight can leave settlement unknown.

When the backend returns a transaction hash, the status says **Payment settled**
and shows the full payment reference with a Stellar Explorer link. If settlement
polling expires without a hash, the demo shows **Settlement unknown** and
**Payment reference unavailable**.

If the payment request is submitted but confirmation does not arrive before the
timeout, the demo aborts the wait, keeps the attempted service and quote visible,
and shows **Payment outcome unknown**. While the outcome is unknown,
**Run Agent** and the category picker stay disabled so a retry cannot submit a
second payment. Use **Check activity** to review recent entries, then activate
**I checked activity — enable new run** to unlock another run.

On an agent profile, the spending policy shows the per-transaction cap, daily
cap, and remaining daily allowance. Switching wallets reloads the policy and
discards responses from the previous load. If loading fails, **Retry loading
spending policy** reads the policy again. A draft stays available when switching
back to the owner wallet. Saving is available only to that wallet.
