'use client';

import { useEffect, useRef, useState } from 'react';
import { useWallet } from './WalletContext';
import { WALLET_OPTIONS, WalletErrorType, getLastUsedWalletId } from '@/lib/wallet';

interface Props {
  onClose: () => void;
}

export default function WalletPickerModal({ onClose }: Props) {
  const { connect, status, address } = useWallet();
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [errorType, setErrorType] = useState<WalletErrorType | null>(null);
  const [lastUsedWalletId, setLastUsedWalletId] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLastUsedWalletId(getLastUsedWalletId());
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const targetId = lastUsedWalletId ?? WALLET_OPTIONS[0]?.id;
    const target = targetId
      ? dialog.querySelector<HTMLButtonElement>(`[data-wallet-id="${targetId}"]`)
      : null;
    (target ?? dialog.querySelector<HTMLButtonElement>('button:not([data-close-modal])'))?.focus();
  }, [lastUsedWalletId]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  async function handleSelect(walletId: string) {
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
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-black/30 overflow-y-auto p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="wallet-picker-title"
        className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 my-auto max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 mb-5">
          <div className="min-w-0">
            <h2 id="wallet-picker-title" className="font-semibold text-base">Connect Wallet</h2>
            <p className="text-xs text-secondary mt-1">Choose a wallet to continue on Stellar testnet.</p>
            {status === 'connected' && address && (
              <p className="text-xs text-secondary mt-2 break-all">
                Active: <span className="mono text-primary">{address}</span>
              </p>
            )}
          </div>
          <button
            type="button"
            data-close-modal="true"
            onClick={onClose}
            aria-label="Close wallet picker"
            className="text-secondary hover:text-primary text-xl leading-none shrink-0 rounded p-1 -m-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            ×
          </button>
        </div>

        <div className="space-y-2">
          {WALLET_OPTIONS.map((w) => {
            const isLastUsed = lastUsedWalletId === w.id;
            return (
              <button
                key={w.id}
                type="button"
                data-wallet-id={w.id}
                onClick={() => handleSelect(w.id)}
                disabled={loading !== null}
                aria-label={isLastUsed ? `${w.name} (last used)` : w.name}
                aria-current={isLastUsed ? 'true' : undefined}
                className={`w-full flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 rounded-xl border transition-colors text-left disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  isLastUsed
                    ? 'border-accent bg-accent/5 hover:bg-accent/10'
                    : 'border-border hover:border-primary hover:bg-background'
                }`}
              >
                <span className="font-medium text-sm min-w-0 flex-1 break-words">{w.name}</span>
                {isLastUsed && (
                  <span className="text-[11px] font-medium uppercase tracking-wide text-accent border border-accent/30 rounded-full px-2 py-0.5 shrink-0">
                    Last used
                  </span>
                )}
                {loading === w.id && (
                  <span className="w-4 h-4 border-2 border-accent border-t-transparent rounded-full spinner inline-block shrink-0" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>

        {error && (
          <div className="mt-4">
            <p role="alert" className="text-xs text-error bg-error/5 border border-error/20 rounded-lg px-3 py-2 mb-3 break-words">
              {error}
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              {errorType === WalletErrorType.WALLET_NOT_FOUND && (
                <a
                  href="https://www.freighter.app"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary text-xs py-2 px-3 text-center"
                >
                  Install Freighter
                </a>
              )}
              {errorType === WalletErrorType.UNSUPPORTED_BROWSER && (
                <a
                  href="https://stellar.org/learn/intro-to-stellar"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary text-xs py-2 px-3 text-center"
                >
                  Learn More
                </a>
              )}
              {(errorType === WalletErrorType.USER_REJECTED || errorType === WalletErrorType.CONNECTION_FAILED) && (
                <button
                  type="button"
                  onClick={() => { setError(''); setErrorType(null); }}
                  className="btn-primary text-xs py-2 px-3"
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
