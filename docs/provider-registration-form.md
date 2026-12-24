# Provider registration form

The provider registration form at `/register` lets a connected wallet register an
x402 service endpoint. It is implemented in
`frontend/components/RegisterForm.tsx`.

## Boundary states

- Service name: 3 characters is the minimum accepted value and 64 characters is
  the maximum accepted value. Shorter or longer values show an error and disable
  the form button. The form shows these limits next to the name control and
  announces when the value reaches either limit.
- Description: 10–256 characters.
- Endpoint URL: must be an absolute `https://` URL and must be at most 256 characters.
- Price: at least `0.0001` USDC.

## Review before signing

Submitting the form does not sign immediately. The form first checks all pages of
active services returned by `GET /api/services?dense=1` for an active service
from the connected wallet with the same endpoint. Dense pagination skips inactive
services inside the contract and returns explicit `pagination.hasMore` metadata,
so a short or empty raw slice cannot hide a later active endpoint. If the same
provider already has an active service at the endpoint, the form stops and asks
for a different URL. Another provider may use the same endpoint, because the
registry duplicate key is provider plus endpoint. This check is a preflight; the
registry enforces provider-scoped uniqueness again when the transaction is
prepared and signed. If the lookup fails, the form shows a retryable error and
does not create a signable preview.

When the endpoint is unique, the form shows a review section with the exact
values that will be signed: service name, description, endpoint URL, price,
category, provider address, and network (Stellar Testnet). Nothing is sent to the
wallet until the user chooses **Sign and register**.

## Recovery

- If the endpoint (or another detail) changes after the preview, the sign button
  is disabled and an alert asks the user to update the preview. The old preview
  cannot be signed, so no registration or payment is duplicated. **Update
  preview** refreshes the snapshot after re-running the duplicate check.
- If the connected wallet address changes after the preview, the preview is
  marked stale in the same way and must be updated before signing. The form also
  asks the wallet for its active address after transaction preparation and before
  the signing request; if it differs from the reviewed provider address, signing
  stops and the preview is cleared.
- **Cancel** invalidates an in-flight preview check, so a late response cannot
  reopen a cancelled preview or move focus.
- If the wallet rejects the signing request, the error is announced and the form
  keeps all input and the preview. The user can retry signing or edit details.
- **Edit details** returns focus to the form. **Cancel** closes the preview, keeps
  the entered values, and returns focus to the service name field.

## Accessibility

- Every control has a visible label linked with `htmlFor`.
- Hints and errors are linked to their controls with `aria-describedby`, and
  invalid controls set `aria-invalid`.
- Errors use `role="alert"`; state changes are announced in a polite live region.
- The polite live region stays mounted in the pending and success views, so the
  submission and completion announcements are always available.
- Focus moves to the review heading after a preview is built, to the error alert
  when signing fails, and back to the form when editing or cancelling.
- All actions are buttons inside natural keyboard order, and the flow can be
  completed or abandoned with the keyboard.
