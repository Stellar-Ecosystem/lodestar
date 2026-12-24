'use client';

import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import type { FreighterStatus } from '@/lib/types';
import {
  initKit,
  connectWithWallet,
  getBalance,
  disconnectWallet,
  getWalletHint,
  persistWalletHint,
  restoreWalletConnection,
} from '@/lib/wallet';

interface WalletContextValue {
  status: FreighterStatus;
  address: string;
  balance: string;
 
  restoring: boolean;
  lastWalletId: string | null;
  restoreFailed: boolean;
  connect: (walletId: string) => Promise<void>;
  disconnect: () => void;
}

const WalletContext = createContext<WalletContextValue>({
  status: 'not-connected',
  address: '',
  balance: '',
  restoring: false,
  lastWalletId: null,
  restoreFailed: false,
  connect: async () => {},
  disconnect: () => {},
});

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus]   = useState<FreighterStatus>('not-connected');
  const [address, setAddress] = useState('');
  const [balance, setBalance] = useState('');
 
  const [restoring, setRestoring] = useState(false);
  const [lastWalletId, setLastWalletId] = useState<string | null>(null);
  const [restoreFailed, setRestoreFailed] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    initKit();

    const hint = getWalletHint();
    if (!hint) return;

    let cancelled = false;
    setRestoring(true);
    setLastWalletId(hint.walletId);
    setRestoreFailed(false);

    
    (async () => {
      try {
        const restored = await restoreWalletConnection();
        if (cancelled) return;

        if (!restored) {
          setStatus('not-connected');
          setRestoreFailed(true);
          return;
        }

        setAddress(restored);
        setStatus('connected');
        setRestoreFailed(false);

        const bal = await getBalance(restored);
        if (!cancelled) setBalance(bal);
      } catch {
        if (!cancelled) {
          setStatus('not-connected');
          setRestoreFailed(true);
        }
      } finally {
        if (!cancelled) setRestoring(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const connect = useCallback(async (walletId: string) => {
    try {
      const addr = await connectWithWallet(walletId);
      setAddress(addr);
      setStatus('connected');
     
      persistWalletHint(walletId, addr);
      setLastWalletId(walletId);
      setRestoreFailed(false);
      const bal = await getBalance(addr);
      setBalance(bal);
    } catch (error: any) {
      setStatus('not-connected');
      throw error;
    }
  }, []);

  const disconnect = useCallback(() => {
    disconnectWallet();
    setStatus('not-connected');
    setAddress('');
    setBalance('');
    setRestoreFailed(false);
  }, []);

  return (
    <WalletContext.Provider
      value={{ status, address, balance, restoring, lastWalletId, restoreFailed, connect, disconnect }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  return useContext(WalletContext);
}
