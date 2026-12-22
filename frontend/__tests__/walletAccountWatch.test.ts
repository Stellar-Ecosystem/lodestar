jest.mock('@stellar/freighter-api', () => ({
  WatchWalletChanges: jest.fn(),
}));
jest.mock('../lib/freighter', () => ({
  isFreighterInstalled: jest.fn(() => true),
}));

import { WatchWalletChanges } from '@stellar/freighter-api';
import { isFreighterInstalled } from '../lib/freighter';
import { watchFreighterAccount, WATCH_INTERVAL_MS } from '../lib/walletAccountWatch';

type WatchCallback = (params: {
  address: string;
  network: string;
  networkPassphrase: string;
  error?: unknown;
}) => void;

function setupWatcher(watchResult: { error?: unknown } = {}) {
  const stop = jest.fn();
  let callback: WatchCallback | undefined;
  const watch = jest.fn((cb: WatchCallback) => {
    callback = cb;
    return watchResult;
  });
  (WatchWalletChanges as jest.Mock).mockImplementation(() => ({ watch, stop }));
  return {
    watch,
    stop,
    emit: (params: Parameters<WatchCallback>[0]) => callback?.(params),
  };
}

describe('watchFreighterAccount (#1380)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (isFreighterInstalled as jest.Mock).mockReturnValue(true);
  });

  it('does not start polling when Freighter is not installed', () => {
    (isFreighterInstalled as jest.Mock).mockReturnValue(false);

    const stop = watchFreighterAccount(jest.fn());

    expect(WatchWalletChanges).not.toHaveBeenCalled();
    expect(() => stop()).not.toThrow();
  });

  it('forwards a changed address and ignores errors or empty addresses', () => {
    const { emit } = setupWatcher();
    const onChange = jest.fn();

    watchFreighterAccount(onChange);

    expect(WatchWalletChanges).toHaveBeenCalledWith(WATCH_INTERVAL_MS);

    emit({ address: '', network: '', networkPassphrase: '' });
    emit({
      address: 'GOLD',
      network: '',
      networkPassphrase: '',
      error: { message: 'locked' },
    });
    emit({ address: 'GNEW', network: 'TESTNET', networkPassphrase: 'pass' });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('GNEW');
  });

  it('stops polling and ignores late callbacks after cleanup', () => {
    const { stop, emit } = setupWatcher();
    const onChange = jest.fn();

    const cleanup = watchFreighterAccount(onChange);
    cleanup();
    emit({ address: 'GNEW', network: 'TESTNET', networkPassphrase: 'pass' });

    expect(stop).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('returns a safe cleanup when watch reports an error', () => {
    setupWatcher({ error: { message: 'unavailable' } });
    const onChange = jest.fn();

    const cleanup = watchFreighterAccount(onChange);

    expect(() => cleanup()).not.toThrow();
    expect(onChange).not.toHaveBeenCalled();
  });
});
