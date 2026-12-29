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
  watchWalletAccount,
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
 
  const [restoring, setRestoring] = useState(false);

  // The wallet id is kept so account-change propagation can be scoped to the
  // wallet the user actually connected with (#1380).
  const [walletId, setWalletId] = useState<string | null>(null);
  const addressRef = useRef('');
  const balanceRequest = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    initKit();

    const hint = getWalletHint();
    if (!hint) return;

    let cancelled = false;
    setRestoring(true);

    
    (async () => {
      try {
        const restored = await restoreWalletConnection();
        if (cancelled) return;

        if (!restored) {
          setStatus('not-connected');
          return;
        }

        addressRef.current = restored;
        setAddress(restored);
        setWalletId(hint.walletId);
        setStatus('connected');

        const requestId = ++balanceRequest.current;
        const bal = await getBalance(restored);
        if (!cancelled && requestId === balanceRequest.current) setBalance(bal);
      } finally {
        if (!cancelled) setRestoring(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Propagate account switches from the wallet into the shared state.
  useEffect(() => {
    if (status !== 'connected' || !walletId) return;

    const stop = watchWalletAccount(walletId, (nextAddress) => {
      if (!nextAddress || nextAddress === addressRef.current) return;

      addressRef.current = nextAddress;
      setAddress(nextAddress);
      persistWalletHint(walletId, nextAddress);
      // Never show the previous account's balance with the new address.
      setBalance('');
      console.info(JSON.stringify({ event: 'wallet_account_changed', walletId }));

      const requestId = ++balanceRequest.current;
      void getBalance(nextAddress).then((bal) => {
        if (requestId === balanceRequest.current) setBalance(bal);
      });
    });

    return stop;
  }, [status, walletId]);

  const connect = useCallback(async (walletId: string) => {
    try {
      const addr = await connectWithWallet(walletId);
      addressRef.current = addr;
      setAddress(addr);
      setWalletId(walletId);
      setStatus('connected');
     
      persistWalletHint(walletId, addr);
      const requestId = ++balanceRequest.current;
      setBalance('');
      const bal = await getBalance(addr);
      if (requestId === balanceRequest.current) setBalance(bal);
    } catch (error: any) {
      setStatus('not-connected');
      throw error;
    }
  }, []);

  const disconnect = useCallback(() => {
    balanceRequest.current += 1;
    disconnectWallet();
    addressRef.current = '';
    setStatus('not-connected');
    setAddress('');
    setBalance('');
    setWalletId(null);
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
