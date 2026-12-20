import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  Plus,
  Save,
  Smartphone,
  Store,
  Trash2,
  Wifi,
  Upload,
  RotateCcw,
} from 'lucide-react';
import type { GcashBracket, StoreSettings } from '../types';
import {
  api,
  isForceOfflineEnabled,
  setForceOfflineEnabled,
  type StorageMode,
} from '../lib/api';
import { formatPHP, roundMoney } from '../lib/format';

interface SettingsPageProps {
  onRefreshGlobal: () => void;
}

export function SettingsPage({ onRefreshGlobal }: SettingsPageProps) {
  const [form, setForm] = useState<StoreSettings>({
    store_name: '',
    store_address: '',
    store_phone: '',
    receipt_width: '58mm',
    receipt_footer: '',
    auto_open_receipt: 'true',
    gcash_overflow_rate_percent: '2',
    eload_default_fee: '3',
    bills_default_fee: '20',
    low_stock_default_threshold: '5',
  });
  const [network, setNetwork] = useState<{
    port: number;
    localhost: string;
    lanUrls: string[];
  }>({ port: 3001, localhost: 'http://localhost:3001', lanUrls: [] });
  const [dbPath, setDbPath] = useState('');
  const [storageMode, setStorageMode] = useState<StorageMode>('offline_browser');
  const [forceOffline, setForceOffline] = useState(isForceOfflineEnabled());

  const [brackets, setBrackets] = useState<GcashBracket[]>([]);
  const [overflowRate, setOverflowRate] = useState('2');
  const [testAmount, setTestAmount] = useState('1000');

  const [savingStore, setSavingStore] = useState(false);
  const [savingBrackets, setSavingBrackets] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const mode = await api.getStorageMode();
      setStorageMode(mode);
      const [sRes, bRes] = await Promise.all([
        api.getSettings(),
        api.getGcashBrackets(),
      ]);
      setForm(sRes.settings);
      setNetwork(sRes.network);
      setDbPath(sRes.databasePath);
      setBrackets(bRes.brackets);
      setOverflowRate(String(bRes.overflow_rate_percent));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load settings');
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleSaveStore(e: React.FormEvent) {
    e.preventDefault();
    setSavingStore(true);
    setError(null);
    setMessage(null);
    try {
      await api.updateSettings(form);
      setMessage('Store profile and receipt settings saved!');
      onRefreshGlobal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save settings');
    } finally {
      setSavingStore(false);
    }
  }

  function updateBracket(
    index: number,
    field: 'min_amount' | 'max_amount' | 'fee',
    value: string
  ) {
    setBrackets((prev) =>
      prev.map((b, i) =>
        i === index ? { ...b, [field]: Number(value) || 0 } : b
      )
    );
  }

  function addBracketRow() {
    const last = brackets[brackets.length - 1];
    const nextMin = last ? roundMoney(last.max_amount + 0.01) : 1;
    const nextMax = last ? roundMoney(last.max_amount + 1000) : 500;
    const nextFee = last ? roundMoney(last.fee + 10) : 10;
    setBrackets((prev) => [
      ...prev,
      { min_amount: nextMin, max_amount: nextMax, fee: nextFee },
    ]);
  }

  function removeBracketRow(index: number) {
    setBrackets((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSaveBrackets(e: React.FormEvent) {
    e.preventDefault();
    setSavingBrackets(true);
    setError(null);
    setMessage(null);
    try {
      const res = await api.saveGcashBrackets(
        brackets,
        Number(overflowRate) || 2
      );
      setBrackets(res.brackets);
      setMessage('GCash fee brackets updated!');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not save fee brackets'
      );
    } finally {
      setSavingBrackets(false);
    }
  }

  const testFeePreview = useMemo(() => {
    const amt = roundMoney(Number(testAmount) || 0);
    if (amt <= 0) return 0;
    for (const b of brackets) {
      if (amt >= b.min_amount && amt <= b.max_amount) return b.fee;
    }
    const pct = Number(overflowRate) || 2;
    return roundMoney(Math.ceil((amt * pct) / 100));
  }, [testAmount, brackets, overflowRate]);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {message && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-900">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          <span>{message}</span>
        </div>
      )}
      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700">
          {error}
        </div>
      )}

      {/* Store Info & Receipt Preferences */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="mb-4 flex items-center gap-2">
          <Store className="h-5 w-5 text-emerald-600" />
          <h3 className="text-base font-bold text-slate-900">
            Store Profile &amp; Thermal Receipt Settings
          </h3>
        </div>
        <form onSubmit={handleSaveStore} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Store Name
              </label>
              <input
                type="text"
                value={form.store_name}
                onChange={(e) =>
                  setForm({ ...form, store_name: e.target.value })
                }
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-semibold"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Store Phone / GCash Number
              </label>
              <input
                type="text"
                value={form.store_phone}
                onChange={(e) =>
                  setForm({ ...form, store_phone: e.target.value })
                }
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Store Address
              </label>
              <input
                type="text"
                value={form.store_address}
                onChange={(e) =>
                  setForm({ ...form, store_address: e.target.value })
                }
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Receipt Footer Message
              </label>
              <input
                type="text"
                value={form.receipt_footer}
                onChange={(e) =>
                  setForm({ ...form, receipt_footer: e.target.value })
                }
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Default E-Load Markup / Fee (₱)
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={form.eload_default_fee ?? '3'}
                onChange={(e) =>
                  setForm({ ...form, eload_default_fee: e.target.value })
                }
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-semibold"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Default Bills Payment Convenience Fee (₱)
              </label>
              <input
                type="number"
                step="1"
                min="0"
                value={form.bills_default_fee ?? '20'}
                onChange={(e) =>
                  setForm({ ...form, bills_default_fee: e.target.value })
                }
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-semibold"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Thermal Receipt Width
              </label>
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-bold">
                {(['58mm', '80mm'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setForm({ ...form, receipt_width: w })}
                    className={`rounded-lg px-3.5 py-1.5 ${
                      form.receipt_width === w
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600'
                    }`}
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 pt-4 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={form.auto_open_receipt === 'true'}
                onChange={(e) =>
                  setForm({
                    ...form,
                    auto_open_receipt: e.target.checked ? 'true' : 'false',
                  })
                }
                className="h-4 w-4 accent-emerald-600"
              />
              <span>Auto-pop up print slip after every Sale, GCash, or Utang payment</span>
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingStore}
              className="flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              <span>{savingStore ? 'Saving...' : 'Save Store Settings'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* GCash Fee Brackets Editor */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-blue-600" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                GCash Service Fee Brackets (Cash In &amp; Cash Out)
              </h3>
              <p className="text-xs text-slate-500">
                Shared automatically across Cash In and Cash Out. You can still override fees per transaction.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={addBracketRow}
            className="flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-100"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Tier</span>
          </button>
        </div>

        <form onSubmit={handleSaveBrackets} className="space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Min Amount (₱)</th>
                  <th className="px-3 py-2">Max Amount (₱)</th>
                  <th className="px-3 py-2">Service Fee (₱)</th>
                  <th className="px-3 py-2 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {brackets.map((b, idx) => (
                  <tr key={idx}>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={b.min_amount}
                        onChange={(e) =>
                          updateBracket(idx, 'min_amount', e.target.value)
                        }
                        className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 font-semibold"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={b.max_amount}
                        onChange={(e) =>
                          updateBracket(idx, 'max_amount', e.target.value)
                        }
                        className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 font-semibold"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={b.fee}
                        onChange={(e) =>
                          updateBracket(idx, 'fee', e.target.value)
                        }
                        className="w-24 rounded-lg border border-blue-300 px-2.5 py-1.5 font-extrabold text-blue-900"
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => removeBracketRow(idx)}
                        disabled={brackets.length <= 1}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-slate-50 p-3.5">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Above Highest Tier (% Rate)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={overflowRate}
                  onChange={(e) => setOverflowRate(e.target.value)}
                  className="w-24 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold"
                />
              </div>
              <div className="border-l border-slate-200 pl-4">
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Test Amount (₱)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    value={testAmount}
                    onChange={(e) => setTestAmount(e.target.value)}
                    className="w-28 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold"
                  />
                  <span className="text-xs font-bold text-blue-800">
                    → Fee: {formatPHP(testFeePreview)}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingBrackets}
              className="flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              <span>{savingBrackets ? 'Saving...' : 'Save Fee Brackets'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Offline Backup & Store Wi-Fi Access */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center gap-2">
            <Database className="h-5 w-5 text-emerald-600" />
            <h3 className="text-base font-bold text-slate-900">
              Offline Storage, Backup &amp; Reset
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Save a full backup of your store (products, photos, sales, GCash, Utang, and balances) or restore on another phone/PC anytime.
          </p>
          <div className="mt-3 rounded-xl bg-slate-50 p-2.5 font-mono text-[11px] text-slate-700 break-all">
            Mode:{' '}
            <strong>
              {storageMode === 'offline_browser'
                ? 'On-Device Offline (No Server Needed)'
                : 'PC Local Server (SQLite)'}
            </strong>
            <div className="mt-0.5 text-slate-500">{dbPath}</div>
          </div>

          <label className="mt-3 flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={forceOffline}
              onChange={(e) => {
                const next = e.target.checked;
                setForceOffline(next);
                setForceOfflineEnabled(next);
                window.location.reload();
              }}
              className="h-4 w-4 accent-emerald-600"
            />
            <span>Always use On-Device Offline Storage (no PC server required)</span>
          </label>

          <div className="mt-4 flex flex-wrap gap-2">
            {storageMode === 'server' ? (
              <a
                href="/api/settings/backup/sqlite"
                className="flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
              >
                <Download className="h-4 w-4" />
                <span>Download .sqlite Backup</span>
              </a>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => api.downloadJsonBackup()}
                  className="flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800"
                >
                  <Download className="h-4 w-4" />
                  <span>Download Backup (.json)</span>
                </button>
                <label className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100">
                  <Upload className="h-4 w-4" />
                  <span>Restore Backup</span>
                  <input
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      if (
                        !window.confirm(
                          'Restore this backup? Current on-device data will be replaced.'
                        )
                      ) {
                        return;
                      }
                      try {
                        await api.restoreJsonBackup(file);
                        setMessage('Backup restored successfully!');
                        await loadAll();
                        onRefreshGlobal();
                      } catch (err) {
                        setError(
                          err instanceof Error
                            ? err.message
                            : 'Invalid backup file'
                        );
                      }
                    }}
                  />
                </label>
              </>
            )}

            <button
              type="button"
              onClick={() => api.downloadInventoryCsv()}
              className="flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-4 w-4" />
              <span>Inventory CSV</span>
            </button>

            <button
              type="button"
              onClick={async () => {
                if (
                  !window.confirm(
                    'Reset Cash Drawer & GCash Wallet to ₱0 and clear all test sales, GCash logs, and Utang balances? Your products & photos will be kept.'
                  )
                ) {
                  return;
                }
                try {
                  await api.resetTransactionsOnly();
                  setMessage(
                    'All transactions reset and wallets set to ₱0 (products kept)!'
                  );
                  onRefreshGlobal();
                } catch (err) {
                  setError(
                    err instanceof Error ? err.message : 'Reset failed'
                  );
                }
              }}
              className="flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Reset Transactions (Keep Products)</span>
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center gap-2">
            <Wifi className="h-5 w-5 text-blue-600" />
            <h3 className="text-base font-bold text-slate-900">
              Install on Phone / Tablet (Works 100% Offline)
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Open SariPOS once in Chrome (Android) or Safari (iPhone) and tap{' '}
            <strong>Add to Home Screen / Install App</strong>. After installing,
            it runs completely offline on your phone even with no PC and no internet!
          </p>
          <div className="mt-3 space-y-1.5">
            <div className="rounded-xl bg-slate-50 px-3 py-2 font-mono text-xs font-bold text-slate-800">
              Current URL: {network.localhost}
            </div>
            {network.lanUrls.length > 0 &&
              network.lanUrls.map((url) => (
                <div
                  key={url}
                  className="rounded-xl bg-blue-50 px-3 py-2 font-mono text-xs font-bold text-blue-900"
                >
                  Store Wi-Fi: {url}
                </div>
              ))}
          </div>
        </section>
      </div>
    </div>
  );
}
