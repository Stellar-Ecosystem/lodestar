'use client';

import { useState } from 'react';
import { useWallet } from './WalletContext';
import WalletPickerModal from './WalletPickerModal';

function truncate(value: string) {
  if (value.length <= 12) return value;
  return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

export default function WalletConnect() {
  const { status, address, balance, disconnect, notice, clearNotice } = useWallet();
  const [showPicker, setShowPicker] = useState(false);

  if (status === 'connected') {
    return (
      <div className="flex flex-col items-end gap-2">
        <div className="flex items-center gap-3">
          <span className="mono text-xs text-secondary hidden sm:block">
            {balance} USDC
          </span>
          <div className="flex items-center gap-2 border border-border rounded-full px-3 py-1.5">
            <span className="w-2 h-2 rounded-full bg-success inline-block" />
            <span className="mono text-xs font-medium">{truncate(address)}</span>
            <button
              onClick={disconnect}
              className="text-secondary hover:text-error text-xs ml-1 transition-colors"
              aria-label="Disconnect wallet"
            >
              ×
            </button>
          </div>
        </div>
        {notice && (
          <div className="flex items-center gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
            <span>{notice}</span>
            <button onClick={clearNotice} className="text-amber-700/80 hover:text-amber-900" aria-label="Dismiss notice">
              ×
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <button onClick={() => setShowPicker(true)} className="btn-primary">
        Connect Wallet
      </button>
      {showPicker && <WalletPickerModal onClose={() => setShowPicker(false)} />}
    </>
  );
}
