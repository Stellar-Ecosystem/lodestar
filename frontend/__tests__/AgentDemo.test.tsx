import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AgentDemo from '@/components/AgentDemo';

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  window.sessionStorage.clear();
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


it('locks further runs when a payment request has an unknown outcome', async () => {
  const user = userEvent.setup();
  const fetchMock = jest.fn()
    .mockResolvedValueOnce({
      json: async () => ({
        services: [{ id: 1, name: 'Weather', price_usdc: '0.01', reputation: 10 }],
      }),
    })
    .mockRejectedValueOnce(new Error('connection lost after request'));
  global.fetch = fetchMock;

  render(<AgentDemo />);
  await user.click(screen.getByRole('button', { name: 'Run Agent' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('locked to prevent a duplicate payment');

  const paymentCall = fetchMock.mock.calls.find(([url]) => url.endsWith('/api/demo-run'));
  expect(paymentCall).toBeDefined();
  const idempotencyKey = paymentCall[1].headers['Idempotency-Key'];
  expect(idempotencyKey).toBeTruthy();
  expect(window.sessionStorage.getItem('lodestar-demo-pending-payment-key')).toBe(idempotencyKey);
  expect(screen.getByRole('button', { name: 'Payment needs review' })).toBeDisabled();
  expect(fetchMock.mock.calls.filter(([url]) => url.endsWith('/api/demo-run'))).toHaveLength(1);
});

it('keeps the payment lock after the component is remounted', () => {
  window.sessionStorage.setItem('lodestar-demo-pending-payment-key', 'existing-attempt');
  const fetchMock = jest.fn();
  global.fetch = fetchMock;

  render(<AgentDemo />);
  expect(screen.getByRole('button', { name: 'Payment needs review' })).toBeDisabled();
  expect(screen.getByText(/Check the activity feed or Stellar transaction/)).toBeVisible();
  expect(fetchMock).not.toHaveBeenCalled();
});
