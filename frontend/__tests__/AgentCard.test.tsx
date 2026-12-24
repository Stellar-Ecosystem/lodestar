import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe, toHaveNoViolations } from 'jest-axe';
import AgentCard from '../components/AgentCard';
import type { AgentEntry } from '@/lib/types';

expect.extend(toHaveNoViolations);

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

  describe('score card freshness accessibility', () => {
    it('exposes last confirmed score and semantic score timestamp to keyboard focus and screen readers', async () => {
      const user = userEvent.setup();
      const agent = makeAgent({ score: 820, last_active: '12350' });
      const { container } = render(
        <AgentCard
          agent={agent}
          freshness={{ scoreTimestamp: '2026-12-22T12:00:00.000Z' }}
        />
      );

      // Tab 1: agent profile link, Tab 2: explorer link, Tab 3: score freshness summary
      await user.tab();
      expect(screen.getByRole('link', { name: 'Agent Alpha' })).toHaveFocus();
      await user.tab();
      expect(screen.getByRole('link', { name: /GABC12\.\.\.7890/ })).toHaveFocus();
      await user.tab();

      const freshnessGroup = screen.getByRole('group', {
        name: /Score freshness for Agent Alpha: last confirmed score 820, score timestamp 2026-12-22 12:00:00 UTC\./i,
      });
      expect(freshnessGroup).toHaveFocus();
      expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('820');

      const timeEl = screen.getByTestId('score-timestamp');
      expect(timeEl.tagName).toBe('TIME');
      expect(timeEl).toHaveAttribute('datetime', '2026-12-22T12:00:00.000Z');
      expect(timeEl).toHaveTextContent('2026-12-22 12:00:00 UTC');

      const liveRegion = screen.getByRole('status', {
        name: 'Score freshness status for Agent Alpha',
      });
      expect(liveRegion).toBeEmptyDOMElement();

      expect(await axe(container)).toHaveNoViolations();
    });

    it('falls back to the on-chain confirmation ledger timestamp when no wall-clock timestamp is supplied', () => {
      const agent = makeAgent({ score: 640, last_active: '12350' });
      render(<AgentCard agent={agent} />);

      expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('640');
      expect(screen.getByTestId('score-timestamp')).toHaveTextContent('ledger #12,350');
      expect(
        screen.getByRole('group', {
          name: /last confirmed score 640, score timestamp ledger #12,350/i,
        })
      ).toBeInTheDocument();
    });

    it('announces stale score response without stealing keyboard focus when a payment completes while mounted, then announces fresh recovery', async () => {
      const user = userEvent.setup();
      const initialAgent = makeAgent({
        score: 820,
        total_payments: '10',
        successful_payments: '9',
        last_active: '12350',
      });

      const { rerender, container } = render(
        <AgentCard
          agent={initialAgent}
          freshness={{ scoreTimestamp: '2026-12-22T12:00:00.000Z' }}
        />
      );

      // Move keyboard focus onto the score freshness group before the background payment completes
      await user.tab();
      await user.tab();
      await user.tab();
      const freshnessGroup = screen.getByTestId('agent-score-freshness');
      expect(freshnessGroup).toHaveFocus();

      // Payment completes while mounted (total_payments 10 -> 11), but backend score cache returns stale score 820
      rerender(
        <AgentCard
          agent={{
            ...initialAgent,
            total_payments: '11',
            successful_payments: '10',
            score: 820,
            last_active: '12350',
          }}
          freshness={{
            scoreTimestamp: '2026-12-22T12:00:00.000Z',
            paymentCompletedAt: '2026-12-22T12:00:05.000Z',
          }}
        />
      );

      // Keyboard focus stays intact on the mounted card element
      expect(freshnessGroup).toHaveFocus();
      expect(screen.getByTestId('score-stale-indicator')).toHaveTextContent('Stale');
      expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('820');
      expect(screen.getByTestId('score-timestamp')).toHaveTextContent('2026-12-22 12:00:00 UTC');

      const liveRegion = screen.getByRole('status', {
        name: 'Score freshness status for Agent Alpha',
      });
      expect(liveRegion).toHaveTextContent(
        'Payment completed for Agent Alpha; score request returned a stale value. Last confirmed score: 820. Score timestamp: 2026-12-22 12:00:00 UTC.'
      );
      expect(await axe(container)).toHaveNoViolations();

      // Next poll delivers the fresh confirmed on-chain score (830) and updated timestamp
      rerender(
        <AgentCard
          agent={{
            ...initialAgent,
            total_payments: '11',
            successful_payments: '10',
            score: 830,
            last_active: '12355',
          }}
          freshness={{
            scoreTimestamp: '2026-12-22T12:00:30.000Z',
            paymentCompletedAt: '2026-12-22T12:00:05.000Z',
          }}
        />
      );

      expect(freshnessGroup).toHaveFocus();
      expect(screen.queryByTestId('score-stale-indicator')).not.toBeInTheDocument();
      expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('830');
      expect(screen.getByTestId('score-timestamp')).toHaveAttribute(
        'datetime',
        '2026-12-22T12:00:30.000Z'
      );
      expect(liveRegion).toHaveTextContent(
        'Score confirmed for Agent Alpha. Last confirmed score: 830. Score timestamp: 2026-12-22 12:00:30 UTC.'
      );
    });

    it('holds last confirmed score and timestamp when an out-of-order stale response returns an older ledger and supports keyboard refresh', async () => {
      const user = userEvent.setup();
      const onRefreshScore = jest.fn();
      const confirmedAgent = makeAgent({
        score: 830,
        total_payments: '11',
        successful_payments: '10',
        last_active: '12355',
      });

      const { rerender } = render(
        <AgentCard
          agent={confirmedAgent}
          freshness={{
            scoreTimestamp: '2026-12-22T12:01:00.000Z',
            onRefreshScore,
          }}
        />
      );

      // Out-of-order stale poll arrives with older ledger (12350 < 12355) and older score (820)
      rerender(
        <AgentCard
          agent={{
            ...confirmedAgent,
            score: 820,
            last_active: '12350',
          }}
          freshness={{
            scoreTimestamp: '2026-12-22T12:00:00.000Z',
            onRefreshScore,
          }}
        />
      );

      expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('830');
      expect(screen.getByTestId('score-timestamp')).toHaveTextContent('2026-12-22 12:01:00 UTC');
      expect(screen.getByTestId('score-stale-indicator')).toBeInTheDocument();
      expect(
        screen.getByRole('status', { name: 'Score freshness status for Agent Alpha' })
      ).toHaveTextContent(
        'Score request returned a stale value for Agent Alpha. Last confirmed score: 830. Score timestamp: 2026-12-22 12:01:00 UTC.'
      );

      const refreshBtn = screen.getByRole('button', { name: 'Refresh score for Agent Alpha' });
      refreshBtn.focus();
      expect(refreshBtn).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(onRefreshScore).toHaveBeenCalledTimes(1);
    });

    it('rejects a regressed on-chain ledger on the default leaderboard path without freshness props', () => {
      const confirmedAgent = makeAgent({
        score: 830,
        total_payments: '11',
        successful_payments: '10',
        last_active: '12355',
      });

      const { rerender } = render(<AgentCard agent={confirmedAgent} />);
      expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('830');
      expect(screen.getByTestId('score-timestamp')).toHaveTextContent('ledger #12,355');

      rerender(
        <AgentCard
          agent={{
            ...confirmedAgent,
            score: 820,
            last_active: '12350',
          }}
        />
      );

      expect(screen.getByTestId('last-confirmed-score')).toHaveTextContent('830');
      expect(screen.getByTestId('score-timestamp')).toHaveTextContent('ledger #12,355');
      expect(screen.getByTestId('score-stale-indicator')).toHaveTextContent('Stale');
    });

    it('produces distinct live-region announcements for consecutive stale post-payment completions and holds stale state until confirmation evidence arrives', () => {
      const baseAgent = makeAgent({
        score: 500,
        total_payments: '10',
        successful_payments: '10',
        last_active: '12350',
      });

      const { rerender } = render(
        <AgentCard
          agent={baseAgent}
          freshness={{ scoreTimestamp: '2026-12-22T12:00:00.000Z' }}
        />
      );

      const liveRegion = screen.getByRole('status', {
        name: 'Score freshness status for Agent Alpha',
      });

      // 1st payment completion (marker-only, total_payments unchanged) with stale response
      rerender(
        <AgentCard
          agent={baseAgent}
          freshness={{
            scoreTimestamp: '2026-12-22T12:00:00.000Z',
            paymentCompletedAt: '2026-12-22T12:00:05.000Z',
            isStale: true,
          }}
        />
      );
      const firstAnnouncement = liveRegion.textContent;
      expect(firstAnnouncement).toBe(
        'Payment completed for Agent Alpha; score request returned a stale value. Last confirmed score: 500. Score timestamp: 2026-12-22 12:00:00 UTC.'
      );

      // Caller clears isStale on an intermediate poll before on-chain confirmation arrives -> remains stale & silent
      rerender(
        <AgentCard
          agent={baseAgent}
          freshness={{
            scoreTimestamp: '2026-12-22T12:00:00.000Z',
            paymentCompletedAt: '2026-12-22T12:00:05.000Z',
            isStale: false,
          }}
        />
      );
      expect(screen.getByTestId('score-stale-indicator')).toHaveTextContent('Stale');
      expect(liveRegion.textContent).toBe(firstAnnouncement);

      // 2nd payment completion (marker-only again, unchanged score/timestamp) -> distinct announcement text!
      rerender(
        <AgentCard
          agent={baseAgent}
          freshness={{
            scoreTimestamp: '2026-12-22T12:00:00.000Z',
            paymentCompletedAt: '2026-12-22T12:00:12.000Z',
          }}
        />
      );
      expect(liveRegion.textContent).not.toBe(firstAnnouncement);
      expect(liveRegion).toHaveTextContent(
        'Payment completed for Agent Alpha (update #2); score request returned a stale value. Last confirmed score: 500. Score timestamp: 2026-12-22 12:00:00 UTC.'
      );

      // Fresh ledger confirmation arrives even with unchanged score (e.g. score below min_score_to_earn) -> clears stale!
      rerender(
        <AgentCard
          agent={{ ...baseAgent, total_payments: '12', last_active: '12358' }}
          freshness={{
            scoreTimestamp: '2026-12-22T12:00:20.000Z',
            paymentCompletedAt: '2026-12-22T12:00:12.000Z',
          }}
        />
      );
      expect(screen.queryByTestId('score-stale-indicator')).not.toBeInTheDocument();
      expect(liveRegion).toHaveTextContent(
        'Score confirmed for Agent Alpha. Last confirmed score: 500. Score timestamp: 2026-12-22 12:00:20 UTC.'
      );
    });
  });
});
