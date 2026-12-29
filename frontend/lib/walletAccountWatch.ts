import { WatchWalletChanges } from '@stellar/freighter-api';
import { isFreighterInstalled } from './freighter';

// How often Freighter is polled for an account switch while a session is active.
export const WATCH_INTERVAL_MS = 1000;

/**
 * Subscribe to Freighter account changes.
 *
 * `WatchWalletChanges` polls the extension and only invokes the callback when
 * the address or network actually changes. We ignore error events and empty
 * addresses so a locked or temporarily unavailable extension does not look
 * like an explicit disconnect. Returns a cleanup function that stops polling.
 */
export function watchFreighterAccount(onChange: (address: string) => void): () => void {
  if (!isFreighterInstalled()) return () => {};

  const watcher = new WatchWalletChanges(WATCH_INTERVAL_MS);
  let stopped = false;

  const { error } = watcher.watch(({ address, error: watchError }) => {
    if (stopped || watchError || !address) return;
    onChange(address);
  });

  if (error) return () => {};

  return () => {
    stopped = true;
    watcher.stop();
  };
}
