import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  Pencil,
  Phone,
  Plus,
  Printer,
  Search,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import type { Customer, ReceiptData, StoreSettings, UtangEntry } from '../types';
import { api } from '../lib/api';
import { daysSince, formatDateTime, formatPHP, formatQty } from '../lib/format';
import { playSuccessChime } from '../lib/sound';

interface UtangPageProps {
  settings: StoreSettings;
  onRefreshGlobal: () => void;
  onOpenReceipt: (receipt: ReceiptData) => void;
}

export function UtangPage({
  settings,
  onRefreshGlobal,
  onOpenReceipt,
}: UtangPageProps) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [summary, setSummary] = useState({
    totalReceivable: 0,
    debtorsCount: 0,
    totalCustomers: 0,
    collectedToday: 0,
  });
  const [search, setSearch] = useState('');
  const [withBalanceOnly, setWithBalanceOnly] = useState(false);
  const [loading, setLoading] = useState(true);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [ledger, setLedger] = useState<UtangEntry[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  // Add / Edit Customer modal
  const [custModalOpen, setCustModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cLimit, setCLimit] = useState('');
  const [cOpening, setCOpening] = useState('');
  const [custSaving, setCustSaving] = useState(false);

  // Payment modal
  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'gcash'>('cash');
  const [payNote, setPayNote] = useState('');
  const [paySaving, setPaySaving] = useState(false);

  // Manual Charge modal
  const [chargeOpen, setChargeOpen] = useState(false);
  const [chargeAmount, setChargeAmount] = useState('');
  const [chargeNote, setChargeNote] = useState('');
  const [chargeSaving, setChargeSaving] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [lastPaymentReceipt, setLastPaymentReceipt] = useState<{
    customer: Customer;
    payment: UtangEntry;
    previousBalance: number;
  } | null>(null);

  const loadCustomers = useCallback(async () => {
    try {
      const res = await api.getCustomers({
        q: search.trim() || undefined,
        withBalanceOnly,
      });
      setCustomers(res.customers);
      setSummary(res.summary);
      if (selectedId === null && res.customers.length > 0) {
        setSelectedId(res.customers[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load customers');
    } finally {
      setLoading(false);
    }
  }, [search, withBalanceOnly, selectedId]);

  const loadLedger = useCallback(async (id: number) => {
    setLedgerLoading(true);
    try {
      const res = await api.getCustomerLedger(id);
      setSelectedCustomer(res.customer);
      setLedger(res.ledger);
    } catch {
      setSelectedCustomer(null);
      setLedger([]);
    } finally {
      setLedgerLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  useEffect(() => {
    if (selectedId !== null) {
      loadLedger(selectedId);
    } else {
      setSelectedCustomer(null);
      setLedger([]);
    }
  }, [selectedId, loadLedger]);

  function openNewCustomer() {
    setEditingCustomer(null);
    setCName('');
    setCPhone('');
    setCAddress('');
    setCLimit('');
    setCOpening('');
    setError(null);
    setCustModalOpen(true);
  }

  function openEditCustomer(c: Customer) {
    setEditingCustomer(c);
    setCName(c.name);
    setCPhone(c.phone || '');
    setCAddress(c.address_note || '');
    setCLimit(c.credit_limit !== null ? String(c.credit_limit) : '');
    setCOpening('');
    setError(null);
    setCustModalOpen(true);
  }

  async function handleSaveCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (!cName.trim()) return;
    setCustSaving(true);
    setError(null);
    try {
      if (editingCustomer) {
        const res = await api.updateCustomer(editingCustomer.id, {
          name: cName.trim(),
          phone: cPhone.trim(),
          address_note: cAddress.trim(),
          credit_limit: cLimit !== '' ? Number(cLimit) : null,
        });
        setSelectedCustomer(res.customer);
      } else {
        const res = await api.createCustomer({
          name: cName.trim(),
          phone: cPhone.trim(),
          address_note: cAddress.trim(),
          credit_limit: cLimit !== '' ? Number(cLimit) : null,
          opening_balance: Number(cOpening) || 0,
        });
        setSelectedId(res.customer.id);
      }
      setCustModalOpen(false);
      await loadCustomers();
      if (editingCustomer) await loadLedger(editingCustomer.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save customer');
    } finally {
      setCustSaving(false);
    }
  }

  function openPaymentModal() {
    if (!selectedCustomer) return;
    setPayAmount(
      selectedCustomer.current_balance > 0
        ? String(selectedCustomer.current_balance)
        : ''
    );
    setPayMethod('cash');
    setPayNote('');
    setError(null);
    setPayOpen(true);
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCustomer) return;
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;

    setPaySaving(true);
    setError(null);
    try {
      const res = await api.recordUtangPayment(selectedCustomer.id, {
        amount: amt,
        payment_method: payMethod,
        note: payNote.trim() || undefined,
      });
      playSuccessChime();
      setPayOpen(false);
      const receiptObj = {
        customer: res.customer,
        payment: res.payment,
        previousBalance: res.previous_balance,
      };
      setLastPaymentReceipt(receiptObj);

      if (settings.auto_open_receipt === 'true') {
        onOpenReceipt({
          kind: 'utang_payment',
          customer: res.customer,
          payment: res.payment,
          previousBalance: res.previous_balance,
        });
      }

      await Promise.all([loadCustomers(), loadLedger(selectedCustomer.id)]);
      onRefreshGlobal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record payment');
    } finally {
      setPaySaving(false);
    }
  }

  async function handleAddManualCharge(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCustomer) return;
    const amt = Number(chargeAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    setChargeSaving(true);
    setError(null);
    try {
      await api.addManualUtang(selectedCustomer.id, {
        amount: amt,
        note: chargeNote.trim() || 'Manual Utang entry',
      });
      setChargeOpen(false);
      setChargeAmount('');
      setChargeNote('');
      await Promise.all([loadCustomers(), loadLedger(selectedCustomer.id)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add Utang');
    } finally {
      setChargeSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-violet-200 bg-white p-4 shadow-2xs">
          <div className="text-xs font-semibold text-violet-700">
            Total Unpaid Utang
          </div>
          <div className="mt-1 text-2xl font-extrabold text-violet-900">
            {formatPHP(summary.totalReceivable)}
          </div>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-white p-4 shadow-2xs">
          <div className="text-xs font-semibold text-amber-700">
            Customers with Balance
          </div>
          <div className="mt-1 text-2xl font-extrabold text-amber-900">
            {summary.debtorsCount}{' '}
            <span className="text-sm font-medium text-slate-400">
              / {summary.totalCustomers} total
            </span>
          </div>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-2xs">
          <div className="text-xs font-semibold text-emerald-700">
            Utang Collected Today
          </div>
          <div className="mt-1 text-2xl font-extrabold text-emerald-700">
            {formatPHP(summary.collectedToday)}
          </div>
        </div>
      </div>

      {/* Payment Confirmation Banner */}
      {lastPaymentReceipt && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3">
          <div className="flex items-center gap-2.5 text-sm font-bold text-emerald-950">
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            <span>
              Recorded {formatPHP(lastPaymentReceipt.payment.amount)} payment from{' '}
              {lastPaymentReceipt.customer.name} • Remaining Balance:{' '}
              {formatPHP(lastPaymentReceipt.payment.balance_after)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onOpenReceipt({
                  kind: 'utang_payment',
                  customer: lastPaymentReceipt.customer,
                  payment: lastPaymentReceipt.payment,
                  previousBalance: lastPaymentReceipt.previousBalance,
                })
              }
              className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <Printer className="h-4 w-4" />
              <span>Print Receipt</span>
            </button>
            <button
              type="button"
              onClick={() => setLastPaymentReceipt(null)}
              className="rounded-lg p-1.5 text-emerald-700 hover:bg-emerald-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between rounded-xl bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* LEFT: Customer List */}
        <section className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xs lg:col-span-5">
          <div className="space-y-2.5 border-b border-slate-200 p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900">Customers</h3>
              <button
                type="button"
                onClick={openNewCustomer}
                className="flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-violet-700"
              >
                <UserPlus className="h-4 w-4" />
                <span>Add Customer</span>
              </button>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name or phone..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pr-3 pl-9 text-sm focus:border-violet-500 focus:bg-white focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setWithBalanceOnly((v) => !v)}
                className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-bold ${
                  withBalanceOnly
                    ? 'border-violet-600 bg-violet-600 text-white'
                    : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                Unpaid Only
              </button>
            </div>
          </div>

          <div className="max-h-[65vh] flex-1 divide-y divide-slate-100 overflow-y-auto">
            {loading ? (
              <div className="p-8 text-center text-sm text-slate-400">
                Loading customers...
              </div>
            ) : customers.length === 0 ? (
              <div className="p-10 text-center">
                <BookOpen className="mx-auto h-9 w-9 text-slate-300" />
                <p className="mt-2 text-sm font-semibold text-slate-600">
                  No customers yet
                </p>
                <p className="text-xs text-slate-400">
                  Add a suki customer here or during Checkout / GCash Cash In.
                </p>
              </div>
            ) : (
              customers.map((c) => {
                const active = selectedId === c.id;
                const overLimit =
                  c.credit_limit !== null &&
                  c.credit_limit > 0 &&
                  c.current_balance > c.credit_limit;
                const lastPayDays = daysSince(c.last_payment_at);
                const firstChargeDays = daysSince(c.first_charge_at);

                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedId(c.id)}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition ${
                      active
                        ? 'bg-violet-50/90 ring-1 ring-inset ring-violet-200'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-bold text-slate-900">
                        <span className="truncate">{c.name}</span>
                        {overLimit && (
                          <AlertTriangle
                            className="h-3.5 w-3.5 shrink-0 text-rose-600"
                            aria-label="Over credit limit"
                          />
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        {c.phone && (
                          <span className="flex items-center gap-1">
                            <Phone className="h-3 w-3" />
                            {c.phone}
                          </span>
                        )}
                        {c.current_balance > 0 && (
                          <span className="flex items-center gap-1 text-[11px] text-amber-700">
                            <Clock className="h-3 w-3" />
                            {lastPayDays !== null
                              ? `Last paid ${lastPayDays}d ago`
                              : firstChargeDays !== null
                                ? `Unpaid ${firstChargeDays}d`
                                : 'Active tab'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div
                        className={`text-sm font-extrabold ${
                          c.current_balance > 0
                            ? 'text-violet-900'
                            : 'text-emerald-700'
                        }`}
                      >
                        {formatPHP(c.current_balance)}
                      </div>
                      {c.credit_limit !== null && c.credit_limit > 0 && (
                        <div className="text-[10px] text-slate-400">
                          Limit {formatPHP(c.credit_limit)}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* RIGHT: Customer Detail & Ledger */}
        <section className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xs lg:col-span-7">
          {!selectedCustomer ? (
            <div className="flex flex-1 flex-col items-center justify-center p-12 text-center text-slate-400">
              <BookOpen className="h-10 w-10 opacity-40" />
              <p className="mt-2 text-sm font-medium text-slate-500">
                Select a customer on the left to view their Utang ledger and record payments.
              </p>
            </div>
          ) : (
            <>
              <div className="border-b border-slate-200 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-extrabold text-slate-900">
                        {selectedCustomer.name}
                      </h3>
                      <button
                        type="button"
                        onClick={() => openEditCustomer(selectedCustomer)}
                        className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        title="Edit customer info & credit limit"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-3 text-xs text-slate-500">
                      {selectedCustomer.phone && (
                        <span>Phone: {selectedCustomer.phone}</span>
                      )}
                      {selectedCustomer.address_note && (
                        <span>Note: {selectedCustomer.address_note}</span>
                      )}
                      {selectedCustomer.credit_limit !== null && (
                        <span>
                          Credit Limit:{' '}
                          <strong>{formatPHP(selectedCustomer.credit_limit)}</strong>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="rounded-2xl bg-violet-50 px-4 py-2.5 text-right">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-violet-700">
                      Current Balance
                    </div>
                    <div className="text-2xl font-extrabold text-violet-950">
                      {formatPHP(selectedCustomer.current_balance)}
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={openPaymentModal}
                    className="flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-xs hover:bg-emerald-700"
                  >
                    <Wallet className="h-4 w-4" />
                    <span>Record Payment (Bayad)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChargeAmount('');
                      setChargeNote('');
                      setChargeOpen(true);
                    }}
                    className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add Manual Utang</span>
                  </button>
                </div>
              </div>

              {/* Chronological Ledger */}
              <div className="max-h-[55vh] flex-1 divide-y divide-slate-100 overflow-y-auto px-5">
                {ledgerLoading ? (
                  <div className="py-10 text-center text-sm text-slate-400">
                    Loading ledger...
                  </div>
                ) : ledger.length === 0 ? (
                  <div className="py-12 text-center text-sm text-slate-400">
                    No Utang charges or payments recorded yet.
                  </div>
                ) : (
                  ledger.map((entry) => {
                    const isPayment =
                      entry.type === 'payment' || entry.type === 'void_reversal';
                    return (
                      <div key={entry.id} className="py-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-lg px-2 py-0.5 text-[11px] font-bold uppercase ${
                                  entry.type === 'payment'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : entry.type === 'void_reversal'
                                      ? 'bg-slate-200 text-slate-700'
                                      : entry.gcash_tx_id
                                        ? 'bg-blue-100 text-blue-800'
                                        : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {entry.type === 'payment'
                                  ? `Payment (${entry.payment_method || 'cash'})`
                                  : entry.type === 'void_reversal'
                                    ? 'Void Reversal'
                                    : entry.gcash_tx_id
                                      ? 'GCash Utang'
                                      : entry.sale_id
                                        ? 'Grocery Utang'
                                        : 'Manual Charge'}
                              </span>
                              {entry.sale_receipt_no && (
                                <span className="font-mono text-xs text-slate-500">
                                  {entry.sale_receipt_no}
                                </span>
                              )}
                              {entry.gcash_receipt_no && (
                                <span className="font-mono text-xs text-slate-500">
                                  {entry.gcash_receipt_no}
                                </span>
                              )}
                            </div>
                            {entry.note && (
                              <div className="mt-1 text-xs text-slate-700">
                                {entry.note}
                              </div>
                            )}
                            {entry.sale_items && entry.sale_items.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {entry.sale_items.map((si, idx) => (
                                  <span
                                    key={idx}
                                    className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600"
                                  >
                                    {formatQty(si.qty, si.unit)} {si.product_name} (
                                    {formatPHP(si.line_total)})
                                  </span>
                                ))}
                              </div>
                            )}
                            <div className="mt-1 text-[11px] text-slate-400">
                              {formatDateTime(entry.created_at)}
                            </div>
                          </div>

                          <div className="shrink-0 text-right">
                            <div
                              className={`text-sm font-extrabold ${
                                isPayment ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {isPayment ? '-' : '+'}
                              {formatPHP(entry.amount)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Bal: {formatPHP(entry.balance_after)}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Add / Edit Customer Modal */}
      {custModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">
                {editingCustomer ? 'Edit Customer' : 'Add Utang Customer'}
              </h2>
              <button
                type="button"
                onClick={() => setCustModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveCustomer} className="space-y-3 p-5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Customer Name *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={cName}
                  onChange={(e) => setCName(e.target.value)}
                  placeholder="e.g. Aling Nena"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Phone Number
                  </label>
                  <input
                    type="text"
                    value={cPhone}
                    onChange={(e) => setCPhone(e.target.value)}
                    placeholder="09XX XXX XXXX"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Credit Limit (₱, optional)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={cLimit}
                    onChange={(e) => setCLimit(e.target.value)}
                    placeholder="No limit"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Address / Note
                </label>
                <input
                  type="text"
                  value={cAddress}
                  onChange={(e) => setCAddress(e.target.value)}
                  placeholder="e.g. Beside basketball court"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              {!editingCustomer && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Existing / Old Utang Balance (₱, optional)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={cOpening}
                    onChange={(e) => setCOpening(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCustModalOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={custSaving}
                  className="rounded-xl bg-violet-600 px-5 py-2 text-sm font-bold text-white hover:bg-violet-700 disabled:opacity-50"
                >
                  {custSaving ? 'Saving...' : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      {payOpen && selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Record Utang Payment — {selectedCustomer.name}
                </h2>
                <p className="text-xs text-slate-500">
                  Current Balance:{' '}
                  <strong className="text-violet-800">
                    {formatPHP(selectedCustomer.current_balance)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleRecordPayment} className="space-y-3.5 p-5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Amount Paid (₱)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  autoFocus
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-lg font-extrabold"
                />
                {selectedCustomer.current_balance > 0 && (
                  <div className="mt-1.5 flex gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setPayAmount(String(selectedCustomer.current_balance))
                      }
                      className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                    >
                      Pay Full ({formatPHP(selectedCustomer.current_balance)})
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPayAmount(
                          String(
                            Math.round((selectedCustomer.current_balance / 2) * 100) /
                              100
                          )
                        )
                      }
                      className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-200"
                    >
                      Half
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Payment Method (Updates Store Wallet)
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPayMethod('cash')}
                    className={`rounded-xl border py-2.5 text-xs font-bold ${
                      payMethod === 'cash'
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                    }`}
                  >
                    Cash (Add to Drawer)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayMethod('gcash')}
                    className={`rounded-xl border py-2.5 text-xs font-bold ${
                      payMethod === 'gcash'
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                    }`}
                  >
                    GCash (Add to Wallet)
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Note (Optional)
                </label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="e.g. Partial payment, GCash ref #"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={paySaving}
                  className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {paySaving ? 'Saving...' : 'Confirm Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manual Charge Modal */}
      {chargeOpen && selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">
                Add Manual Utang — {selectedCustomer.name}
              </h2>
              <button
                type="button"
                onClick={() => setChargeOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleAddManualCharge} className="space-y-3 p-5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Amount to Add (₱)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  autoFocus
                  value={chargeAmount}
                  onChange={(e) => setChargeAmount(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-lg font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Description / Note
                </label>
                <input
                  type="text"
                  value={chargeNote}
                  onChange={(e) => setChargeNote(e.target.value)}
                  placeholder="e.g. Old notebook balance"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setChargeOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={chargeSaving}
                  className="rounded-xl bg-amber-600 px-5 py-2 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  {chargeSaving ? 'Adding...' : 'Add to Utang'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
