# Wallet Picker Accessibility

The wallet picker modal (`frontend/components/WalletPickerModal.tsx`) is a
keyboard- and screen-reader-accessible dialog.

## Behavior

- Rendered with `role="dialog"`, `aria-modal="true"`, and `aria-labelledby`
  pointing at the "Connect Wallet" heading.
- The close control has an explicit `aria-label="Close wallet picker"`.
- Focus moves into the dialog on open, preferring the last used wallet (or the
  first option when there is none), and is restored to the previously focused
  element on close.
- `Tab`/`Shift+Tab` are trapped within the dialog; `Escape` closes it.
- While connecting, the active option reports `aria-busy="true"` and a polite
  live region announces the connection attempt.
- Errors render with `role="alert"`.

## Restoration after reload

`WalletProvider` records the wallet id from the persisted hint before attempting
restoration. If the provider rejects the reconnect, `restoreFailed` is exposed
through context. The wallet picker then marks that wallet as the last used
(`aria-current="true"`), focuses it, and announces in a polite live region that
it could not reconnect, so the user can retry it or pick another wallet.
