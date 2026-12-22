# Service detail provenance

The service detail page at `/services/[id]` fetches the registry record for
that exact on-chain service ID instead of reusing fields from a cached
registry listing. The page labels the on-chain service ID and states that the
displayed fields come from the registry record fetched for the detail page.

When navigation moves to another detail URL, a late response for the previous
ID is ignored so it cannot overwrite the new service. If metadata for a
detail URL cannot be loaded, the page metadata falls back to a generic
`Service #<id>` title rather than showing stale service fields.

Reputation votes are guarded while a vote is in flight, so repeated clicks do
not submit duplicate actions for the same service.
