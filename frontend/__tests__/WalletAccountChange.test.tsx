/**
 * Wallet account change propagation (#1380).
 *
 * While connected, an account switch in the wallet must update the shared
 * address, persist the new public address, discard the previous balance, and
 * refresh the balance for the new account. Unmount or disconnect must stop
 * watching.
 */

import React from 'react';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';

jest.mock('@creit-tech/stellar-wallets-kit/sdk', () => ({
  StellarWalletsKit: {
    init: jest.fn(),
    setWallet: jest.fn(),
    fetchAddress: jest.fn(),
    signTransaction: jest.fn(),
  },
}));
jest.mock('@creit-tech/stellar-wallets-kit/modules/freighter', () => ({
  FreighterModule: class {},
  FREIGHTER_ID: 'freighter',
}));
jest.mock('@creit-tech/stellar-wallets-kit/modules/albedo', () => ({
  AlbedoModule: class {},
  ALBEDO_ID: 'albedo',
}));
jest.mock('@creit-tech/stellar-wallets-kit/modules/xbull', () => ({
  xBullModule: class {},
  XBULL_ID: 'xbull',
}));
jest.mock('@creit-tech/stellar-wallets-kit/modules/lobstr', () => ({
  LobstrModule: class {},
  LOBSTR_ID: 'lobstr',
}));
jest.mock('@creit-tech/stellar-wallets-kit/types', () => ({
  Networks: { TESTNET: 'Test SDF Network ; September 2015' },
}));
jest.mock('../lib/walletAccountWatch', () => ({
  WATCH_INTERVAL_MS: 1000,
  watchFreighterAccount: jest.fn(),
}));

import { StellarWalletsKit } from '@creit-tech/stellar-wallets-kit/sdk';
import { watchFreighterAccount } from '../lib/walletAccountWatch';
import { persistWalletHint, getWalletHint, FREIGHTER_ID } from '@/lib/wallet';
import { WalletProvider, useWallet } from '@/components/WalletContext';

const kit = StellarWalletsKit as unknown as {
  init: jest.Mock;
  setWallet: jest.Mock;
  fetchAddress: jest.Mock;
};

const ADDRESS = 'GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTU';
const OTHER_ADDRESS = 'GZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ';

function Probe() {
  const { status, address, balance, disconnect } = useWallet();
  return (
    <div>
      <span data-testid="status">{status}</span>
      <span data-testid="address">{address}</span>
      <span data-testid="balance">{balance}</span>
      <button type="button" onClick={disconnect}>
        Disconnect
      </button>
    </div>
  );
}

describe('wallet account change propagation (#1380)', () => {
  let accountChange: ((address: string) => void) | undefined;
  let stopWatching: jest.Mock;

  beforeEach(() => {
    window.localStorage.clear();
    jest.clearAllMocks();
    accountChange = undefined;
    stopWatching = jest.fn();
    (watchFreighterAccount as jest.Mock).mockImplementation((onChange) => {
      accountChange = onChange;
      return stopWatching;
    });
    kit.setWallet.mockResolvedValue(undefined);
    kit.fetchAddress.mockResolvedValue(ADDRESS);
    global.fetch = jest.fn().mockImplementation(async (url: string) => ({
      ok: true,
      json: async () => ({
        balances: [
          {
            asset_type: 'credit_alphanum4',
            asset_code: 'USDC',
            balance: String(url).includes(OTHER_ADDRESS) ? '99.50000' : '12.34000',
          },
        ],
      }),
    })) as unknown as typeof fetch;
  });

  it('updates the address, hint and balance after a Freighter account switch', async () => {
    persistWalletHint(FREIGHTER_ID, ADDRESS);

    render(
      <WalletProvider>
        <Probe />
      </WalletProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent(ADDRESS));
    await waitFor(() => expect(screen.getByTestId('balance')).toHaveTextContent('12.3400'));

    expect(watchFreighterAccount).toHaveBeenCalledTimes(1);
    expect(accountChange).toBeDefined();

    act(() => {
      accountChange?.(OTHER_ADDRESS);
    });

    expect(screen.getByTestId('address')).toHaveTextContent(OTHER_ADDRESS);
    expect(getWalletHint()).toMatchObject({
      walletId: FREIGHTER_ID,
      address: OTHER_ADDRESS,
    });
    await waitFor(() => expect(screen.getByTestId('balance')).toHaveTextContent('99.5000'));
  });

  it('ignores repeated reports of the same address', async () => {
    persistWalletHint(FREIGHTER_ID, ADDRESS);

    render(
      <WalletProvider>
        <Probe />
      </WalletProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent(ADDRESS));
    const callsBefore = (global.fetch as jest.Mock).mock.calls.length;

    act(() => {
      accountChange?.(ADDRESS);
    });

    expect((global.fetch as jest.Mock).mock.calls.length).toBe(callsBefore);
  });

  it('stops watching on disconnect and unmount', async () => {
    persistWalletHint(FREIGHTER_ID, ADDRESS);

    const { unmount } = render(
      <WalletProvider>
        <Probe />
      </WalletProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent(ADDRESS));
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(stopWatching).toHaveBeenCalledTimes(1);

    unmount();
    expect(stopWatching).toHaveBeenCalledTimes(1);
  });
});
