import { RefreshCw } from 'lucide-react';
import React, { useState } from 'react';
import { broadcastTaskSync } from './liveSync';
import { useAuth } from '../context/AuthContext';

export function RefreshPageButton() {
  const { refreshData } = useAuth();
  const [spinning, setSpinning] = useState(false);

  const handleRefresh = async () => {
    if (spinning) return;
    setSpinning(true);
    try {
      await refreshData();
      broadcastTaskSync();
      window.dispatchEvent(new CustomEvent('avl:manual-refresh'));
    } finally {
      window.setTimeout(() => setSpinning(false), 450);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleRefresh()}
      title="Refresh live data on this page (no browser reload needed)"
      aria-label="Refresh page data"
      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#dce3e9] bg-white px-3 text-[11.5px] font-semibold text-[#334656] shadow-sm transition hover:bg-[#f4f7f9] disabled:opacity-60"
    >
      <RefreshCw className={`h-3.5 w-3.5 text-[#4e6c87] ${spinning ? 'animate-spin' : ''}`} />
      <span className="hidden sm:inline">Refresh</span>
    </button>
  );
}
