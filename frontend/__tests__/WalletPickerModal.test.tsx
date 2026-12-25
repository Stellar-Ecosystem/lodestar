import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import WalletPickerModal from '../components/WalletPickerModal';
import { useWallet } from '../components/WalletContext';
import { WalletError, WalletErrorType } from '../lib/wallet';

jest.mock('../components/WalletContext', () => ({
  useWallet: jest.fn(),
}));

const mockGetLastUsedWalletId = jest.fn<string | null, []>(() => null);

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
      { id: 'albedo',    name: 'Albedo' },
      { id: 'xbull',     name: 'xBull' },
      { id: 'lobstr',    name: 'Lobstr' },
    ],
    WalletError: MockWalletError,
    WalletErrorType: {
      WALLET_NOT_FOUND: 'WALLET_NOT_FOUND',
      UNSUPPORTED_BROWSER: 'UNSUPPORTED_BROWSER',
      USER_REJECTED: 'USER_REJECTED',
      CONNECTION_FAILED: 'CONNECTION_FAILED',
    },
    getLastUsedWalletId: () => mockGetLastUsedWalletId(),
  };
});

describe('WalletPickerModal', () => {
  const mockConnect = jest.fn();
  const mockOnClose = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetLastUsedWalletId.mockReturnValue(null);
    (useWallet as jest.Mock).mockReturnValue({ connect: mockConnect, status: 'not-connected', address: '' });
  });

  it('renders correctly', () => {
    render(<WalletPickerModal onClose={mockOnClose} />);
    expect(screen.getByRole('dialog', { name: 'Connect Wallet' })).toBeInTheDocument();
    expect(screen.getByText('Connect Wallet')).toBeInTheDocument();
    expect(screen.getByText('Freighter')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close wallet picker' })).toBeInTheDocument();
  });

  it('shows and focuses the last used wallet when opening after a disconnect', async () => {
    mockGetLastUsedWalletId.mockReturnValue('albedo');

    render(<WalletPickerModal onClose={mockOnClose} />);

    expect(screen.getByText('Last used')).toBeInTheDocument();
    const albedo = screen.getByRole('button', { name: 'Albedo (last used)' });
    const freighter = screen.getByRole('button', { name: 'Freighter' });

    await waitFor(() => {
      expect(albedo).toHaveFocus();
    });
    expect(freighter).not.toHaveAttribute('aria-label', expect.stringContaining('last used'));
  });

  it('shows the active wallet when the picker is opened while connected', () => {
    (useWallet as jest.Mock).mockReturnValue({
      connect: mockConnect,
      status: 'connected',
      address: 'GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTU',
    });

    render(<WalletPickerModal onClose={mockOnClose} />);

    expect(screen.getByText(/Active:/)).toBeInTheDocument();
    expect(screen.getByText('GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTU')).toBeInTheDocument();
  });

  it('keeps a recoverable selection visible when retrying after a rejection', async () => {
    mockConnect.mockRejectedValue(new WalletError(WalletErrorType.USER_REJECTED, 'Cancelled'));
    render(<WalletPickerModal onClose={mockOnClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Albedo' }));

    await waitFor(() => {
      expect(screen.getByText('Cancelled')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retry Connection' })).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: 'Freighter' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Albedo' })).toBeEnabled();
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

  it('closes on Escape', () => {
    render(<WalletPickerModal onClose={mockOnClose} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });
});
