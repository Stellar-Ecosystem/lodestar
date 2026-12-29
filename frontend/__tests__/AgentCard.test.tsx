import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AgentCard from '../components/AgentCard';
import type { AgentEntry } from '@/lib/types';

jest.mock('next/link', () => {
  const MockLink = ({ children, href, ...props }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...props}>{children}</a>
  );
  MockLink.displayName = 'Link';
  return MockLink;
});

function makeAgent(overrides: Partial<AgentEntry> = {}): AgentEntry {
  return {
    address: 'GABC1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890',
    name: 'Agent Alpha',
    description: 'Handles demo requests',
    owner: 'GOWNER',
    score: 820,
    total_payments: '1234',
    successful_payments: '1111',
    failed_payments: '123',
    total_volume_stroops: '10000000',
    registered_at: '12345',
    last_active: '12350',
    active: true,
    flagged: false,
    flag_reason: '',
    ...overrides,
  };
}

describe('AgentCard', () => {
  it('renders the default active agent state and supports user interaction with profile links', async () => {
    const user = userEvent.setup();
    const agent = makeAgent({
      total_payments: '100',
      successful_payments: '90',
      score: 900,
    });

    render(<AgentCard agent={agent} />);

    expect(screen.getByRole('link', { name: 'Agent Alpha' })).toHaveAttribute(
      'href',
      `/agents/${agent.address}`
    );
    expect(screen.getByRole('link', { name: /GABC12\.\.\.7890/ })).toHaveAttribute(
      'href',
      `https://stellar.expert/explorer/testnet/account/${agent.address}`
    );
    expect(screen.getByText('Handles demo requests')).toBeInTheDocument();
    expect(screen.getByText('100')).toBeInTheDocument();
    expect(screen.getByText('90%')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Ledger #12,345')).toBeInTheDocument();

    const viewProfileLink = screen.getByRole('link', { name: 'View profile →' });
    await user.click(viewProfileLink);
    expect(viewProfileLink).toHaveAttribute('href', `/agents/${agent.address}`);
  });

  it('applies the flagged styling and status branch when an agent is flagged', () => {
    const { container } = render(<AgentCard agent={makeAgent({ flagged: true, active: true })} />);

    expect(container.firstChild).toHaveClass('border-error/40');
    expect(screen.getByText('Flagged')).toBeInTheDocument();
    expect(screen.getByText('Flagged')).toHaveClass('text-error');
  });

  it('shows the inactive status branch when an agent is not active', () => {
    render(<AgentCard agent={makeAgent({ active: false, flagged: false, total_payments: '0' })} />);

    expect(screen.getByText('Inactive')).toBeInTheDocument();
    expect(screen.getByText('Inactive')).toHaveClass('text-error');
  });

  it('renders a dash for the success rate when there are no payments', () => {
    render(<AgentCard agent={makeAgent({ total_payments: '0', successful_payments: '0' })} />);

    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.getByText('—')).toHaveClass('text-primary');
  });

  it('renders the neutral success-state styling when the success rate is below 90%', () => {
    render(<AgentCard agent={makeAgent({ total_payments: '100', successful_payments: '89' })} />);

    expect(screen.getByText('89%')).toHaveClass('text-primary');
  });

  it('renders the success-state styling when the success rate is 90% or higher', () => {
    render(<AgentCard agent={makeAgent({ total_payments: '100', successful_payments: '90' })} />);

    expect(screen.getByText('90%')).toHaveClass('text-success');
  });

  it('allows the explorer link to be used with a user click and keeps the expected external attributes', async () => {
    const user = userEvent.setup();
    const agent = makeAgent();

    render(<AgentCard agent={agent} />);

    const explorerLink = screen.getByRole('link', { name: /GABC12\.\.\.7890/ });
    expect(explorerLink).toHaveAttribute('target', '_blank');
    expect(explorerLink).toHaveAttribute('rel', 'noopener noreferrer');

    await user.click(explorerLink);
    expect(explorerLink).toHaveAttribute('href', `https://stellar.expert/explorer/testnet/account/${agent.address}`);
  });
});

describe('mounted score freshness', () => {
  it('keeps the confirmed payment and timestamp when an earlier read finishes late', async () => {
    const before = makeAgent({ score: 810, total_payments: '9', successful_payments: '9' });
    const paid = { ...before, score: 820, total_payments: '10', successful_payments: '10' };
    const { rerender } = render(<AgentCard agent={before} scoreTimestamp={1700000000} />);
    const status = screen.getByRole('status');
    let resolveRead!: (agent: AgentEntry) => void;
    const pending = new Promise<AgentEntry>(resolve => { resolveRead = resolve; });
    rerender(<AgentCard agent={paid} scoreTimestamp={1700000060} />);
    expect(status).toHaveTextContent('Score increased to 820');
    expect(screen.getByText('10')).toBeVisible();
    const changes = jest.fn();
    const observer = new MutationObserver(changes);
    observer.observe(status, { childList: true, subtree: true, characterData: true });
    try {
      resolveRead(before);
      const stale = await pending;
      rerender(<AgentCard agent={stale} scoreTimestamp={1700000000} />);
      rerender(<AgentCard agent={{ ...paid }} scoreTimestamp={1700000060} />);
      await Promise.resolve();
      expect(screen.getByRole('status')).toBe(status);
      expect(changes).not.toHaveBeenCalled();
      expect(screen.getByText('820')).toBeVisible();
      expect(screen.getByText('10')).toBeVisible();
      expect(screen.getByText(/Score as of/)).toHaveAttribute('datetime', '2023-11-14T22:14:20.000Z');
    } finally {
      observer.disconnect();
    }
  });

  it('uses ledger order without event time and resets freshness for a different agent', () => {
    const card = (address: string, score: number, last_active: string) =>
      <AgentCard agent={makeAgent({ address, score, last_active })} />;
    const { rerender } = render(card('FIRST', 800, '99'));
    rerender(card('FIRST', 775, '100'));
    rerender(card('FIRST', 800, '99'));
    expect(screen.getByText('775')).toBeVisible();
    expect(screen.queryByText(/Score as of/)).toBeNull();
    rerender(card('SECOND', 400, '1'));
    expect(screen.getByText('400')).toBeVisible();
  });
});
