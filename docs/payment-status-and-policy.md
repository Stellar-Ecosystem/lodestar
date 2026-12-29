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

While a Freighter session is connected, an account switch in the extension is
propagated to the app: the header shows the new address, the balance refreshes,
and the agent profile reloads the spending policy for the new wallet. The old
balance is cleared so it is never shown with the new address. At 320px width
and 200% text zoom the wallet control wraps, the address truncates with the
full address in its title and accessible name, and the disconnect button stays
a labelled touch target.
