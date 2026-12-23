import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AgentDemo from '@/components/AgentDemo';

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
});

it.each(['a'.repeat(64), ''])('announces the settlement outcome for reference %s', async (txHash) => {
  const user = userEvent.setup();
  const fetchMock = jest.fn()
    .mockResolvedValueOnce({
      json: async () => ({
        services: [{ id: 1, name: 'Weather', price_usdc: '0.01', reputation: 10 }],
      }),
    })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { forecast: 'clear' }, txHash }) });
  global.fetch = fetchMock;

  render(<AgentDemo />);
  await user.tab();
  expect(screen.getByRole('combobox', { name: 'Agent needs' })).toHaveFocus();
  await user.tab();
  expect(screen.getByRole('button', { name: 'Run Agent' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('button', { name: 'Stop watching' })).toHaveFocus();

  expect(await screen.findByText(txHash
    ? 'Payment settled.'
    : 'Settlement unknown. Check activity before running again.', {}, { timeout: 2500 }))
    .toHaveAttribute('role', 'status');
  expect(screen.getByText(`Weather · 0.01 USDC ${txHash ? 'paid' : 'quoted'}`)).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Payment status' })).toHaveFocus();
  if (txHash) {
    expect(screen.getByText(txHash)).toBeVisible();
    expect(screen.getByRole('link', { name: 'View transaction on Stellar Explorer' }))
      .toHaveAttribute('href', expect.stringContaining(txHash));
  } else {
    expect(screen.getByText('Payment reference unavailable.')).toBeVisible();
  }
  expect(fetchMock.mock.calls.filter(([url]) => url.endsWith('/api/demo-run'))).toHaveLength(1);
});

it('announces a pending payment with its transaction hash', async () => {
  const user = userEvent.setup();
  const txHash = 'b'.repeat(64);
  const fetchMock = jest.fn()
    .mockResolvedValueOnce({
      json: async () => ({
        services: [{ id: 1, name: 'Weather', price_usdc: '0.01', reputation: 10 }],
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        data: { forecast: 'clear' },
        txHash,
        dataValid: true,
        paymentStatus: 'pending',
      }),
    });
  global.fetch = fetchMock;

  render(<AgentDemo />);
  await user.tab();
  await user.tab();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('button', { name: 'Stop watching' })).toHaveFocus();

  expect(await screen.findByText(
    'Payment pending. Confirmation is still in progress.',
    {},
    { timeout: 2500 },
  )).toHaveAttribute('role', 'status');
  expect(screen.getByText('Weather · 0.01 USDC pending')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Payment status' })).toHaveFocus();
  expect(screen.getByText(txHash)).toBeVisible();
  expect(screen.getByRole('link', { name: 'View transaction on Stellar Explorer' }))
    .toHaveAttribute('href', expect.stringContaining(txHash));
});

it('announces a confirmation timeout without a transaction hash', async () => {
  const user = userEvent.setup();
  const fetchMock = jest.fn()
    .mockResolvedValueOnce({
      json: async () => ({
        services: [{ id: 1, name: 'Weather', price_usdc: '0.01', reputation: 10 }],
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        data: { forecast: 'clear' },
        txHash: '',
        dataValid: true,
        paymentStatus: 'unknown',
      }),
    });
  global.fetch = fetchMock;

  render(<AgentDemo />);
  await user.tab();
  await user.tab();
  await user.keyboard('{Enter}');

  expect(await screen.findByText(
    'Settlement unknown. Check activity before running again.',
    {},
    { timeout: 2500 },
  )).toHaveAttribute('role', 'status');
  expect(screen.getByText('Weather · 0.01 USDC quoted')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Payment status' })).toHaveFocus();
  expect(screen.getByText('Payment reference unavailable.')).toBeVisible();
});

it('lets the keyboard user leave before the payment request', async () => {
  const user = userEvent.setup();
  const fetchMock = jest.fn().mockImplementation((_url, { signal }) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')));
    }),
  );
  global.fetch = fetchMock;
  render(<AgentDemo />);
  await user.tab();
  await user.tab();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('button', { name: 'Stop watching' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(await screen.findByRole('alert')).toHaveTextContent('Agent run was cancelled.');
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
