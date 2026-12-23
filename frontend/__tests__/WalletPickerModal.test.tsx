import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import WalletPickerModal from '../components/WalletPickerModal';
import { useWallet } from '../components/WalletContext';
import { WalletError, WalletErrorType } from '../lib/wallet';

jest.mock('../components/WalletContext', () => ({
  useWallet: jest.fn(),
}));

jest.mock('@/lib/wallet', () => {
  class MockWalletError extends Error {
    type: string;
    constructor(type: string, message: string) {
      super(message);
      this.name = 'WalletError';
      this.type = type;
    }
  }

  return {
    WALLET_OPTIONS: [
      { id: 'freighter', name: 'Freighter' },
      { id: 'albedo', name: 'Albedo' },
      { id: 'xbull', name: 'xBull' },
      { id: 'lobstr', name: 'Lobstr' },
    ],
    WalletError: MockWalletError,
    WalletErrorType: {
      WALLET_NOT_FOUND: 'WALLET_NOT_FOUND',
      UNSUPPORTED_BROWSER: 'UNSUPPORTED_BROWSER',
      USER_REJECTED: 'USER_REJECTED',
      CONNECTION_FAILED: 'CONNECTION_FAILED',
    },
  };
});

describe('WalletPickerModal', () => {
  const mockConnect = jest.fn();
  const mockOnClose = jest.fn();

  function walletFixture(overrides: Record<string, unknown> = {}) {
    return {
      status: 'not-connected',
      address: '',
      balance: '',
      activeWalletId: null,
      lastWalletId: null,
      restoring: false,
      connect: mockConnect,
      disconnect: jest.fn(),
      ...overrides,
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    (useWallet as jest.Mock).mockReturnValue(walletFixture());
  });

  it('renders correctly', () => {
    render(<WalletPickerModal onClose={mockOnClose} />);
    expect(screen.getByText('Connect Wallet')).toBeInTheDocument();
    expect(screen.getByText('Freighter')).toBeInTheDocument();
  });

  it('identifies the active wallet', () => {
    (useWallet as jest.Mock).mockReturnValue(walletFixture({ status: 'connected', activeWalletId: 'albedo', lastWalletId: 'freighter' }));

    render(<WalletPickerModal onClose={mockOnClose} />);

    const active = screen.getByRole('button', { name: /Albedo.*Active/ });
    expect(active).toHaveAttribute('aria-current', 'true');
    expect(active).toHaveAttribute('data-active', 'true');
    expect(screen.getByText('Active')).toBeInTheDocument();
  });

  it('opens with a previously disconnected wallet as a recoverable selection', async () => {
    mockConnect.mockRejectedValue(new WalletError(WalletErrorType.USER_REJECTED, 'Cancelled'));
    (useWallet as jest.Mock).mockReturnValue(walletFixture({ lastWalletId: 'freighter' }));

    render(<WalletPickerModal onClose={mockOnClose} />);

    const freighter = screen.getByRole('button', { name: /Freighter/ });
    expect(freighter).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Last used')).toBeInTheDocument();

    const albedo = screen.getByRole('button', { name: /Albedo/ });
    fireEvent.click(albedo);
    fireEvent.click(albedo);

    await waitFor(() => expect(mockConnect).toHaveBeenCalledWith('albedo'));
    expect(mockConnect).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(screen.getByText('Cancelled')).toBeInTheDocument();
      expect(screen.getByText('Retry Connection')).toBeInTheDocument();
    });
    expect(albedo).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByText('Retry Connection'));
    await waitFor(() => expect(mockConnect).toHaveBeenCalledTimes(2));
    expect(mockConnect).toHaveBeenLastCalledWith('albedo');
    await waitFor(() => expect(screen.getByText('Cancelled')).toBeInTheDocument());

    // A successful retry closes the picker exactly once.
    mockConnect.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByText('Retry Connection'));
    await waitFor(() => expect(mockOnClose).toHaveBeenCalledTimes(1));
    expect(mockConnect).toHaveBeenCalledTimes(3);
  });

  it('prevents duplicate connect actions while a wallet request is pending', async () => {
    let resolveConnect: () => void = () => {};
    mockConnect.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveConnect = resolve;
      }),
    );

    render(<WalletPickerModal onClose={mockOnClose} />);

    const freighter = screen.getByRole('button', { name: /Freighter/ });
    fireEvent.click(freighter);
    fireEvent.click(freighter);
    fireEvent.click(screen.getByRole('button', { name: /Albedo/ }));

    expect(mockConnect).toHaveBeenCalledTimes(1);
    expect(mockConnect).toHaveBeenCalledWith('freighter');
    expect(screen.getByRole('button', { name: /Albedo/ })).toBeDisabled();

    resolveConnect();
    await waitFor(() => expect(mockOnClose).toHaveBeenCalledTimes(1));
    expect(mockConnect).toHaveBeenCalledTimes(1);
  });

  it('handles WALLET_NOT_FOUND error', async () => {
    mockConnect.mockRejectedValue(new WalletError(WalletErrorType.WALLET_NOT_FOUND, 'Wallet missing'));
    render(<WalletPickerModal onClose={mockOnClose} />);

    fireEvent.click(screen.getByText('Freighter'));

    await waitFor(() => {
      expect(screen.getByText('Wallet missing')).toBeInTheDocument();
      expect(screen.getByText('Install Freighter')).toBeInTheDocument();
    });
  });

  it('handles UNSUPPORTED_BROWSER error', async () => {
    mockConnect.mockRejectedValue(new WalletError(WalletErrorType.UNSUPPORTED_BROWSER, 'Browser not supported'));
    render(<WalletPickerModal onClose={mockOnClose} />);

    fireEvent.click(screen.getByText('Freighter'));

    await waitFor(() => {
      expect(screen.getByText('Browser not supported')).toBeInTheDocument();
      expect(screen.getByText('Learn More')).toBeInTheDocument();
    });
  });

  it('handles USER_REJECTED error', async () => {
    mockConnect.mockRejectedValue(new WalletError(WalletErrorType.USER_REJECTED, 'Cancelled'));
    render(<WalletPickerModal onClose={mockOnClose} />);

    fireEvent.click(screen.getByText('Freighter'));

    await waitFor(() => {
      expect(screen.getByText('Cancelled')).toBeInTheDocument();
      expect(screen.getByText('Retry Connection')).toBeInTheDocument();
    });
  });
});
