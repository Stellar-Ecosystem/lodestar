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

  it('updates last confirmed score and timestamp when a payment completes while mounted', () => {
    const initialAgent = makeAgent({
      score: 820,
      total_payments: '10',
      successful_payments: '9',
      last_active: '12350',
    });

    const { rerender } = render(
      <AgentCard agent={initialAgent} scoreUpdatedAt="2026-12-22T10:00:00.000Z" />
    );

    const freshness = screen.getByTestId('score-freshness');
    expect(freshness).toHaveTextContent('Last confirmed score: 820');
    expect(freshness.querySelector('time')).toHaveAttribute('dateTime', '2026-12-22T10:00:00.000Z');
    expect(freshness).toHaveTextContent('10:00:00 UTC');

    const updatedAgent = makeAgent({
      score: 830,
      total_payments: '11',
      successful_payments: '10',
      last_active: '12355',
    });

    rerender(
      <AgentCard agent={updatedAgent} scoreUpdatedAt="2026-12-22T10:00:15.000Z" />
    );

    expect(freshness).toHaveTextContent('Last confirmed score: 830');
    expect(freshness.querySelector('time')).toHaveAttribute('dateTime', '2026-12-22T10:00:15.000Z');
    expect(freshness).toHaveTextContent('10:00:15 UTC');
    expect(screen.getByText('11')).toBeInTheDocument();
  });

  it('keeps the refresh control operable and preserves last confirmed score if refresh fails', async () => {
    const user = userEvent.setup();
    const onRefresh = jest.fn().mockRejectedValueOnce(new Error('Network timeout'));

    render(
      <AgentCard
        agent={makeAgent({ score: 860 })}
        scoreUpdatedAt="2026-12-22T10:05:00.000Z"
        onRefresh={onRefresh}
      />
    );

    const refreshButton = screen.getByRole('button', { name: 'Refresh score' });
    await user.click(refreshButton);

    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert')).toHaveTextContent('Network timeout');
    expect(screen.getByTestId('score-freshness')).toHaveTextContent('Last confirmed score: 860');
    expect(screen.getByTestId('score-freshness')).toHaveTextContent('10:05:00 UTC');
    expect(refreshButton).toBeEnabled();
  });

  it('keeps freshness metadata and refresh control wrappable and operable at 320px and 200% text zoom', () => {
    render(
      <div style={{ width: '320px', fontSize: '200%' }}>
        <AgentCard
          agent={makeAgent({ score: 910 })}
          scoreUpdatedAt="2026-12-22T12:34:56.000Z"
        />
      </div>
    );

    const freshness = screen.getByTestId('score-freshness');
    expect(freshness).toHaveClass('flex-wrap', 'min-w-0');
    expect(freshness).toHaveTextContent('Last confirmed score: 910');
    expect(freshness).toHaveTextContent('12:34:56 UTC');

    const refreshButton = screen.getByRole('button', { name: 'Refresh score' });
    expect(refreshButton).toHaveClass('min-h-[44px]', 'max-w-full', 'whitespace-normal');
  });
});
