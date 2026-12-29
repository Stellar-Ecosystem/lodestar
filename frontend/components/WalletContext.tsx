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
  notice: string;
  connect: (walletId: string) => Promise<void>;
  disconnect: () => void;
  clearNotice: () => void;
}

const WalletContext = createContext<WalletContextValue>({
  status: 'not-connected',
  address: '',
  balance: '',
  restoring: false,
  notice: '',
  connect: async () => {},
  disconnect: () => {},
  clearNotice: () => {},
});

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<FreighterStatus>('not-connected');
  const [address, setAddress] = useState('');
  const [balance, setBalance] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [notice, setNotice] = useState('');
  const requestIdRef = useRef(0);
  const activeAddressRef = useRef('');

  useEffect(() => {
    activeAddressRef.current = address;
  }, [address]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    initKit();

    const hint = getWalletHint();
    if (!hint) return;

    const requestId = ++requestIdRef.current;
    setRestoring(true);

    (async () => {
      try {
        const restored = await restoreWalletConnection();
        if (requestId !== requestIdRef.current) return;

        if (!restored) {
          setStatus('not-connected');
          setAddress('');
          setBalance('');
          return;
        }

        setAddress(restored);
        activeAddressRef.current = restored;
        setStatus('connected');
        setNotice(hint.address && hint.address !== restored ? 'Wallet account changed. Showing the active account.' : '');

        const bal = await getBalance(restored);
        if (requestId !== requestIdRef.current || activeAddressRef.current !== restored) return;
        setBalance(bal);
      } finally {
        if (requestId === requestIdRef.current) setRestoring(false);
      }
    })();

    return () => {
      if (requestId === requestIdRef.current) {
        requestIdRef.current += 1;
        setRestoring(false);
      }
    };
  }, []);

  const connect = useCallback(async (walletId: string) => {
    const requestId = ++requestIdRef.current;
    const previousAddress = activeAddressRef.current;
    try {
      const addr = await connectWithWallet(walletId);
      if (requestId !== requestIdRef.current) return;

      setAddress(addr);
      activeAddressRef.current = addr;
      setStatus('connected');
      setNotice(previousAddress && previousAddress !== addr ? 'Wallet account changed. Showing the active account.' : '');
      persistWalletHint(walletId, addr);

      const bal = await getBalance(addr);
      if (requestId !== requestIdRef.current || activeAddressRef.current !== addr) return;
      setBalance(bal);
    } catch (error: any) {
      if (requestId !== requestIdRef.current) return;
      // Keep the current connected session when a newer/other connect attempt fails.
      if (!activeAddressRef.current) {
        setStatus('not-connected');
        setAddress('');
        setBalance('');
      }
      throw error;
    }
  }, []);

  const disconnect = useCallback(() => {
    requestIdRef.current += 1;
    disconnectWallet();
    activeAddressRef.current = '';
    setStatus('not-connected');
    setAddress('');
    setBalance('');
    setNotice('');
    setRestoring(false);
  }, []);

  const clearNotice = useCallback(() => setNotice(''), []);

  return (
    <WalletContext.Provider value={{ status, address, balance, restoring, notice, connect, disconnect, clearNotice }}>
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  return useContext(WalletContext);
}
