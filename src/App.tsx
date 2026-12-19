import { useCallback, useEffect, useState } from 'react';
import { Layout } from './components/Layout';
import { ReceiptModal } from './components/ReceiptModal';
import { PosPage } from './pages/PosPage';
import { GcashPage } from './pages/GcashPage';
import { InventoryPage } from './pages/InventoryPage';
import { api } from './lib/api';
import type { ReceiptData, StoreSettings, TabKey, WalletSummary } from './types';

const DEFAULT_SETTINGS: StoreSettings = {
  store_name: 'SariPOS Mini Grocery',
  store_address: '',
  store_phone: '',
  receipt_width: '58mm',
  receipt_footer: 'Salamat po! Come again!',
  auto_open_receipt: 'false',
  gcash_overflow_rate_percent: '2',
  low_stock_default_threshold: '5',
};

const DEFAULT_WALLETS: WalletSummary = {
  cash_drawer: 0,
  gcash_wallet: 0,
  combined_total: 0,
  updated_at: { cash_drawer: '', gcash_wallet: '' },
};

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('pos');
  const [wallets, setWallets] = useState<WalletSummary>(DEFAULT_WALLETS);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_SETTINGS);
  const [lowStockCount, setLowStockCount] = useState(0);
  const [activeReceipt, setActiveReceipt] = useState<ReceiptData | null>(null);

  const refreshGlobal = useCallback(async () => {
    try {
      const [wRes, sRes, pRes] = await Promise.all([
        api.getWallets(),
        api.getSettings(),
        api.getProducts(),
      ]);
      setWallets(wRes.wallets);
      setSettings(sRes.settings);
      setLowStockCount(pRes.summary.lowStockCount);
    } catch {
      // Backend might be starting up in dev mode
    }
  }, []);

  useEffect(() => {
    refreshGlobal();
  }, [refreshGlobal]);

  return (
    <Layout
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      storeName={settings.store_name}
      wallets={wallets}
      lowStockCount={lowStockCount}
    >
      {activeTab === 'pos' && (
        <PosPage
          settings={settings}
          onRefreshGlobal={refreshGlobal}
          onOpenReceipt={setActiveReceipt}
        />
      )}

      {activeTab === 'gcash' && (
        <GcashPage
          wallets={wallets}
          settings={settings}
          onRefreshGlobal={refreshGlobal}
          onOpenReceipt={setActiveReceipt}
        />
      )}

      {activeTab === 'inventory' && (
        <InventoryPage onRefreshGlobal={refreshGlobal} />
      )}

      {(activeTab === 'utang' ||
        activeTab === 'dashboard' ||
        activeTab === 'settings') && (
        <div className="mx-auto max-w-xl rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <h2 className="text-lg font-bold capitalize text-slate-900">
            {activeTab} Module
          </h2>
          <p className="mt-2 text-sm text-slate-500">
            Backend API is already live — this screen will be completed in Commit 5.
          </p>
          <button
            type="button"
            onClick={() => setActiveTab('pos')}
            className="mt-4 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            Back to Cashier (POS)
          </button>
        </div>
      )}

      <ReceiptModal
        receipt={activeReceipt}
        settings={settings}
        onClose={() => setActiveReceipt(null)}
      />
    </Layout>
  );
}

export default App;
