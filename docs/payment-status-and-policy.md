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

On an agent profile, the spending policy shows the per-transaction cap, daily
cap, and remaining daily allowance. Switching wallets reloads the policy and
discards responses from the previous load. If loading fails, **Retry loading
spending policy** reads the policy again. A draft stays available when switching
back to the owner wallet. Saving is available only to that wallet.

On an agent score card (`frontend/components/AgentCard.tsx`), the card keeps
showing the **last confirmed score** and its timestamp. If a payment settles
while the card stays mounted and the score request returns a stale value, the
card does not overwrite the confirmed score. It marks the card **Stale**, shows
the stale value that was received, and offers **Retry score**. The retry path
only re-reads the score; it never repeats the payment. The current page, sort,
rank, and links stay in place during recovery. If the score request fails, the
card keeps the last confirmed score and offers the same retry path. A fresh score
clears the notice and announces the confirmed value.
