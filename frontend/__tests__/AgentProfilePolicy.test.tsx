import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import AgentProfilePage from '../app/agents/[address]/page';

let mockWallet = 'OWNER';
jest.mock('next/navigation', () => ({ useParams: () => ({ address: 'AGENT' }) }));
jest.mock('@/components/WalletContext', () => ({ useWallet: () => ({ address: mockWallet }) }));
jest.mock('@/lib/wallet', () => ({ kitSignTransaction: jest.fn() }));
jest.mock('@/lib/contract', () => ({ fetchAgentEligibility: jest.fn() }));

const response = (perTx: string) => ({
  ok: true,
  json: async () => ({
    agent: {
      address: 'AGENT', owner: 'OWNER', name: 'Weather agent', score: 400, active: true,
      total_payments: '0', successful_payments: '0', failed_payments: '0',
      total_volume_stroops: '0', registered_at: '1', last_active: '1',
    },
    policy: {
      max_per_tx_stroops: perTx, max_per_day_stroops: '10000000',
      daily_spent_stroops: '10000000', allowed_categories: [], min_score_to_earn: 0,
    },
  }),
});

it('ignores the old wallet load and retries a network failure with a read only', async () => {
  const originalFetch = global.fetch;
  let finishOldLoad!: (value: ReturnType<typeof response>) => void;
  const fetchMock = jest.fn()
    .mockImplementationOnce(() => new Promise((resolve) => { finishOldLoad = resolve; }))
    .mockRejectedValueOnce(new Error('Network unavailable'))
    .mockResolvedValueOnce(response('1000000'));
  global.fetch = fetchMock;
  try {
    mockWallet = 'OWNER';
    const { rerender } = render(<AgentProfilePage />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading agent and spending policy');
    mockWallet = 'OTHER';
    rerender(<AgentProfilePage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Network unavailable');
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Retry loading spending policy' }));
    expect(await screen.findByText('$0.1 USDC')).toBeVisible();
    expect(screen.getByText('$1 USDC')).toBeVisible();
    expect(screen.getByText('$0 USDC remaining today')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    await act(async () => { finishOldLoad(response('9000000')); });
    expect(screen.queryByText('$0.9 USDC')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls.every(([, options]) => options.method === undefined)).toBe(true);
  } finally {
    global.fetch = originalFetch;
  }
});

it('keeps the agent address readable and names the wallet while policy reloads', async () => {
  const originalFetch = global.fetch;
  let finishFirst!: (value: ReturnType<typeof response>) => void;
  const newWallet = 'GZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ';
  const fetchMock = jest.fn()
    .mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; }))
    .mockImplementationOnce(() => new Promise(() => {}));
  global.fetch = fetchMock;
  try {
    mockWallet = 'OWNER';
    const { rerender } = render(<AgentProfilePage />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading agent and spending policy');
    await act(async () => { finishFirst(response('1000000')); });

    const addressLink = screen.getByRole('link', { name: 'AGENT' });
    expect(addressLink).toHaveAttribute('title', 'AGENT');
    expect(addressLink).toHaveClass('min-w-0', 'max-w-full', 'truncate');

    mockWallet = newWallet;
    rerender(<AgentProfilePage />);

    const status = screen
      .getAllByRole('status')
      .find((element) => element.textContent?.includes('Loading spending policy'));
    expect(status).toBeDefined();
    expect(status).toHaveTextContent('Loading spending policy for the current wallet');
    expect(status).toHaveTextContent('GZZZZZ…ZZZZ');
  } finally {
    global.fetch = originalFetch;
  }
});
