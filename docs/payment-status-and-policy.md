# Payment status and spending policy

In the Live Agent Demo, choose a service category and activate **Run Agent**.
The demo lists the selected service and its USDC quote. While the demo runs,
focus moves to **Stop watching** and the status region announces progress.
Stopping while a payment request is in flight can leave settlement unknown.

When the backend returns a transaction hash, the status says **Payment settled**
and shows the full payment reference with a Stellar Explorer link. When the
response includes a ledger status, the status line and badge show **Payment
pending** versus **Payment confirmed** (or failed), so the outcome is clear
before acting. If settlement polling expires without a hash, the demo shows
**Settlement unknown** and **Payment reference unavailable**. Check recent
activity before starting another run.

On narrow screens down to 320px, including 200% text zoom, the category picker
and action buttons stack into full-width 44px-tall controls. The full transaction
hash wraps instead of overflowing, the ledger status badge remains visible, and
the Stellar Explorer link and **Run Agent** control stay operable after a pending
or confirmed outcome.

On an agent profile, the spending policy shows the per-transaction cap, daily
cap, and remaining daily allowance. Switching wallets reloads the policy and
discards responses from the previous load. If loading fails, **Retry loading
spending policy** reads the policy again. A draft stays available when switching
back to the owner wallet. Saving is available only to that wallet.
