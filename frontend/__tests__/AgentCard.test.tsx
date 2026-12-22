import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

  it('keeps the last confirmed score when a payment completes and the score request returns stale data, then recovers', async () => {
    const confirmedAt = '2026-12-22T10:00:00Z';
    const onRetryScore = jest.fn();
    const initial = makeAgent({ score: 820, total_payments: '100', last_active: '12350' });

    const { rerender } = render(
      <AgentCard
        agent={initial}
        rank={1}
        scoreRecovery={{ confirmedAt, paymentCompletedAt: 'payment-1', onRetryScore }}
      />
    );

    expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('820');
    expect(screen.getByTestId('score-timestamp')).toHaveTextContent('2026-12-22 10:00:00 UTC');

    // A payment settles while the card stays mounted. The score request still
    // returns the old score and the old ledger, so the card must keep 820.
    rerender(
      <AgentCard
        agent={makeAgent({ score: 820, total_payments: '101', last_active: '12350' })}
        rank={1}
        scoreRecovery={{ confirmedAt, paymentCompletedAt: 'payment-2', onRetryScore }}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('score-stale-indicator')).toBeInTheDocument();
    });
    expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('820');
    expect(screen.getByTestId('score-recovery-notice')).toHaveTextContent(
      'Showing last confirmed score 820'
    );
    expect(screen.getByTestId('score-freshness-announcement')).toHaveTextContent(
      'Payment settled for Agent Alpha, but the score request returned a stale value'
    );
    // Context is preserved while stale.
    expect(screen.getByText('Rank #1')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Agent Alpha' })).toHaveAttribute(
      'href',
      `/agents/${initial.address}`
    );

    // A fresh score with an advanced ledger clears the stale state.
    rerender(
      <AgentCard
        agent={makeAgent({ score: 830, total_payments: '101', last_active: '12360' })}
        rank={1}
        scoreRecovery={{
          confirmedAt: '2026-12-22T10:01:00Z',
          paymentCompletedAt: 'payment-2',
          onRetryScore,
        }}
      />
    );

    await waitFor(() => {
      expect(screen.queryByTestId('score-stale-indicator')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('830');
    expect(screen.queryByTestId('score-recovery-notice')).not.toBeInTheDocument();
    expect(screen.getByTestId('score-freshness-announcement')).toHaveTextContent(
      'Score confirmed for Agent Alpha. Last confirmed score: 830'
    );
    expect(onRetryScore).not.toHaveBeenCalled();
  });

  it('shows a visible correction when an out-of-order response returns a stale score', async () => {
    const confirmedAt = '2026-12-22T10:00:00Z';
    const { rerender } = render(
      <AgentCard
        agent={makeAgent({ score: 900, last_active: '200' })}
        scoreRecovery={{ confirmedAt }}
      />
    );

    rerender(
      <AgentCard
        agent={makeAgent({ score: 820, last_active: '150' })}
        scoreRecovery={{ confirmedAt }}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('score-stale-indicator')).toBeInTheDocument();
    });
    expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('900');
    expect(screen.getByTestId('score-recovery-notice')).toHaveTextContent(
      'Received stale score 820'
    );
    expect(screen.getByTestId('score-recovery-notice')).toHaveTextContent(
      'Showing last confirmed score 900 from 2026-12-22 10:00:00 UTC'
    );

    rerender(
      <AgentCard
        agent={makeAgent({ score: 910, last_active: '210' })}
        scoreRecovery={{ confirmedAt: '2026-12-22T10:02:00Z' }}
      />
    );

    await waitFor(() => {
      expect(screen.queryByTestId('score-stale-indicator')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('910');
  });

  it('offers one safe score retry after a failure without triggering a payment', async () => {
    const user = userEvent.setup();
    const paymentSpy = jest.fn();
    let resolveRetry!: () => void;
    const retryPromise = new Promise<void>((resolve) => {
      resolveRetry = resolve;
    });
    const onRetryScore = jest.fn(() => retryPromise);
    const agent = makeAgent({ score: 820, total_payments: '100', last_active: '12350' });

    const { rerender } = render(
      <AgentCard
        agent={agent}
        rank={2}
        scoreRecovery={{ error: 'Network timeout', onRetryScore }}
      />
    );

    expect(screen.getByTestId('score-recovery-notice')).toHaveTextContent(
      'Score refresh failed: Network timeout'
    );
    expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('820');

    const retryButton = screen.getByRole('button', { name: 'Retry score for Agent Alpha' });
    fireEvent.click(retryButton);
    fireEvent.click(retryButton);

    expect(onRetryScore).toHaveBeenCalledTimes(1);
    expect(paymentSpy).not.toHaveBeenCalled();
    expect(retryButton).toBeDisabled();
    expect(retryButton).toHaveTextContent('Retrying…');

    // Card context is still present while the score read is in flight.
    expect(screen.getByText('Rank #2')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View profile →' })).toHaveAttribute(
      'href',
      `/agents/${agent.address}`
    );
    expect(screen.getByText('100')).toBeInTheDocument();

    await act(async () => {
      resolveRetry();
    });

    await waitFor(() => {
      expect(retryButton).not.toBeDisabled();
    });

    // The retry succeeds with a fresh score and clears the stale notice.
    rerender(
      <AgentCard
        agent={makeAgent({ score: 830, total_payments: '101', last_active: '12360' })}
        rank={2}
        scoreRecovery={{
          confirmedAt: '2026-12-22T10:05:00Z',
          onRetryScore,
        }}
      />
    );

    await waitFor(() => {
      expect(screen.queryByTestId('score-recovery-notice')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('830');
    expect(screen.getByRole('link', { name: 'Agent Alpha' })).toBeInTheDocument();
    expect(screen.getByText('Rank #2')).toBeInTheDocument();
    expect(paymentSpy).not.toHaveBeenCalled();
  });

  it('treats a rejected retry as a failure and keeps the last confirmed score', async () => {
    const user = userEvent.setup();
    const onRetryScore = jest.fn().mockRejectedValueOnce(new Error('Still offline'));

    render(
      <AgentCard
        agent={makeAgent({ score: 820, last_active: '12350' })}
        scoreRecovery={{ error: 'Network timeout', onRetryScore }}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Retry score for Agent Alpha' }));

    await waitFor(() => {
      expect(screen.getByTestId('score-recovery-notice')).toHaveTextContent(
        'Score refresh failed: Still offline'
      );
    });
    expect(onRetryScore).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('820');
    expect(screen.getByTestId('score-stale-indicator')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Retry score for Agent Alpha' })).not.toBeDisabled();
    });
  });

  it('resets stale recovery state when the card switches to another agent', async () => {
    const { rerender } = render(
      <AgentCard
        agent={makeAgent({ score: 820, last_active: '12350' })}
        scoreRecovery={{ error: 'Network timeout' }}
      />
    );
    expect(screen.getByTestId('score-stale-indicator')).toBeInTheDocument();

    rerender(
      <AgentCard
        agent={makeAgent({
          address: 'GOTHER1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890',
          name: 'Agent Beta',
          score: 640,
          last_active: '12300',
        })}
      />
    );

    await waitFor(() => {
      expect(screen.queryByTestId('score-stale-indicator')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('640');
    expect(screen.queryByTestId('score-recovery-notice')).not.toBeInTheDocument();
  });
});
