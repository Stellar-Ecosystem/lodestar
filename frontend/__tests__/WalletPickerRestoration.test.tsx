/**
 * Wallet picker restoration transitions (#1386).
 *
 * Deterministic fixtures for the two reload paths:
 *  - a previously disconnected wallet stays available as a recoverable picker selection;
 *  - the provider rejects reconnect after a reload, the picker keeps the wallet
 *    recoverable, and retrying activates it without firing duplicate actions.
 */

import React, { useState } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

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

import { StellarWalletsKit } from '@creit-tech/stellar-wallets-kit/sdk';
import { persistWalletHint, getWalletHint, FREIGHTER_ID } from '@/lib/wallet';
import { WalletProvider, useWallet } from '@/components/WalletContext';
import WalletPickerModal from '@/components/WalletPickerModal';

const kit = StellarWalletsKit as unknown as {
  init: jest.Mock;
  setWallet: jest.Mock;
  fetchAddress: jest.Mock;
};

const ADDRESS = 'GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTU';

function RestorationHarness() {
  const { status, address, activeWalletId, lastWalletId, restoring, disconnect } = useWallet();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [closeCount, setCloseCount] = useState(0);

  return (
    <div>
      <span data-testid="status">{status}</span>
      <span data-testid="address">{address}</span>
      <span data-testid="active-wallet">{activeWalletId ?? ''}</span>
      <span data-testid="last-wallet">{lastWalletId ?? ''}</span>
      <span data-testid="restoring">{String(restoring)}</span>
      <span data-testid="close-count">{closeCount}</span>
      <button onClick={() => setPickerOpen(true)}>Open picker</button>
      <button onClick={disconnect}>Disconnect</button>
      {pickerOpen && (
        <WalletPickerModal
          onClose={() => {
            setCloseCount((count) => count + 1);
            setPickerOpen(false);
          }}
        />
      )}
    </div>
  );
}

describe('wallet picker restoration transitions (#1386)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    jest.clearAllMocks();
    kit.setWallet.mockResolvedValue(undefined);
    kit.fetchAddress.mockResolvedValue(ADDRESS);

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        balances: [{ asset_type: 'credit_alphanum4', asset_code: 'USDC', balance: '12.34000' }],
      }),
    }) as unknown as typeof fetch;
  });

  it('opens the picker with a previously disconnected wallet as the recoverable selection', async () => {
    persistWalletHint(FREIGHTER_ID, ADDRESS);

    render(
      <WalletProvider>
        <RestorationHarness />
      </WalletProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('active-wallet')).toHaveTextContent(FREIGHTER_ID));
    fireEvent.click(screen.getByText('Disconnect'));

    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('not-connected'));
    expect(screen.getByTestId('active-wallet')).toHaveTextContent('');
    expect(screen.getByTestId('last-wallet')).toHaveTextContent(FREIGHTER_ID);

    fireEvent.click(screen.getByText('Open picker'));

    const freighter = screen.getByRole('button', { name: /Freighter/ });
    expect(freighter).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Last used')).toBeInTheDocument();
    expect(screen.queryByText('Active')).not.toBeInTheDocument();
  });

  it('keeps the wallet recoverable when the provider rejects reconnect after reload', async () => {
    persistWalletHint(FREIGHTER_ID, ADDRESS);
    kit.fetchAddress.mockRejectedValueOnce(new Error('User rejected the request'));

    render(
      <WalletProvider>
        <RestorationHarness />
      </WalletProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('restoring')).toHaveTextContent('false'));
    expect(screen.getByTestId('status')).toHaveTextContent('not-connected');
    expect(screen.getByTestId('active-wallet')).toHaveTextContent('');
    expect(screen.getByTestId('last-wallet')).toHaveTextContent(FREIGHTER_ID);
    expect(getWalletHint()).toBeNull();

    fireEvent.click(screen.getByText('Open picker'));

    const freighter = screen.getByRole('button', { name: /Freighter/ });
    expect(freighter).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Last used')).toBeInTheDocument();

    kit.fetchAddress.mockResolvedValueOnce(ADDRESS);
    fireEvent.click(freighter);
    fireEvent.click(freighter);

    await waitFor(() => expect(screen.getByTestId('active-wallet')).toHaveTextContent(FREIGHTER_ID));
    expect(screen.getByTestId('status')).toHaveTextContent(/^connected$/);
    expect(screen.getByTestId('address')).toHaveTextContent(ADDRESS);
    expect(kit.setWallet).toHaveBeenCalledTimes(2);
    expect(kit.fetchAddress).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Last used')).not.toBeInTheDocument();
  });

  it('reuses the rejected selection for a safe retry without duplicating the close action', async () => {
    persistWalletHint(FREIGHTER_ID, ADDRESS);
    kit.fetchAddress.mockRejectedValueOnce(new Error('User rejected the request')).mockRejectedValueOnce(new Error('User rejected the request')).mockResolvedValueOnce(ADDRESS);

    render(
      <WalletProvider>
        <RestorationHarness />
      </WalletProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('restoring')).toHaveTextContent('false'));
    fireEvent.click(screen.getByText('Open picker'));
    fireEvent.click(screen.getByRole('button', { name: /Freighter/ }));

    await waitFor(() => expect(screen.getByText('Wallet connection was cancelled.')).toBeInTheDocument());

    const retry = screen.getByText('Retry Connection');
    fireEvent.click(retry);
    fireEvent.click(retry);

    await waitFor(() => expect(screen.getByTestId('active-wallet')).toHaveTextContent(FREIGHTER_ID));
    expect(screen.getByTestId('status')).toHaveTextContent(/^connected$/);
    expect(screen.getByTestId('close-count')).toHaveTextContent('1');
    expect(kit.setWallet).toHaveBeenCalledTimes(3);
    expect(kit.fetchAddress).toHaveBeenCalledTimes(3);
  });
});
