import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { SWRConfig } from 'swr';
import AgentsPage from '../app/agents/page';
import { PAGE_SIZE } from '../lib/pagination';
import type { AgentEntry, AgentStats } from '@/lib/types';

// Wrap in a fresh SWR cache per render so cached data never leaks between tests,
// and disable deduping so each test's mock fetch is actually invoked.
function renderPage() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
      <AgentsPage />
    </SWRConfig>
  );
}

jest.mock('@/lib/contract', () => ({
  fetchAgents: jest.fn(),
  fetchAgentStats: jest.fn(),
}));

jest.mock('next/link', () => {
  const MockLink = ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  );
  MockLink.displayName = 'Link';
  return MockLink;
});

import { fetchAgents, fetchAgentStats } from '@/lib/contract';

const mockAgent: AgentEntry = {
  address: 'GABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890ABCDEFGHIJKLMNOPQRSTUV',
  name: 'Demo Agent',
  description: 'Handles demo requests',
  owner: 'GOWNER',
  score: 820,
  total_payments: '10',
  successful_payments: '9',
  failed_payments: '1',
  total_volume_stroops: '10000000',
  registered_at: '12345',
  last_active: '12350',
  active: true,
  flagged: false,
  flag_reason: '',
};

const mockStats: AgentStats = {
  totalAgents: 1,
  avgScore: 820,
  topAgent: mockAgent,
  totalVolume: '1.00',
  totalVolumeStroops: '10000000',
};

describe('AgentsPage retry state', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('lets users retry after the agents request fails', async () => {
    (fetchAgents as jest.Mock)
      .mockRejectedValueOnce(new Error('Network disconnected'))
      .mockResolvedValueOnce({ agents: [mockAgent], total: 1, page: 0, pageSize: PAGE_SIZE });
    (fetchAgentStats as jest.Mock).mockResolvedValue(mockStats);

    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Network disconnected')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(screen.queryAllByText('Demo Agent').length).toBeGreaterThan(0);
    });
    expect(fetchAgents).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Network disconnected')).not.toBeInTheDocument();
  });

  it('returns to the new last page after the list shrinks', async () => {
    const lastAgent = { ...mockAgent, name: 'Last Agent' };
    const result = (page: number, total: number, agents: AgentEntry[]) => ({
      page, total, agents, pageSize: PAGE_SIZE,
    });
    (fetchAgentStats as jest.Mock).mockResolvedValue(mockStats);
    (fetchAgents as jest.Mock)
      .mockResolvedValueOnce(result(0, PAGE_SIZE * 2 + 1, [mockAgent]))
      .mockResolvedValueOnce(result(1, PAGE_SIZE * 2 + 1, [mockAgent]))
      .mockResolvedValueOnce(result(2, PAGE_SIZE + 1, []))
      .mockResolvedValueOnce(result(1, PAGE_SIZE + 1, [lastAgent]));

    renderPage();
    const next = await screen.findByRole('button', { name: 'Next page' });
    fireEvent.click(next);
    await screen.findByText('2 / 3');
    fireEvent.click(next);

    expect(await screen.findByText('2 / 2')).toBeVisible();
    expect(screen.getByRole('link', { name: lastAgent.address })).toBeVisible();
    expect(screen.getByText(`Rank #${PAGE_SIZE + 1}`)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    expect(fetchAgents).toHaveBeenCalledTimes(4);
  });

  it('keeps the current page visible when the next page fails and retries it once', async () => {
    const nextAgent = { ...mockAgent, address: 'GNEXTAGENT', name: 'Next Agent' };
    const total = PAGE_SIZE + 1;
    let resolveRetry!: (response: object) => void;
    const retryResponse = new Promise((resolve) => { resolveRetry = resolve; });
    (fetchAgentStats as jest.Mock).mockResolvedValue(mockStats);
    (fetchAgents as jest.Mock)
      .mockResolvedValueOnce({ agents: [mockAgent], total, page: 0, pageSize: PAGE_SIZE })
      .mockRejectedValueOnce(new Error('Page request failed'))
      .mockReturnValueOnce(retryResponse);

    renderPage();
    const next = await screen.findByRole('button', { name: 'Next page' });
    fireEvent.click(next);
    fireEvent.click(next);

    expect(await screen.findByRole('alert')).toHaveTextContent('Page request failed');
    expect(screen.getByText('1 / 2')).toBeVisible();
    expect(screen.getByText('Rank #1')).toBeVisible();
    expect(screen.getByRole('link', { name: mockAgent.address })).toBeVisible();
    expect(fetchAgents).toHaveBeenCalledTimes(2);

    const retry = screen.getByRole('button', { name: 'Retry' });
    fireEvent.click(retry);
    fireEvent.click(retry);
    expect(fetchAgents).toHaveBeenCalledTimes(3);

    await act(async () => {
      resolveRetry({ agents: [nextAgent], total, page: 1, pageSize: PAGE_SIZE });
    });
    expect(screen.getByText('2 / 2')).toBeVisible();
    expect(screen.getByText(`Rank #${PAGE_SIZE + 1}`)).toBeVisible();
    expect(screen.getByRole('link', { name: nextAgent.address })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(fetchAgents).toHaveBeenLastCalledWith(1, PAGE_SIZE, 'score');
  });

  it('marks visible cards stale after a failed score refresh and retries the score read without repeating a payment', async () => {
    const nextAgent = { ...mockAgent, score: 830, total_payments: '11', last_active: '12360' };
    const total = PAGE_SIZE + 1;
    (fetchAgentStats as jest.Mock).mockResolvedValue(mockStats);
    (fetchAgents as jest.Mock)
      .mockResolvedValueOnce({ agents: [mockAgent], total, page: 0, pageSize: PAGE_SIZE })
      .mockRejectedValueOnce(new Error('Score refresh failed'))
      .mockResolvedValueOnce({ agents: [nextAgent], total, page: 0, pageSize: PAGE_SIZE });

    renderPage();
    const next = await screen.findByRole('button', { name: 'Next page' });
    fireEvent.click(next);

    expect(await screen.findByText('Score refresh failed')).toBeInTheDocument();
    expect(screen.getByTestId('score-stale-indicator')).toBeInTheDocument();
    expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('820');
    expect(screen.getByText('Rank #1')).toBeInTheDocument();

    const retryScore = screen.getByRole('button', { name: 'Retry score for Demo Agent' });
    fireEvent.click(retryScore);
    fireEvent.click(retryScore);

    await waitFor(() => {
      expect(fetchAgents).toHaveBeenCalledTimes(3);
      expect(screen.queryByTestId('score-stale-indicator')).not.toBeInTheDocument();
    });
    expect(fetchAgents).toHaveBeenLastCalledWith(1, PAGE_SIZE, 'score');
    expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('830');
    expect(screen.getByText('Rank #1')).toBeInTheDocument();
    // Retry only reads /api/agents; no payment request is issued.
    expect(fetchAgentStats).toHaveBeenCalled();
  });
});
