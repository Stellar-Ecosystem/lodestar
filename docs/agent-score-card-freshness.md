# Agent Score Card Freshness

`frontend/components/AgentCard.tsx` displays score freshness metadata alongside each agent's credit score so users can verify when a score was last confirmed, including on narrow mobile viewports (`320px`) and at `200%` text zoom.

## Observable behavior

- **Last confirmed score**: Tracks and displays the most recent finite agent score (`Last confirmed score: <score>`). If a refresh fails or a transient non-finite score is received, the last confirmed score remains visible.
- **Score timestamp**: Displays a `<time>` element (`Score updated HH:MM:SS UTC`) that updates when a payment completes while the card stays mounted (updating `score`, `total_payments`, `successful_payments`, or `last_active`) or when a manual refresh succeeds.
- **Refresh control**: Provides a `Refresh score` button wired to `onRefresh` (used by `/agents` to trigger SWR revalidation). The control maintains a `44px` minimum tap target and wraps cleanly with `flex-wrap`, `min-w-0`, and `[overflow-wrap:anywhere]` so the control, timestamp, and last confirmed score remain readable and operable at `320px` and `200%` text zoom.
