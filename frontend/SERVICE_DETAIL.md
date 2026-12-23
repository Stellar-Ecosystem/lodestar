# Service detail provenance

`/services/[id]` displays the registry contract record returned by
`GET /api/services/:id`, rather than reusing a cached registry listing. The page
labels the on-chain service ID and source of the fields. Reputation starts with
that response and updates after a successful vote; the label does not promise
live synchronization or identify a ledger snapshot the API does not provide.

Detail cards show the complete endpoint (including query parameters), provider,
and description. Copy and Use Endpoint both copy that detail endpoint. Listing
cards retain their compact presentation. Detail rows wrap, endpoint text can
break anywhere, and controls remain in normal document flow when text grows.

## Mobile regression check (mock data only)

1. Serve the frontend locally and mock `/api/services/42` with a long endpoint
   different from the endpoint returned by `/api/services`.
2. Open `/services/42` at 320 CSS pixels, then enlarge text to 200%.
3. Verify the ID, source, full endpoint, provider, and controls are readable
   without horizontal scrolling or clipped text. Tab to Copy and Use Endpoint;
   verify both copy the detail endpoint, not the listing endpoint.
4. Mock a reputation response and verify the vote uses service ID 42.
5. Mock a failing detail request: no stale listing or endpoint control appears.

`npm test -- --runInBand ServiceDetail` covers record selection, full-field
rendering, copying, voting, and failure behavior. A real browser is required for
layout and zoom checks; jsdom does not measure rendered geometry.
