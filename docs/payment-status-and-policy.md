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

On agent score cards (`frontend/components/AgentCard.tsx`), keyboard and
screen-reader users can reach the score freshness summary in normal tab order to
inspect the **Last confirmed score** and **Score timestamp** (rendered as a
UTC `<time>` element when a wall-clock timestamp is available, or the last
confirmed on-chain ledger). If a payment completes while a card stays mounted
and the subsequent score request returns a stale value, keyboard focus stays
undisturbed, the card retains the last confirmed score and timestamp, marks the
snapshot as **Stale**, and announces the stale state and last confirmed score
through a polite `role="status"` live region until a fresh score is confirmed.
