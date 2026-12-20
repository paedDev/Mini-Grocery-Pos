import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Calculator,
  Download,
  Printer,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import type {
  Product,
  ReceiptData,
  ReconciliationRecord,
  Sale,
  TabKey,
  WalletLedgerEntry,
  WalletSummary,
} from '../types';
import { api } from '../lib/api';
import {
  formatDateTime,
  formatPHP,
  formatQty,
  localTodayISO,
  roundMoney,
} from '../lib/format';
import { playSuccessChime } from '../lib/sound';

interface DashboardPageProps {
  wallets: WalletSummary;
  onRefreshGlobal: () => void;
  onOpenReceipt: (receipt: ReceiptData) => void;
  onNavigate: (tab: TabKey) => void;
}

export function DashboardPage({
  wallets,
  onRefreshGlobal,
  onOpenReceipt,
  onNavigate,
}: DashboardPageProps) {
  const today = localTodayISO();
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [subTab, setSubTab] = useState<'overview' | 'sales' | 'wallet_ledger'>('overview');

  const [report, setReport] = useState<Awaited<ReturnType<typeof api.getReportSummary>> | null>(
    null
  );
  const [sales, setSales] = useState<Sale[]>([]);
  const [walletLedger, setWalletLedger] = useState<WalletLedgerEntry[]>([]);
  const [ledgerWalletFilter, setLedgerWalletFilter] = useState<string>('all');
  const [reconciliations, setReconciliations] = useState<ReconciliationRecord[]>([]);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Wallet Adjust Modal (Opening Float / Top-Up / Cash Drop)
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjWallet, setAdjWallet] = useState<'cash_drawer' | 'gcash_wallet'>('cash_drawer');
  const [adjMode, setAdjMode] = useState<'set' | 'add' | 'subtract'>('set');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjNote, setAdjNote] = useState('');
  const [adjSaving, setAdjSaving] = useState(false);

  // Wallet Replenishment / Transfer Modal
  const [transferOpen, setTransferOpen] = useState(false);
  const [trDirection, setTrDirection] = useState<'cash_to_gcash' | 'gcash_to_cash'>(
    'cash_to_gcash'
  );
  const [trAmount, setTrAmount] = useState('');
  const [trFee, setTrFee] = useState('0');
  const [trNote, setTrNote] = useState('');
  const [trSaving, setTrSaving] = useState(false);

  // End-of-Day Reconciliation Modal
  const [recOpen, setRecOpen] = useState(false);
  const [recCash, setRecCash] = useState('');
  const [recGcash, setRecGcash] = useState('');
  const [recSync, setRecSync] = useState(true);
  const [recNote, setRecNote] = useState('');
  const [recSaving, setRecSaving] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [repRes, salesRes, wlRes, recRes] = await Promise.all([
        api.getReportSummary(fromDate, toDate),
        api.getSales({ from: fromDate, to: toDate, limit: 200 }),
        api.getWalletLedger({
          wallet_type: ledgerWalletFilter === 'all' ? undefined : ledgerWalletFilter,
          limit: 120,
        }),
        api.getReconciliations(),
      ]);
      setReport(repRes);
      setSales(salesRes.sales);
      setWalletLedger(wlRes.ledger);
      setReconciliations(recRes.reconciliations);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to load summary',
      });
    }
  }, [fromDate, toDate, ledgerWalletFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  function setQuickRange(daysBack: number) {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - daysBack);
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    setFromDate(fmt(start));
    setToDate(fmt(end));
  }

  async function handleAdjustSubmit(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(adjAmount);
    if (!Number.isFinite(amt) || (adjMode !== 'set' && amt <= 0)) return;
    setAdjSaving(true);
    try {
      await api.adjustWallet({
        wallet_type: adjWallet,
        mode: adjMode,
        amount: amt,
        ref_type:
          adjMode === 'set'
            ? 'opening_balance'
            : adjMode === 'add'
              ? 'top_up'
              : 'withdrawal',
        note: adjNote.trim() || undefined,
      });
      playSuccessChime();
      setAdjustOpen(false);
      setNotice({ type: 'ok', text: 'Wallet balance updated!' });
      await loadAll();
      onRefreshGlobal();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Adjustment failed',
      });
    } finally {
      setAdjSaving(false);
    }
  }

  async function handleTransferSubmit(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(trAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    setTrSaving(true);
    try {
      await api.transferWallet({
        direction: trDirection,
        amount: amt,
        transfer_fee: Number(trFee) || 0,
        note: trNote.trim() || undefined,
      });
      playSuccessChime();
      setTransferOpen(false);
      setNotice({ type: 'ok', text: 'Wallet replenishment transfer recorded!' });
      await loadAll();
      onRefreshGlobal();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Transfer failed',
      });
    } finally {
      setTrSaving(false);
    }
  }

  async function handleReconcileSubmit(e: React.FormEvent) {
    e.preventDefault();
    const countedCash = Number(recCash);
    const countedGcash = Number(recGcash);
    if (!Number.isFinite(countedCash) || !Number.isFinite(countedGcash)) return;
    setRecSaving(true);
    try {
      await api.reconcileWallets({
        counted_cash: countedCash,
        counted_gcash: countedGcash,
        sync_balances: recSync,
        note: recNote.trim() || 'End-of-day shift count',
      });
      playSuccessChime();
      setRecOpen(false);
      setNotice({ type: 'ok', text: 'End-of-day count saved!' });
      await loadAll();
      onRefreshGlobal();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Reconciliation failed',
      });
    } finally {
      setRecSaving(false);
    }
  }

  async function handlePrintSale(saleId: number) {
    try {
      const res = await api.getSaleById(saleId);
      onOpenReceipt({ kind: 'sale', sale: res.sale, items: res.items });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not load receipt',
      });
    }
  }

  async function handleVoidSale(sale: Sale) {
    if (
      !window.confirm(
        `Void receipt ${sale.receipt_no} (${formatPHP(sale.total_amount)})? This restores item stock, reverses wallet money, and reverses any Utang charge.`
      )
    ) {
      return;
    }
    try {
      await api.voidSale(sale.id, 'Voided from Daily Summary');
      setNotice({ type: 'ok', text: `Voided sale ${sale.receipt_no}` });
      await loadAll();
      onRefreshGlobal();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to void sale',
      });
    }
  }

  const cashVarPreview = roundMoney((Number(recCash) || 0) - wallets.cash_drawer);
  const gcashVarPreview = roundMoney((Number(recGcash) || 0) - wallets.gcash_wallet);

  return (
    <div className="space-y-4">
      {/* Date Filter & Export Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setQuickRange(0)}
            className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
              fromDate === today && toDate === today
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setQuickRange(6)}
            className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200"
          >
            Last 7 Days
          </button>
          <button
            type="button"
            onClick={() => setQuickRange(29)}
            className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200"
          >
            Last 30 Days
          </button>
          <div className="flex items-center gap-1.5 text-xs">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="rounded-xl border border-slate-300 px-2.5 py-1.5 font-medium"
            />
            <span className="text-slate-400">to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="rounded-xl border border-slate-300 px-2.5 py-1.5 font-medium"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => api.downloadSalesCsv(fromDate, toDate)}
            className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Sales CSV</span>
          </button>
          <button
            type="button"
            onClick={() => api.downloadInventoryCsv()}
            className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Inventory CSV</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between rounded-xl px-4 py-2.5 text-sm font-medium ${
            notice.type === 'ok'
              ? 'border border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Store Money & Reconciliation Action Panel */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-5">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                <Wallet className="h-4 w-4" />
                <span>Expected Cash Drawer</span>
              </div>
              <div className="mt-0.5 text-2xl font-extrabold text-slate-900">
                {formatPHP(wallets.cash_drawer)}
              </div>
            </div>
            <div className="h-10 w-px bg-slate-200 hidden sm:block" />
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold text-blue-700">
                <Smartphone className="h-4 w-4" />
                <span>Expected GCash Wallet</span>
              </div>
              <div className="mt-0.5 text-2xl font-extrabold text-slate-900">
                {formatPHP(wallets.gcash_wallet)}
              </div>
            </div>
            <div className="h-10 w-px bg-slate-200 hidden sm:block" />
            <div>
              <div className="text-xs font-bold text-slate-500">
                Total Combined Money
              </div>
              <div className="mt-0.5 text-2xl font-extrabold text-slate-800">
                {formatPHP(wallets.combined_total)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setAdjWallet('cash_drawer');
                setAdjMode('set');
                setAdjAmount(String(wallets.cash_drawer));
                setAdjNote('');
                setAdjustOpen(true);
              }}
              className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span>Float / Adjust</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTrDirection('cash_to_gcash');
                setTrAmount('');
                setTrFee('0');
                setTrNote('');
                setTransferOpen(true);
              }}
              className="flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-800 hover:bg-blue-100"
            >
              <ArrowLeftRight className="h-4 w-4" />
              <span>Replenish Cash ↔ GCash</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setRecCash(String(wallets.cash_drawer));
                setRecGcash(String(wallets.gcash_wallet));
                setRecSync(true);
                setRecNote('');
                setRecOpen(true);
              }}
              className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-slate-800"
            >
              <Calculator className="h-4 w-4" />
              <span>End-of-Day Count</span>
            </button>
          </div>
        </div>
      </div>

      {/* Profit & Performance Cards */}
      {report && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-emerald-300 bg-emerald-600 p-4 text-white shadow-sm">
            <div className="flex items-center justify-between text-xs font-bold text-emerald-100">
              <span>Total Combined Profit</span>
              <TrendingUp className="h-4 w-4" />
            </div>
            <div className="mt-1 text-2xl font-extrabold">
              {formatPHP(report.combinedProfit)}
            </div>
            <div className="mt-1 text-xs text-emerald-100">
              Grocery {formatPHP(report.grocery.grossProfit)} + GCash Fees{' '}
              {formatPHP(report.gcash.feeProfit)}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="text-xs font-bold text-slate-500">
              Grocery Sales ({report.grocery.txCount} tx)
            </div>
            <div className="mt-1 text-2xl font-extrabold text-slate-900">
              {formatPHP(report.grocery.totalSales)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Cash {formatPHP(report.grocery.cashSales)} • GCash{' '}
              {formatPHP(report.grocery.gcashSales)} • Utang{' '}
              {formatPHP(report.grocery.utangSales)}
            </div>
          </div>

          <div className="rounded-2xl border border-blue-200 bg-white p-4 shadow-2xs">
            <div className="text-xs font-bold text-blue-700">
              GCash, Load &amp; Bills ({report.gcash.txCount} tx)
            </div>
            <div className="mt-1 text-2xl font-extrabold text-blue-900">
              {formatPHP(
                report.gcash.cashInVolume +
                  report.gcash.cashOutVolume +
                  (report.gcash.eloadVolume ?? 0) +
                  (report.gcash.billsVolume ?? 0)
              )}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              In {formatPHP(report.gcash.cashInVolume)} • Out{' '}
              {formatPHP(report.gcash.cashOutVolume)}
              {(report.gcash.eloadVolume ?? 0) > 0 &&
                ` • Load ${formatPHP(report.gcash.eloadVolume)}`}
              {(report.gcash.billsVolume ?? 0) > 0 &&
                ` • Bills ${formatPHP(report.gcash.billsVolume)}`}
            </div>
          </div>

          <div className="rounded-2xl border border-violet-200 bg-white p-4 shadow-2xs">
            <div className="text-xs font-bold text-violet-700">
              Utang Activity
            </div>
            <div className="mt-1 text-2xl font-extrabold text-violet-900">
              {formatPHP(report.utang.totalUnpaid)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Charged {formatPHP(report.utang.chargedInPeriod)} • Collected{' '}
              {formatPHP(report.utang.collectedInPeriod)}
            </div>
          </div>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200">
        {(
          [
            { id: 'overview', label: 'Overview & Reconciliations' },
            { id: 'sales', label: `Grocery Sales (${sales.length})` },
            { id: 'wallet_ledger', label: 'Money Ledger (Cash & GCash)' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`border-b-2 px-4 py-2.5 text-sm font-bold transition ${
              subTab === t.id
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* SUBTAB 1: Overview */}
      {subTab === 'overview' && report && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Top Selling Items */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <h3 className="text-sm font-bold text-slate-900">
              Top Selling Items
            </h3>
            {report.topItems.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">
                No grocery sales in this date range.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-slate-100">
                {report.topItems.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between py-2 text-xs"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="truncate font-bold text-slate-800">
                        {item.product_name}
                      </div>
                      <div className="text-slate-400">
                        Sold: {formatQty(item.total_qty, item.unit)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-bold text-slate-900">
                        {formatPHP(item.total_revenue)}
                      </div>
                      <div className="text-emerald-700">
                        +{formatPHP(item.total_profit)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Low Stock Alerts */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <AlertTriangle className="h-4 w-4 text-amber-500" />
                <span>Low Stock Alerts ({report.lowStockProducts.length})</span>
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="text-xs font-bold text-emerald-700 hover:underline"
              >
                Restock →
              </button>
            </div>
            {report.lowStockProducts.length === 0 ? (
              <p className="py-8 text-center text-xs text-emerald-700">
                All items have healthy stock levels!
              </p>
            ) : (
              <div className="mt-3 max-h-72 divide-y divide-slate-100 overflow-y-auto">
                {report.lowStockProducts.map((p: Product) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between py-2 text-xs"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="truncate font-semibold text-slate-800">
                        {p.name}
                      </div>
                      <div className="text-slate-400">{p.category}</div>
                    </div>
                    <span
                      className={`shrink-0 rounded-lg px-2 py-0.5 font-bold ${
                        p.stock_qty <= 0
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {formatQty(p.stock_qty, p.unit)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* End-of-Day Reconciliations */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <h3 className="text-sm font-bold text-slate-900">
              Recent End-of-Day Counts
            </h3>
            {reconciliations.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">
                No closing counts recorded yet. Click &ldquo;End-of-Day Count&rdquo; above at closing time.
              </p>
            ) : (
              <div className="mt-3 max-h-72 divide-y divide-slate-100 overflow-y-auto">
                {reconciliations.map((r) => (
                  <div key={r.id} className="py-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-800">
                        {formatDateTime(r.created_at)}
                      </span>
                      {r.synced_balances === 1 && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                          Synced
                        </span>
                      )}
                    </div>
                    <div className="mt-1 grid grid-cols-2 gap-2">
                      <div>
                        Cash: {formatPHP(r.counted_cash)}{' '}
                        <span
                          className={
                            r.cash_variance === 0
                              ? 'text-emerald-700'
                              : r.cash_variance < 0
                                ? 'font-bold text-rose-600'
                                : 'font-bold text-blue-700'
                          }
                        >
                          ({r.cash_variance >= 0 ? '+' : ''}
                          {formatPHP(r.cash_variance)})
                        </span>
                      </div>
                      <div>
                        GCash: {formatPHP(r.counted_gcash)}{' '}
                        <span
                          className={
                            r.gcash_variance === 0
                              ? 'text-emerald-700'
                              : r.gcash_variance < 0
                                ? 'font-bold text-rose-600'
                                : 'font-bold text-blue-700'
                          }
                        >
                          ({r.gcash_variance >= 0 ? '+' : ''}
                          {formatPHP(r.gcash_variance)})
                        </span>
                      </div>
                    </div>
                    {r.note && (
                      <div className="mt-0.5 text-slate-400">{r.note}</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: Sales History */}
      {subTab === 'sales' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
          {sales.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-400">
              No grocery sales in this date range.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Receipt #</th>
                    <th className="px-4 py-3">Date / Time</th>
                    <th className="px-4 py-3">Payment</th>
                    <th className="px-4 py-3">Total</th>
                    <th className="px-4 py-3">Profit</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sales.map((s) => (
                    <tr
                      key={s.id}
                      className={s.status === 'voided' ? 'bg-slate-50 opacity-55' : ''}
                    >
                      <td className="px-4 py-3 font-mono text-xs font-bold text-slate-800">
                        {s.receipt_no}
                        {s.status === 'voided' && (
                          <span className="ml-2 rounded bg-rose-100 px-1.5 py-0.5 font-sans text-[10px] text-rose-700">
                            VOIDED
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {formatDateTime(s.created_at)}
                        {s.customer_name && (
                          <div className="text-violet-700">{s.customer_name}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs font-bold uppercase text-slate-700">
                        {s.payment_method}
                      </td>
                      <td className="px-4 py-3 font-extrabold text-slate-900">
                        {formatPHP(s.total_amount)}
                      </td>
                      <td className="px-4 py-3 text-xs font-bold text-emerald-700">
                        {formatPHP(s.gross_profit)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handlePrintSale(s.id)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            title="View / Print Receipt"
                          >
                            <Printer className="h-4 w-4" />
                          </button>
                          {s.status === 'completed' && (
                            <button
                              type="button"
                              onClick={() => handleVoidSale(s)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="Void sale"
                            >
                              <RotateCcw className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: Wallet Ledger */}
      {subTab === 'wallet_ledger' && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <span className="text-sm font-bold text-slate-800">
              Latest Cash &amp; GCash Movements
            </span>
            <select
              value={ledgerWalletFilter}
              onChange={(e) => setLedgerWalletFilter(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold"
            >
              <option value="all">Both Wallets</option>
              <option value="cash_drawer">Cash Drawer Only</option>
              <option value="gcash_wallet">GCash Wallet Only</option>
            </select>
          </div>
          <div className="divide-y divide-slate-100 px-4">
            {walletLedger.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-400">
                No wallet movements recorded yet.
              </div>
            ) : (
              walletLedger.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between py-3 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-md px-2 py-0.5 font-bold ${
                          entry.wallet_type === 'cash_drawer'
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-blue-50 text-blue-800'
                        }`}
                      >
                        {entry.wallet_type === 'cash_drawer' ? 'Cash' : 'GCash'}
                      </span>
                      <span className="font-semibold text-slate-800">
                        {entry.note || entry.ref_type}
                      </span>
                    </div>
                    <div className="mt-0.5 text-slate-400">
                      {formatDateTime(entry.created_at)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div
                      className={`text-sm font-extrabold ${
                        entry.delta >= 0 ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {entry.delta >= 0 ? '+' : ''}
                      {formatPHP(entry.delta)}
                    </div>
                    <div className="text-slate-400">
                      Bal: {formatPHP(entry.balance_after)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Modal: Opening Float / Adjust Wallet */}
      {adjustOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">
                Opening Float / Adjust Money
              </h2>
              <button
                type="button"
                onClick={() => setAdjustOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleAdjustSubmit} className="space-y-3.5 p-5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAdjWallet('cash_drawer');
                    if (adjMode === 'set') setAdjAmount(String(wallets.cash_drawer));
                  }}
                  className={`rounded-xl border py-2.5 text-xs font-bold ${
                    adjWallet === 'cash_drawer'
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  Cash Drawer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdjWallet('gcash_wallet');
                    if (adjMode === 'set') setAdjAmount(String(wallets.gcash_wallet));
                  }}
                  className={`rounded-xl border py-2.5 text-xs font-bold ${
                    adjWallet === 'gcash_wallet'
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  GCash Wallet
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'set', label: 'Set Exact' },
                    { id: 'add', label: '+ Top Up' },
                    { id: 'subtract', label: '- Withdraw' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setAdjMode(m.id)}
                    className={`rounded-xl border py-2 text-xs font-bold ${
                      adjMode === m.id
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Amount (₱)
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  autoFocus
                  value={adjAmount}
                  onChange={(e) => setAdjAmount(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-lg font-extrabold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Note (Optional)
                </label>
                <input
                  type="text"
                  value={adjNote}
                  onChange={(e) => setAdjNote(e.target.value)}
                  placeholder="e.g. Morning opening cash, Owner cash drop"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdjustOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={adjSaving}
                  className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {adjSaving ? 'Saving...' : 'Save Adjustment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Replenish Cash <-> GCash */}
      {transferOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">
                Replenish / Transfer Between Wallets
              </h2>
              <button
                type="button"
                onClick={() => setTransferOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleTransferSubmit} className="space-y-3.5 p-5">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTrDirection('cash_to_gcash')}
                  className={`rounded-xl border p-2.5 text-xs font-bold ${
                    trDirection === 'cash_to_gcash'
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  Cash → GCash Top-Up
                </button>
                <button
                  type="button"
                  onClick={() => setTrDirection('gcash_to_cash')}
                  className={`rounded-xl border p-2.5 text-xs font-bold ${
                    trDirection === 'gcash_to_cash'
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  GCash → Cash Withdraw
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Transfer Amount (₱)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    autoFocus
                    value={trAmount}
                    onChange={(e) => setTrAmount(e.target.value)}
                    placeholder="e.g. 5000"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-base font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Bank/Agent Fee (₱)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={trFee}
                    onChange={(e) => setTrFee(e.target.value)}
                    placeholder="0"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-base font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Note (Optional)
                </label>
                <input
                  type="text"
                  value={trNote}
                  onChange={(e) => setTrNote(e.target.value)}
                  placeholder="e.g. 7-Eleven cash-in, BDO InstaPay"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTransferOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={trSaving}
                  className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {trSaving ? 'Saving...' : 'Confirm Transfer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: End-of-Day Reconciliation Count */}
      {recOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  End-of-Day Cash &amp; GCash Count
                </h2>
                <p className="text-xs text-slate-500">
                  Enter the actual money you counted to check for shortage/overage.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRecOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleReconcileSubmit} className="space-y-3.5 p-5">
              <div>
                <div className="mb-1 flex justify-between text-xs font-semibold text-slate-600">
                  <span>Actual Physical Cash Counted (₱)</span>
                  <span>Expected: {formatPHP(wallets.cash_drawer)}</span>
                </div>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={recCash}
                  onChange={(e) => setRecCash(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-lg font-extrabold"
                />
                <div
                  className={`mt-1 text-xs font-bold ${
                    cashVarPreview === 0
                      ? 'text-emerald-700'
                      : cashVarPreview < 0
                        ? 'text-rose-600'
                        : 'text-blue-700'
                  }`}
                >
                  {cashVarPreview === 0
                    ? 'Exact match!'
                    : cashVarPreview < 0
                      ? `Short by ${formatPHP(Math.abs(cashVarPreview))}`
                      : `Over by ${formatPHP(cashVarPreview)}`}
                </div>
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs font-semibold text-slate-600">
                  <span>Actual GCash App Balance (₱)</span>
                  <span>Expected: {formatPHP(wallets.gcash_wallet)}</span>
                </div>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={recGcash}
                  onChange={(e) => setRecGcash(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-lg font-extrabold"
                />
                <div
                  className={`mt-1 text-xs font-bold ${
                    gcashVarPreview === 0
                      ? 'text-emerald-700'
                      : gcashVarPreview < 0
                        ? 'text-rose-600'
                        : 'text-blue-700'
                  }`}
                >
                  {gcashVarPreview === 0
                    ? 'Exact match!'
                    : gcashVarPreview < 0
                      ? `Short by ${formatPHP(Math.abs(gcashVarPreview))}`
                      : `Over by ${formatPHP(gcashVarPreview)}`}
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-slate-50 p-3 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={recSync}
                  onChange={(e) => setRecSync(e.target.checked)}
                  className="h-4 w-4 accent-slate-900"
                />
                <span>Sync POS balances to match my counted amounts</span>
              </label>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Closing Note (Optional)
                </label>
                <input
                  type="text"
                  value={recNote}
                  onChange={(e) => setRecNote(e.target.value)}
                  placeholder="e.g. Evening closing shift"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRecOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={recSaving}
                  className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {recSaving ? 'Saving...' : 'Save Closing Count'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
