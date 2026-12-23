'use client';

import { useState } from 'react';
import { useWallet } from './WalletContext';
import WalletPickerModal from './WalletPickerModal';

function truncate(value: string) {
  if (value.length <= 12) return value;
  return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

export default function WalletConnect() {
  const { status, address, balance, disconnect, restoreFailure } = useWallet();
  const [showPicker, setShowPicker] = useState(false);

  if (status === 'connected') {
    return (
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
          >
            ×
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-col items-end gap-1">
        {restoreFailure && (
          <span role="status" className="text-[11px] text-error text-right max-w-[14rem]">
            Previous wallet could not be reconnected. Open the picker to retry.
          </span>
        )}
        <button onClick={() => setShowPicker(true)} className="btn-primary">
          {restoreFailure ? 'Reconnect Wallet' : 'Connect Wallet'}
        </button>
      </div>
      {showPicker && <WalletPickerModal onClose={() => setShowPicker(false)} />}
    </>
  );
}
