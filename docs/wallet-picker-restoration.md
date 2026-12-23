# Wallet picker restoration boundary

The wallet picker (`frontend/components/WalletPickerModal.tsx`) explains what
state it is in before the user chooses a wallet.

## What the user sees

- **Connected:** the modal names the active wallet (and its truncated public
  address) and marks that wallet button as `Active`.
- **Disconnected after a previous session:** the modal says there is no active
  wallet, names the last connected wallet, and marks that button as
  `Last connected`. The notice tells the user to select that wallet again and
  reconnect.
- **No previous session in this tab:** the modal says there is no active wallet
  and that a wallet only becomes active after the user selects it and approves
  the connection.

## Restoration rules

A saved connection hint (`lodestar.wallet.hint`) is verified with the wallet
provider on page load (`WalletContext` / `restoreWalletConnection`). The stored
address is never trusted on its own.

- Successful restoration makes the verified address active.
- A rejected, locked, missing, or failed provider restore clears the hint so the
  UI shows a disconnected state rather than a stale connection. The wallet id is
  still kept in memory for the current tab (`lastWalletId`) so the picker can
  show which wallet is recoverable.
- An explicit disconnect also clears the hint. The picker does not silently
  reconnect; the user must select the wallet and approve a fresh connection.
- The hint contains only a wallet id, public address, and timestamp. No secret
  keys, seeds, signatures, or session tokens are stored.

All wallet interactions use the Stellar testnet configuration in
`frontend/lib/wallet.ts`. Tests mock the wallet kit and Horizon responses; no
live funds are involved.
