import { useState, type ReactNode } from 'react';
import {
  ShoppingCart,
  Smartphone,
  Package,
  BookOpen,
  BarChart3,
  Settings,
  Wallet,
  AlertTriangle,
  Menu,
  X,
  Store,
} from 'lucide-react';
import type { TabKey, WalletSummary } from '../types';
import { formatPHP } from '../lib/format';

import type { StorageMode } from '../lib/api';

interface LayoutProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  storeName: string;
  wallets: WalletSummary;
  lowStockCount: number;
  storageMode: StorageMode;
  canInstallApp?: boolean;
  onInstallApp?: () => void;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  key: TabKey;
  label: string;
  hint: string;
  icon: typeof ShoppingCart;
  accent: string;
}> = [
  {
    key: 'pos',
    label: 'Cashier (POS)',
    hint: 'Sell items & scan',
    icon: ShoppingCart,
    accent: 'bg-emerald-600 text-white shadow-emerald-600/20',
  },
  {
    key: 'gcash',
    label: 'GCash, Load & Bills',
    hint: 'Cash In/Out, E-Load & Bills',
    icon: Smartphone,
    accent: 'bg-blue-600 text-white shadow-blue-600/20',
  },
  {
    key: 'inventory',
    label: 'Products & Stock',
    hint: 'Prices & low stock',
    icon: Package,
    accent: 'bg-amber-600 text-white shadow-amber-600/20',
  },
  {
    key: 'utang',
    label: 'Utang List',
    hint: 'Credits & payments',
    icon: BookOpen,
    accent: 'bg-violet-600 text-white shadow-violet-600/20',
  },
  {
    key: 'dashboard',
    label: 'Daily Summary',
    hint: 'Sales, profit & count',
    icon: BarChart3,
    accent: 'bg-slate-900 text-white shadow-slate-900/20',
  },
  {
    key: 'settings',
    label: 'Settings',
    hint: 'Store, fees & backup',
    icon: Settings,
    accent: 'bg-slate-800 text-white shadow-slate-800/20',
  },
];

export function Layout({
  activeTab,
  onSelectTab,
  storeName,
  wallets,
  lowStockCount,
  storageMode,
  canInstallApp,
  onInstallApp,
  children,
}: LayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const currentNav =
    NAV_ITEMS.find((item) => item.key === activeTab) ?? NAV_ITEMS[0];

  function handleSelect(tab: TabKey) {
    onSelectTab(tab);
    setMobileMenuOpen(false);
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white">
      {/* Store Identity */}
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm">
            <Store className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-extrabold text-slate-900">
              {storeName || 'SariPOS Mini Grocery'}
            </h1>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span>
                {storageMode === 'offline_browser'
                  ? 'On-Device Offline'
                  : 'PC Server Synced'}
              </span>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:hidden"
          aria-label="Close menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Main Navigation */}
      <nav className="flex-1 space-y-1.5 overflow-y-auto px-3 py-4">
        <div className="px-2 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Store Menu
        </div>
        {NAV_ITEMS.map(({ key, label, hint, icon: Icon, accent }) => {
          const active = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => handleSelect(key)}
              className={`group flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-left transition ${
                active
                  ? `${accent} shadow-md`
                  : 'text-slate-700 hover:bg-slate-100/90'
              }`}
            >
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${
                  active
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 text-slate-600 group-hover:bg-white'
                }`}
              >
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-bold leading-tight">
                    {label}
                  </span>
                  {key === 'inventory' && lowStockCount > 0 && (
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                        active
                          ? 'bg-white text-amber-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {lowStockCount}
                    </span>
                  )}
                </div>
                <div
                  className={`truncate text-xs ${
                    active ? 'text-white/85' : 'text-slate-400'
                  }`}
                >
                  {hint}
                </div>
              </div>
            </button>
          );
        })}
      </nav>

      {/* Live Money Summary Cards */}
      <div className="space-y-2 border-t border-slate-100 bg-slate-50/80 p-3.5">
        <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Store Money Now
        </div>

        <button
          type="button"
          onClick={() => handleSelect('dashboard')}
          className="flex w-full items-center justify-between rounded-2xl border border-emerald-200/80 bg-white px-3.5 py-2.5 text-left shadow-2xs transition hover:border-emerald-300"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Wallet className="h-4 w-4" />
            </div>
            <div>
              <div className="text-[11px] font-semibold text-slate-500">
                Cash Drawer
              </div>
              <div
                className={`text-sm font-extrabold ${
                  wallets.cash_drawer < 0 ? 'text-rose-600' : 'text-slate-900'
                }`}
              >
                {formatPHP(wallets.cash_drawer)}
              </div>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleSelect('gcash')}
          className="flex w-full items-center justify-between rounded-2xl border border-blue-200/80 bg-white px-3.5 py-2.5 text-left shadow-2xs transition hover:border-blue-300"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Smartphone className="h-4 w-4" />
            </div>
            <div>
              <div className="text-[11px] font-semibold text-slate-500">
                GCash Wallet
              </div>
              <div
                className={`text-sm font-extrabold ${
                  wallets.gcash_wallet < 0 ? 'text-rose-600' : 'text-slate-900'
                }`}
              >
                {formatPHP(wallets.gcash_wallet)}
              </div>
            </div>
          </div>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Fixed Left Sidebar */}
      <aside className="hidden w-68 shrink-0 border-r border-slate-200/90 lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile / Tablet Slide-over Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 h-full w-72 max-w-[85vw] shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Right Main Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Minimal Header */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-slate-200/80 bg-white/95 px-4 py-3 backdrop-blur-xs lg:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-extrabold tracking-tight text-slate-900">
                {currentNav.label}
              </h2>
              <p className="truncate text-xs text-slate-500">
                {currentNav.hint}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Compact wallet pills on mobile/tablet where sidebar is tucked away */}
            <div className="hidden items-center gap-2 sm:flex lg:hidden">
              <span className="rounded-xl bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800">
                Cash: {formatPHP(wallets.cash_drawer)}
              </span>
              <span className="rounded-xl bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-800">
                GCash: {formatPHP(wallets.gcash_wallet)}
              </span>
            </div>

            {canInstallApp && onInstallApp && (
              <button
                type="button"
                onClick={onInstallApp}
                className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
              >
                Install App
              </button>
            )}

            {lowStockCount > 0 && (
              <button
                type="button"
                onClick={() => handleSelect('inventory')}
                className="flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 transition hover:bg-amber-100"
              >
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <span>
                  {lowStockCount} Low Stock
                </span>
              </button>
            )}
          </div>
        </header>

        {/* Workspace Content */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 lg:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
