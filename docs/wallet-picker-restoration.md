# Wallet picker restoration

Lodestar persists a non-secret connection hint (`walletId`, public `address`,
`savedAt`) so a reload can re-verify the previous wallet with its provider. The
picker surfaces that context instead of starting from a blank list.

## Transitions

| State | Context signals | Picker behaviour |
| --- | --- | --- |
| Connected | `status: 'connected'`, `activeWalletId` | The connected wallet is marked **Active** (`aria-current="true"`). |
| Previously disconnected | `status: 'not-connected'`, `activeWalletId: null`, `lastWalletId` set | The last wallet stays selected and marked **Last used**, so it is immediately recoverable. |
| Reload, provider rejects reconnect | Restoration clears the stored hint and leaves `lastWalletId` in memory | The picker opens with the rejected wallet selected and recoverable; the user can select another wallet or retry the same one. |
| Connection attempt pending | `loading` wallet set | Every wallet button is disabled and an in-flight guard ignores repeat clicks, so one attempt cannot fire twice. |
| Attempt fails | Error type/message shown | The attempted wallet remains selected; **Retry Connection** reuses that selection. A successful attempt closes the picker once. |

`WalletPickerModal` never trusts the stored address: restoration always asks the
provider again. Failed restoration keeps the wallet id only in component state
for recovery, not in storage. Nothing secret is persisted, and tests stub the
Stellar Wallets Kit on testnet fixtures rather than touching live funds.

## Focused tests

- `frontend/__tests__/WalletPickerModal.test.tsx` covers active-wallet marking,
  recoverable selection after rejection, retry, and duplicate-action prevention.
- `frontend/__tests__/WalletPickerRestoration.test.tsx` covers the reload
  transitions with deterministic provider fixtures: previously disconnected
  wallets, provider reconnect rejection, safe retry, and single close.
- `frontend/__tests__/WalletPersistence.test.tsx` covers hint storage and
  provider re-verification.
