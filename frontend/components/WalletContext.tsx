'use client';

import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import type { FreighterStatus } from '@/lib/types';
import { initKit, connectWithWallet, getBalance, disconnectWallet, getWalletHint, persistWalletHint, restoreWalletConnection } from '@/lib/wallet';

interface WalletContextValue {
  status: FreighterStatus;
  address: string;
  balance: string;
  /** Wallet id that currently holds the connection, or null when disconnected. */
  activeWalletId: string | null;
  /** Most recently connected or attempted wallet id, kept across failed restores. */
  lastWalletId: string | null;
  restoring: boolean;
  connect: (walletId: string) => Promise<void>;
  disconnect: () => void;
}

const WalletContext = createContext<WalletContextValue>({
  status: 'not-connected',
  address: '',
  balance: '',
  activeWalletId: null,
  lastWalletId: null,
  restoring: false,
  connect: async () => {},
  disconnect: () => {},
});

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<FreighterStatus>('not-connected');
  const [address, setAddress] = useState('');
  const [balance, setBalance] = useState('');
  const [activeWalletId, setActiveWalletId] = useState<string | null>(null);
  const [lastWalletId, setLastWalletId] = useState<string | null>(null);

  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    initKit();

    const hint = getWalletHint();
    if (!hint) return;

    // Remember the hinted wallet even if restoration fails so the picker can
    // offer it back as a recoverable selection.
    setLastWalletId(hint.walletId);

    let cancelled = false;
    setRestoring(true);

    (async () => {
      try {
        const restored = await restoreWalletConnection();
        if (cancelled) return;

        if (!restored) {
          setActiveWalletId(null);
          setStatus('not-connected');
          return;
        }

        setAddress(restored);
        setActiveWalletId(hint.walletId);
        setStatus('connected');

        const bal = await getBalance(restored);
        if (!cancelled) setBalance(bal);
      } finally {
        if (!cancelled) setRestoring(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const connect = useCallback(async (walletId: string) => {
    setLastWalletId(walletId);
    try {
      const addr = await connectWithWallet(walletId);
      setAddress(addr);
      setActiveWalletId(walletId);
      setStatus('connected');

      persistWalletHint(walletId, addr);
      const bal = await getBalance(addr);
      setBalance(bal);
    } catch (error: any) {
      setActiveWalletId(null);
      setStatus('not-connected');
      throw error;
    }
  }, []);

  const disconnect = useCallback(() => {
    disconnectWallet();
    setLastWalletId(activeWalletId);
    setActiveWalletId(null);
    setStatus('not-connected');
    setAddress('');
    setBalance('');
  }, [activeWalletId]);

  return (
    <WalletContext.Provider
      value={{
        status,
        address,
        balance,
        activeWalletId,
        lastWalletId,
        restoring,
        connect,
        disconnect,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  return useContext(WalletContext);
}
