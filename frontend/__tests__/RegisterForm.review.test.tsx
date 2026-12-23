import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import RegisterForm from '@/components/RegisterForm';

jest.mock('@/lib/contract', () => ({
  registerService: jest.fn(),
  fetchServices: jest.fn(),
}));

import { registerService, fetchServices } from '@/lib/contract';

const WALLET = 'GTESTADDRESS1234567890ABCDEFGHIJ';
const ENDPOINT_A = 'https://example.com/api';
const ENDPOINT_B = 'https://example.com/other';

function fillForm(overrides: Partial<{
  name: string;
  description: string;
  endpoint: string;
  price: string;
}> = {}) {
  fireEvent.change(screen.getByLabelText(/service name/i), {
    target: { value: overrides.name ?? 'Valid Service' },
  });
  fireEvent.change(screen.getByLabelText(/description/i), {
    target: { value: overrides.description ?? 'Valid service description text' },
  });
  fireEvent.change(screen.getByLabelText(/endpoint url/i), {
    target: { value: overrides.endpoint ?? ENDPOINT_A },
  });
  fireEvent.change(screen.getByLabelText(/price \(usdc\)/i), {
    target: { value: overrides.price ?? '0.001' },
  });
}

describe('RegisterForm review, recovery and accessibility', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (fetchServices as jest.Mock).mockResolvedValue([]);
    (registerService as jest.Mock).mockReturnValue(new Promise(() => {}));
  });

  it('explains and announces the 3- and 64-character name limits', async () => {
    render(<RegisterForm walletAddress={WALLET} />);
    fillForm();

    const nameInput = screen.getByLabelText(/service name/i);
    expect(
      screen.getByText(/3 characters \(minimum\) and 64 characters \(maximum\) are both accepted/i)
    ).toBeInTheDocument();
    expect(nameInput).toHaveAccessibleDescription(
      /3 characters \(minimum\) and 64 characters \(maximum\) are both accepted/i
    );

    fireEvent.change(nameInput, { target: { value: 'abc' } });

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        /3-character minimum and is accepted/i
      );
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText(/Current: 3 characters/i)).toBeInTheDocument();

    fireEvent.change(nameInput, { target: { value: 'a'.repeat(64) } });

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        /64-character maximum and is accepted/i
      );
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    fireEvent.change(nameInput, { target: { value: 'a'.repeat(65) } });

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/name must be 3–64 characters/i);
    });
    expect(nameInput).toHaveAttribute('aria-invalid', 'true');
  });

  it('shows the exact 256-character endpoint and provider address before signing, once', async () => {
    const endpoint256 = 'https://example.com/' + 'a'.repeat(236);
    expect(endpoint256).toHaveLength(256);

    render(<RegisterForm walletAddress={WALLET} />);
    fillForm({ endpoint: endpoint256 });

    fireEvent.click(screen.getByRole('button', { name: /register service/i }));

    const preview = await screen.findByRole('region', { name: /review before signing/i });
    expect(within(preview).getByText(endpoint256)).toBeInTheDocument();
    expect(within(preview).getByText(WALLET)).toBeInTheDocument();
    expect(within(preview).getByText('Stellar Testnet')).toBeInTheDocument();
    expect(registerService).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /sign and register/i }));

    await waitFor(() => {
      expect(registerService).toHaveBeenCalledTimes(1);
    });
    expect(registerService).toHaveBeenCalledWith(
      {
        name: 'Valid Service',
        description: 'Valid service description text',
        endpoint: endpoint256,
        price_usdc: '0.001',
        category: 'search',
      },
      WALLET
    );

    const signButton = screen.getByRole('button', { name: /waiting for wallet/i });
    expect(signButton).toBeDisabled();
    fireEvent.click(signButton);
    expect(registerService).toHaveBeenCalledTimes(1);
  });

  it('blocks a duplicate active endpoint and gives a correction path', async () => {
    (fetchServices as jest.Mock).mockResolvedValue([
      {
        id: 7,
        name: 'Existing API',
        description: 'Already registered service',
        endpoint: ENDPOINT_A,
        price_usdc: '0.001',
        category: 'search',
        provider: WALLET,
        reputation: 10,
        active: true,
        registered_at: 1,
      },
    ]);

    render(<RegisterForm walletAddress={WALLET} />);
    fillForm({ endpoint: ENDPOINT_A });

    fireEvent.click(screen.getByRole('button', { name: /register service/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /already uses this endpoint/i
      );
    });
    expect(screen.getByRole('alert')).toHaveTextContent(ENDPOINT_A);
    expect(registerService).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: /review before signing/i })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/endpoint url/i), {
      target: { value: ENDPOINT_B },
    });
    fireEvent.click(screen.getByRole('button', { name: /register service/i }));

    const preview = await screen.findByRole('region', { name: /review before signing/i });
    expect(within(preview).getByText(ENDPOINT_B)).toBeInTheDocument();
    expect(registerService).not.toHaveBeenCalled();
  });

  it('allows the same endpoint for a different provider', async () => {
    (fetchServices as jest.Mock).mockResolvedValue([
      {
        id: 8,
        name: 'Other Provider API',
        description: 'Another provider service',
        endpoint: ENDPOINT_A,
        price_usdc: '0.001',
        category: 'search',
        provider: 'GOTHERPROVIDER1234567890ABCDEFGHIJK',
        reputation: 5,
        active: true,
        registered_at: 1,
      },
    ]);

    render(<RegisterForm walletAddress={WALLET} />);
    fillForm({ endpoint: ENDPOINT_A });

    fireEvent.click(screen.getByRole('button', { name: /register service/i }));

    const preview = await screen.findByRole('region', { name: /review before signing/i });
    expect(within(preview).getByText(ENDPOINT_A)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(registerService).not.toHaveBeenCalled();
  });

  it('recovers when the endpoint changes after preview without duplicate submission', async () => {
    render(<RegisterForm walletAddress={WALLET} />);
    fillForm({ endpoint: ENDPOINT_A, description: 'Unrelated description stays here' });

    fireEvent.click(screen.getByRole('button', { name: /register service/i }));

    const preview = await screen.findByRole('region', { name: /review before signing/i });
    expect(within(preview).getByText(ENDPOINT_A)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/endpoint url/i), {
      target: { value: ENDPOINT_B },
    });

    await waitFor(() => {
      expect(within(preview).getByRole('alert')).toHaveTextContent(
        /endpoint changed after preview/i
      );
    });
    expect(screen.getByRole('button', { name: /sign and register/i })).toBeDisabled();
    expect(registerService).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /update preview/i }));

    await waitFor(() => {
      expect(within(preview).getByText(ENDPOINT_B)).toBeInTheDocument();
    });
    expect(within(preview).getByText('Unrelated description stays here')).toBeInTheDocument();
    expect(within(preview).getByText(WALLET)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /sign and register/i }));

    await waitFor(() => {
      expect(registerService).toHaveBeenCalledTimes(1);
    });
    expect(registerService).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: ENDPOINT_B,
        description: 'Unrelated description stays here',
      }),
      WALLET
    );
  });

  it('announces a Freighter rejection and keeps details for retry or editing', async () => {
    (registerService as jest.Mock)
      .mockRejectedValueOnce(new Error('User rejected the request'))
      .mockReturnValueOnce(new Promise(() => {}));

    render(<RegisterForm walletAddress={WALLET} />);
    fillForm({ endpoint: ENDPOINT_A });

    fireEvent.click(screen.getByRole('button', { name: /register service/i }));
    const preview = await screen.findByRole('region', { name: /review before signing/i });
    fireEvent.click(screen.getByRole('button', { name: /sign and register/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /wallet rejected the signing request/i
      );
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/try signing again/i);
    expect(within(preview).getByText(ENDPOINT_A)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /edit details/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /cancel/i })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: /sign and register/i }));

    await waitFor(() => {
      expect(registerService).toHaveBeenCalledTimes(2);
    });
  });

  it('lets the user cancel a preview without losing input and returns focus', async () => {
    render(<RegisterForm walletAddress={WALLET} />);
    fillForm({ endpoint: ENDPOINT_A });

    fireEvent.click(screen.getByRole('button', { name: /register service/i }));
    await screen.findByRole('region', { name: /review before signing/i });

    fireEvent.click(screen.getByRole('button', { name: /^cancel$/i }));

    await waitFor(() => {
      expect(screen.queryByRole('region', { name: /review before signing/i })).not.toBeInTheDocument();
    });
    expect(screen.getByLabelText(/endpoint url/i)).toHaveValue(ENDPOINT_A);
    expect(screen.getByRole('status')).toHaveTextContent(/preview cancelled/i);
    await waitFor(() => {
      expect(screen.getByLabelText(/service name/i)).toHaveFocus();
    });
    expect(registerService).not.toHaveBeenCalled();
  });
});
