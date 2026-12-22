'use client';

import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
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
  connect: (walletId: string) => Promise<void>;
  disconnect: () => void;
}

const WalletContext = createContext<WalletContextValue>({
  status: 'not-connected',
  address: '',
  balance: '',
  restoring: false,
  connect: async () => {},
  disconnect: () => {},
});

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus]   = useState<FreighterStatus>('not-connected');
  const [address, setAddress] = useState('');
  const [balance, setBalance] = useState('');
 
  const generation = useRef(0);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    initKit();

    if (!getWalletHint()) return;

    const request = ++generation.current;
    setRestoring(true);

    
    (async () => {
      try {
        const restored = await restoreWalletConnection();
        if (request !== generation.current) return;

        if (!restored) {
          setStatus('not-connected');
          return;
        }

        setAddress(restored);
        setStatus('connected');

        const bal = await getBalance(restored);
        if (request === generation.current) setBalance(bal);
      } finally {
        if (request === generation.current) setRestoring(false);
      }
    })();

    return () => {
      generation.current++;
    };
  }, []);

  const connect = useCallback(async (walletId: string) => {
    const request = ++generation.current;
    setRestoring(false);
    try {
      const addr = await connectWithWallet(walletId);
      if (request !== generation.current) return;
      setBalance('');
      setAddress(addr);
      setStatus('connected');
     
      persistWalletHint(walletId, addr);
      const bal = await getBalance(addr);
      if (request === generation.current) setBalance(bal);
    } catch (error) {
      if (request !== generation.current) return;
      setStatus('not-connected');
      throw error;
    }
  }, []);

  const disconnect = useCallback(() => {
    generation.current++;
    setRestoring(false);
    disconnectWallet();
    setStatus('not-connected');
    setAddress('');
    setBalance('');
  }, []);

  return (
    <WalletContext.Provider value={{ status, address, balance, restoring, connect, disconnect }}>
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  return useContext(WalletContext);
}
