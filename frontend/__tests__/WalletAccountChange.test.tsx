import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WalletProvider, useWallet } from '@/components/WalletContext';
import AgentProfilePage from '../app/agents/[address]/page';
import { connectWithWallet, getBalance } from '@/lib/wallet';

jest.mock('next/navigation', () => ({ useParams: () => ({ address: 'AGENT' }) }));
jest.mock('@/lib/contract', () => ({ fetchAgentEligibility: jest.fn() }));
jest.mock('@/lib/wallet', () => ({
  initKit: jest.fn(), getWalletHint: jest.fn(), persistWalletHint: jest.fn(),
  connectWithWallet: jest.fn(), getBalance: jest.fn(), kitSignTransaction: jest.fn(),
}));

function Switcher() {
  const { address, balance, connect } = useWallet();
  return <>
    <button onClick={() => void connect('freighter')}>Select Freighter</button>
    <span>{address}:{balance}</span>
    {address && <AgentProfilePage />}
  </>;
}

function profile(limit: string) {
  return { ok: true, json: async () => ({
    agent: {
      address: 'AGENT', owner: 'OWNER', name: 'Weather agent', active: true, score: 400,
      total_payments: '0', successful_payments: '0', failed_payments: '0',
      total_volume_stroops: '0', registered_at: '1', last_active: '1',
    },
    policy: {
      max_per_tx_stroops: limit, max_per_day_stroops: '10000000',
      daily_spent_stroops: '0', allowed_categories: [], min_score_to_earn: 0,
    },
  }) };
}

it('keeps the selected Freighter account when previous balance and detail reads finish late', async () => {
  const original = global.fetch;
  let finishBalance!: (value: string) => void;
  let finishProfile!: (value: ReturnType<typeof profile>) => void;
  jest.mocked(connectWithWallet).mockResolvedValueOnce('OWNER').mockResolvedValueOnce('OTHER');
  jest.mocked(getBalance)
    .mockImplementationOnce(() => new Promise<string>(resolve => { finishBalance = resolve; }))
    .mockResolvedValueOnce('42');
  const read = jest.fn()
    .mockImplementationOnce(() => new Promise(resolve => { finishProfile = resolve; }))
    .mockResolvedValueOnce(profile('1000000'));
  global.fetch = read;
  try {
    render(<WalletProvider><Switcher /></WalletProvider>);
    const select = screen.getByText('Select Freighter');
    fireEvent.click(select);
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    expect(screen.getByText('OWNER:')).toBeVisible();
    fireEvent.click(select);
    expect(await screen.findByText('OTHER:42')).toBeVisible();
    expect(await screen.findByText('$0.1 USDC')).toBeVisible();
    expect(read.mock.calls[0][1].signal.aborted).toBe(true);
    await act(async () => {
      finishBalance('99');
      finishProfile(profile('9000000'));
    });
    expect(screen.getByText('OTHER:42')).toBeVisible();
    expect(screen.getByText('$0.1 USDC')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(connectWithWallet).toHaveBeenCalledTimes(2);
    expect(getBalance).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenCalledTimes(2);
    expect(read.mock.calls.every(([, options]) => !options.method || options.method === 'GET')).toBe(true);
  } finally {
    global.fetch = original;
  }
});
