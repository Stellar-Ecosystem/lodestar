'use client';

import { useEffect, useRef, useState } from 'react';
import { useWallet } from './WalletContext';
import { WALLET_OPTIONS, WalletErrorType } from '@/lib/wallet';

interface Props {
  onClose: () => void;
}

export default function WalletPickerModal({ onClose }: Props) {
  const wallet = useWallet();
  const { connect } = wallet;
  const lastWalletId = wallet.lastWalletId ?? null;
  const restoreFailed = wallet.restoreFailed ?? false;
  const wasRestoring = wallet.restoring ?? false;

  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [errorType, setErrorType] = useState<WalletErrorType | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const firstWalletRef = useRef<HTMLButtonElement>(null);
  const previouslyFocusedRef = useRef<Element | null>(null);

  useEffect(() => {
    previouslyFocusedRef.current =
      typeof document !== 'undefined' ? document.activeElement : null;

    const lastUsedButton = lastWalletId
      ? dialogRef.current?.querySelector<HTMLButtonElement>(
          `[data-wallet-id="${lastWalletId}"]`,
        )
      : null;
    (lastUsedButton ?? firstWalletRef.current ?? closeButtonRef.current)?.focus();

    return () => {
      const previous = previouslyFocusedRef.current;
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        return;
      }

      if (event.key !== 'Tab') return;

      const dialog = dialogRef.current;
      if (!dialog) return;

      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);

      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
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

  const lastWallet = lastWalletId
    ? WALLET_OPTIONS.find((w) => w.id === lastWalletId)
    : undefined;
  const loadingWallet = loading
    ? WALLET_OPTIONS.find((w) => w.id === loading)
    : undefined;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="wallet-picker-title"
        aria-describedby={lastWallet ? 'wallet-picker-description' : undefined}
        className="bg-white rounded-2xl shadow-xl w-full max-w-sm mx-4 p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <h2 id="wallet-picker-title" className="font-semibold text-base">
            Connect Wallet
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close wallet picker"
            className="text-secondary hover:text-primary text-xl leading-none"
          >
            ×
          </button>
        </div>

        {lastWallet && (
          <div id="wallet-picker-description" className="mb-3 text-xs text-secondary">
            <p role="status" aria-live="polite">
              {restoreFailed
                ? `We couldn't reconnect to ${lastWallet.name} after reload. Select ${lastWallet.name} to reconnect, or choose another wallet.`
                : `Last used: ${lastWallet.name}${wasRestoring ? ' (restoring…)' : ''}`}
            </p>
          </div>
        )}

        <div className="space-y-2" role="group" aria-label="Available wallets">
          {WALLET_OPTIONS.map((w, index) => {
            const isLastUsed = w.id === lastWalletId;
            const isActiveSelection = loading === w.id;
            return (
              <button
                key={w.id}
                ref={index === 0 ? firstWalletRef : undefined}
                data-wallet-id={w.id}
                type="button"
                onClick={() => handleSelect(w.id)}
                disabled={loading !== null}
                aria-busy={isActiveSelection}
                aria-current={isLastUsed ? 'true' : undefined}
                className="w-full flex items-center gap-4 px-4 py-3 rounded-xl border border-border hover:border-primary hover:bg-background transition-colors text-left disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="font-medium text-sm flex-1">
                  {w.name}
                  {isLastUsed && (
                    <span className="ml-2 text-xs text-secondary">(Last used)</span>
                  )}
                </span>
                {isActiveSelection && (
                  <span
                    className="w-4 h-4 border-2 border-accent border-t-transparent rounded-full spinner inline-block"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        <div role="status" aria-live="polite" className="sr-only">
          {loadingWallet ? `Connecting to ${loadingWallet.name}…` : ''}
        </div>

        {error && (
          <div className="mt-4">
            <p
              role="alert"
              className="text-xs text-error bg-error/5 border border-error/20 rounded-lg px-3 py-2 mb-3"
            >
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
              {(errorType === WalletErrorType.USER_REJECTED || errorType === WalletErrorType.CONNECTION_FAILED) && (
                <button
                  type="button"
                  onClick={() => setError('')}
                  className="btn-primary text-xs py-1.5 px-3"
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
