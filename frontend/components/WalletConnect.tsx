'use client';

import { useState } from 'react';
import { useWallet } from './WalletContext';
import WalletPickerModal from './WalletPickerModal';

function truncate(value: string) {
  if (value.length <= 12) return value;
  return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

export default function WalletConnect() {
  const { status, address, balance, disconnect } = useWallet();
  const [showPicker, setShowPicker] = useState(false);

  if (status === 'connected') {
    return (
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-3 gap-y-1">
        <span className="mono text-xs text-secondary hidden sm:block">
          {balance} USDC
        </span>
        <div className="flex min-w-0 max-w-full items-center gap-2 border border-border rounded-full px-3 py-1.5">
          <span
            className="w-2 h-2 rounded-full bg-success inline-block shrink-0"
            aria-hidden="true"
          />
          <span
            className="mono text-xs font-medium min-w-0 truncate"
            title={address}
            aria-label={`Connected account ${address}`}
          >
            {truncate(address)}
          </span>
          <button
            type="button"
            onClick={disconnect}
            aria-label="Disconnect wallet"
            title="Disconnect wallet"
            className="text-secondary hover:text-error text-sm leading-none ml-1 shrink-0 inline-flex min-h-8 min-w-8 items-center justify-center -my-1 -mr-1 rounded-full transition-colors"
          >
            ×
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowPicker(true)}
        className="btn-primary max-w-full whitespace-normal"
      >
        Connect Wallet
      </button>
      {showPicker && <WalletPickerModal onClose={() => setShowPicker(false)} />}
    </>
  );
}
