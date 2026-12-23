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
  restoreWalletConnectionResult,
  type WalletRestoreFailure,
} from '@/lib/wallet';

interface WalletContextValue {
  status: FreighterStatus;
  address: string;
  balance: string;

  restoring: boolean;
  restoreFailure: WalletRestoreFailure | null;
  connect: (walletId: string) => Promise<void>;
  disconnect: () => void;
}

const WalletContext = createContext<WalletContextValue>({
  status: 'not-connected',
  address: '',
  balance: '',
  restoring: false,
  restoreFailure: null,
  connect: async () => {},
  disconnect: () => {},
});

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus]   = useState<FreighterStatus>('not-connected');
  const [address, setAddress] = useState('');
  const [balance, setBalance] = useState('');

  const [restoring, setRestoring] = useState(false);
  const [restoreFailure, setRestoreFailure] = useState<WalletRestoreFailure | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    initKit();

    if (!getWalletHint()) return;

    let cancelled = false;
    setRestoring(true);

    
    (async () => {
      try {
        const result = await restoreWalletConnectionResult();
        if (cancelled) return;

        if (!result.address) {
          setStatus('not-connected');
          setRestoreFailure(result.failure);
          return;
        }

        setRestoreFailure(null);
        setAddress(result.address);
        setStatus('connected');

        const bal = await getBalance(result.address);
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
    try {
      const addr = await connectWithWallet(walletId);
      setRestoreFailure(null);
      setAddress(addr);
      setStatus('connected');
     
      persistWalletHint(walletId, addr);
      const bal = await getBalance(addr);
      setBalance(bal);
    } catch (error: any) {
      setStatus('not-connected');
      throw error;
    }
  }, []);

  const disconnect = useCallback(() => {
    disconnectWallet();
    setRestoreFailure(null);
    setStatus('not-connected');
    setAddress('');
    setBalance('');
  }, []);

  return (
    <WalletContext.Provider value={{ status, address, balance, restoring, restoreFailure, connect, disconnect }}>
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  return useContext(WalletContext);
}
