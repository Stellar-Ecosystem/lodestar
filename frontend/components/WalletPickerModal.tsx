'use client';

import { useState } from 'react';
import { useWallet } from './WalletContext';
import { WALLET_OPTIONS, WalletErrorType } from '@/lib/wallet';

interface Props {
  onClose: () => void;
}

function shorten(address: string) {
  return address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
}

export default function WalletPickerModal({ onClose }: Props) {
  const { connect, restoreFailure } = useWallet();
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState(restoreFailure?.message ?? '');
  const [errorType, setErrorType] = useState<WalletErrorType | null>(restoreFailure?.type ?? null);
  const [lastWalletId, setLastWalletId] = useState<string | null>(restoreFailure?.walletId ?? null);
  const failedWalletName = restoreFailure
    ? WALLET_OPTIONS.find((w) => w.id === restoreFailure.walletId)?.name ?? restoreFailure.walletId
    : null;

  async function handleSelect(walletId: string) {
    if (loading !== null) return;
    setLastWalletId(walletId);
    setLoading(walletId);
    setError('');
    setErrorType(null);
    try {
      await connect(walletId);
      onClose();
    } catch (e: any) {
      if (e?.type) {
        setError(e.message);
        setErrorType(e.type as WalletErrorType);
      } else {
        setError('Unable to connect wallet. Please try again.');
        setErrorType(WalletErrorType.CONNECTION_FAILED);
      }
    } finally {
      setLoading(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-xl w-full max-w-sm mx-4 p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <h2 className="font-semibold text-base">Connect Wallet</h2>
          <button
            onClick={onClose}
            className="text-secondary hover:text-primary text-xl leading-none"
          >
            ×
          </button>
        </div>

        {restoreFailure && failedWalletName && (
          <p className="text-xs text-secondary bg-background border border-border rounded-lg px-3 py-2 mb-4">
            Previous connection to {failedWalletName}
            {restoreFailure.address ? ` (${shorten(restoreFailure.address)})` : ''} could not be
            restored. Choose a wallet or use Retry below.
          </p>
        )}

        <div className="space-y-2">
          {WALLET_OPTIONS.map((w) => (
            <button
              key={w.id}
              onClick={() => handleSelect(w.id)}
              disabled={loading !== null}
              className="w-full flex items-center gap-4 px-4 py-3 rounded-xl border border-border hover:border-primary hover:bg-background transition-colors text-left disabled:opacity-50"
            >
              {w.id === restoreFailure?.walletId && (
                <span className="text-[10px] uppercase tracking-wide text-secondary border border-border rounded px-1.5 py-0.5">
                  Last used
                </span>
              )}
              <span className="font-medium text-sm flex-1">{w.name}</span>
              {loading === w.id && (
                <span className="w-4 h-4 border-2 border-accent border-t-transparent rounded-full spinner inline-block" />
              )}
            </button>
          ))}
        </div>

        {error && (
          <div className="mt-4">
            <p role="alert" className="text-xs text-error bg-error/5 border border-error/20 rounded-lg px-3 py-2 mb-3">
              {error}
            </p>
            <div className="flex justify-center gap-3">
              {errorType === WalletErrorType.WALLET_NOT_FOUND && (
                <a
                  href="https://www.freighter.app"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary text-xs py-1.5 px-3"
                >
                  Install Freighter
                </a>
              )}
              {errorType === WalletErrorType.UNSUPPORTED_BROWSER && (
                <a
                  href="https://stellar.org/learn/intro-to-stellar"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary text-xs py-1.5 px-3"
                >
                  Learn More
                </a>
              )}
              {(errorType === WalletErrorType.USER_REJECTED || errorType === WalletErrorType.CONNECTION_FAILED) &&
                lastWalletId && (
                <button
                  onClick={() => handleSelect(lastWalletId)}
                  disabled={loading !== null}
                  className="btn-primary text-xs py-1.5 px-3 disabled:opacity-50"
                >
                  Retry Connection
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
