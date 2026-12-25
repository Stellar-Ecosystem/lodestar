import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import SpendingPolicyDisplay from '../components/SpendingPolicy';
import type { SpendingPolicy } from '../lib/types';

const mockPolicy: SpendingPolicy = {
  agent_address: 'GTESTADDRESS',
  max_per_tx_stroops: '1000000',
  max_per_day_stroops: '10000000',
  allowed_categories: ['search', 'weather'],
  min_score_to_earn: 100,
  daily_spent_stroops: '500000',
  last_reset_ledger: '500000',
};

describe('SpendingPolicyDisplay', () => {
  it('renders policy details in read mode', () => {
    render(<SpendingPolicyDisplay policy={mockPolicy} />);
    expect(screen.getByText('Spending Policy')).toBeInTheDocument();
    // 1000000 stroops = 0.1 USDC, 10000000 stroops = 1 USDC, 500000 stroops = 0.05 USDC
    expect(screen.getByText('$0.1 USDC')).toBeInTheDocument();
    expect(screen.getByText('$1 USDC')).toBeInTheDocument();
    expect(screen.getByText('$0.05 / $1 USDC')).toBeInTheDocument();
    expect(screen.getByText('100')).toBeInTheDocument();
    expect(screen.getByText('search, weather')).toBeInTheDocument();
  });

  it('explains an exhausted allowance beside the editable daily cap', () => {
    render(
      <SpendingPolicyDisplay
        policy={{ ...mockPolicy, daily_spent_stroops: '10000000000', max_per_day_stroops: '10000000000' }}
        walletAddress="GOWNER"
        agentOwner="GOWNER"
      />,
    );

    expect(screen.getByText(/0 USDC remaining today/)).toBeVisible();
    expect(screen.getByText('$1,000 USDC')).toBeVisible();
    expect(screen.getByText('Stellar Testnet')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('spinbutton', { name: 'Max per transaction (USDC)' })).toHaveValue(0.1);
    const dailyCap = screen.getByRole('spinbutton', { name: 'Max per day (USDC)' });
    expect(dailyCap).toHaveValue(1000);
    expect(screen.getByText(/0 USDC remaining today/)).toBeVisible();
    expect(dailyCap).toHaveAccessibleDescription(/0 USDC remaining today/);
    expect(dailyCap).toHaveAccessibleDescription(/payments are blocked until the daily allowance resets/i);
    expect(screen.getByText('Stellar Testnet')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });

  it('does not show Edit button when wallet is not the owner', () => {
    render(
      <SpendingPolicyDisplay
        policy={mockPolicy}
        walletAddress="GDIF"
        agentOwner="GOTHER"
      />,
    );
    expect(screen.queryByText('Edit')).not.toBeInTheDocument();
  });

  it('shows Edit button when wallet matches owner', () => {
    render(
      <SpendingPolicyDisplay
        policy={mockPolicy}
        walletAddress="GOWNER"
        agentOwner="GOWNER"
      />,
    );
    expect(screen.getByText('Edit')).toBeInTheDocument();
  });

  it('enters edit mode and shows form inputs', async () => {
    render(
      <SpendingPolicyDisplay
        policy={mockPolicy}
        walletAddress="GOWNER"
        agentOwner="GOWNER"
      />,
    );

    fireEvent.click(screen.getByText('Edit'));

    expect(screen.getByText('Save changes')).toBeInTheDocument();
    expect(screen.getByText('Cancel')).toBeInTheDocument();

    // Category buttons should be visible
    expect(screen.getByText('search')).toBeInTheDocument();
    expect(screen.getByText('weather')).toBeInTheDocument();
    expect(screen.getByText('finance')).toBeInTheDocument();
  });

  it('cancels edit mode and returns to read mode', async () => {
    render(
      <SpendingPolicyDisplay
        policy={mockPolicy}
        walletAddress="GOWNER"
        agentOwner="GOWNER"
      />,
    );

    fireEvent.click(screen.getByText('Edit'));
    fireEvent.click(screen.getByText('Cancel'));

    expect(screen.queryByText('Save changes')).not.toBeInTheDocument();
    expect(screen.getByText('Edit')).toBeInTheDocument();
  });

  it('calls onUpdate with correct params on submit', async () => {
    const onUpdate = jest.fn().mockResolvedValue(undefined);

    render(
      <SpendingPolicyDisplay
        policy={mockPolicy}
        walletAddress="GOWNER"
        agentOwner="GOWNER"
        onUpdate={onUpdate}
      />,
    );

    fireEvent.click(screen.getByText('Edit'));
    fireEvent.click(screen.getByText('Save changes'));

    await waitFor(() => {
      expect(onUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          maxPerTxStroops: '1000000',
          maxPerDayStroops: '10000000',
          allowedCategories: ['search', 'weather'],
          minScoreToEarn: 100,
        }),
      );
    });
  });

  it('toggles category selection in edit mode', () => {
    render(
      <SpendingPolicyDisplay
        policy={mockPolicy}
        walletAddress="GOWNER"
        agentOwner="GOWNER"
      />,
    );

    fireEvent.click(screen.getByText('Edit'));

    // search and weather are pre-selected (from policy), click to deselect search
    const searchBtn = screen.getByText('search');
    fireEvent.click(searchBtn);

    // finance is not selected, click to select it
    const financeBtn = screen.getByText('finance');
    fireEvent.click(financeBtn);

    // Now search should be deselected and finance selected
    // Category count should still be 2
    expect(screen.getByText('2 selected')).toBeInTheDocument();
  });
});

it('shows both caps when the daily allowance is exhausted', () => {
  render(<SpendingPolicyDisplay policy={{ ...mockPolicy, daily_spent_stroops: '10000000' }} />);
  expect(screen.getByText('$0.1 USDC')).toBeVisible();
  expect(screen.getByText('$1 USDC')).toBeVisible();
  expect(screen.getByText('$0 USDC remaining today')).toBeVisible();
});

it('preserves the policy draft across wallet switches and prevents duplicate saves', async () => {
  let finish!: () => void;
  const onUpdate = jest.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
  const view = (walletAddress: string) => (
    <SpendingPolicyDisplay policy={mockPolicy} walletAddress={walletAddress} agentOwner="OWNER" onUpdate={onUpdate} />
  );
  const { rerender } = render(view('OWNER'));
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getAllByRole('spinbutton')[0], { target: { value: '0.25' } });
  rerender(view('OTHER'));
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  expect(onUpdate).not.toHaveBeenCalled();

  rerender(view('OWNER'));
  const save = screen.getByRole('button', { name: 'Save changes' });
  expect(screen.getAllByRole('spinbutton')[0]).toHaveValue(0.25);
  fireEvent.submit(save.closest('form')!);
  fireEvent.submit(save.closest('form')!);
  expect(onUpdate).toHaveBeenCalledTimes(1);
  expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ maxPerTxStroops: '2500000' }));
  finish();
  await screen.findByRole('button', { name: 'Edit' });
});
