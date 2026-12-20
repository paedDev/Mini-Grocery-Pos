import { useCallback, useEffect, useState } from 'react';
import { Layout } from './components/Layout';
import { ReceiptModal } from './components/ReceiptModal';
import { PosPage } from './pages/PosPage';
import { GcashPage } from './pages/GcashPage';
import { InventoryPage } from './pages/InventoryPage';
import { UtangPage } from './pages/UtangPage';
import { DashboardPage } from './pages/DashboardPage';
import { SettingsPage } from './pages/SettingsPage';
import { api, type StorageMode } from './lib/api';
import type { ReceiptData, StoreSettings, TabKey, WalletSummary } from './types';

const DEFAULT_SETTINGS: StoreSettings = {
  store_name: 'SariPOS Mini Grocery',
  store_address: '',
  store_phone: '',
  receipt_width: '58mm',
  receipt_footer: 'Salamat po! Come again!',
  auto_open_receipt: 'true',
  gcash_overflow_rate_percent: '2',
  eload_default_fee: '3',
  bills_default_fee: '20',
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
  const [storageMode, setStorageMode] = useState<StorageMode>('offline_browser');
  const [installPrompt, setInstallPrompt] = useState<any>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  async function handleInstallApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    setInstallPrompt(null);
  }

  const refreshGlobal = useCallback(async () => {
    try {
      const mode = await api.getStorageMode();
      setStorageMode(mode);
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
      storageMode={storageMode}
      canInstallApp={Boolean(installPrompt)}
      onInstallApp={handleInstallApp}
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

      {activeTab === 'utang' && (
        <UtangPage
          settings={settings}
          onRefreshGlobal={refreshGlobal}
          onOpenReceipt={setActiveReceipt}
        />
      )}

      {activeTab === 'dashboard' && (
        <DashboardPage
          wallets={wallets}
          onRefreshGlobal={refreshGlobal}
          onOpenReceipt={setActiveReceipt}
          onNavigate={setActiveTab}
        />
      )}

      {activeTab === 'settings' && (
        <SettingsPage onRefreshGlobal={refreshGlobal} />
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
