import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Printer,
  RotateCcw,
  Smartphone,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import type {
  Customer,
  GcashBracket,
  GcashTransaction,
  ReceiptData,
  StoreSettings,
  WalletSummary,
} from '../types';
import { api } from '../lib/api';
import {
  formatDateTime,
  formatPHP,
  localTodayISO,
  roundMoney,
} from '../lib/format';
import { playErrorBeep, playSuccessChime } from '../lib/sound';

interface GcashPageProps {
  wallets: WalletSummary;
  settings: StoreSettings;
  onRefreshGlobal: () => void;
  onOpenReceipt: (receipt: ReceiptData) => void;
}

const QUICK_AMOUNTS = [100, 200, 500, 1000, 2000, 3000, 5000];

export function GcashPage({
  wallets,
  settings,
  onRefreshGlobal,
  onOpenReceipt,
}: GcashPageProps) {
  const [brackets, setBrackets] = useState<GcashBracket[]>([]);
  const [overflowRate, setOverflowRate] = useState(2);
  const [transactions, setTransactions] = useState<GcashTransaction[]>([]);
  const [summary, setSummary] = useState({
    txCount: 0,
    cashInVolume: 0,
    cashOutVolume: 0,
    totalFeeProfit: 0,
    cashInUtangTotal: 0,
  });
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [filterType, setFilterType] = useState<'all' | 'cash_in' | 'cash_out'>('all');

  // Form state
  const [txType, setTxType] = useState<'cash_in' | 'cash_out'>('cash_in');
  const [amountInput, setAmountInput] = useState('');
  const [overrideFee, setOverrideFee] = useState(false);
  const [customFeeInput, setCustomFeeInput] = useState('');
  const [cashInPayMethod, setCashInPayMethod] = useState<'cash' | 'utang'>('cash');
  const [cashOutFeeMode, setCashOutFeeMode] = useState<
    'deduct_from_payout' | 'included_in_gcash'
  >('deduct_from_payout');
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [gcashRefNo, setGcashRefNo] = useState('');
  const [notes, setNotes] = useState('');

  // Quick add customer inline
  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [quickCustName, setQuickCustName] = useState('');
  const [quickCustPhone, setQuickCustPhone] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastCompleted, setLastCompleted] = useState<{
    transaction: GcashTransaction;
    warnings: string[];
  } | null>(null);

  const today = localTodayISO();

  const loadData = useCallback(async () => {
    try {
      const [brRes, txRes, custRes] = await Promise.all([
        api.getGcashBrackets(),
        api.getGcashTransactions({
          from: today,
          to: today,
          type: filterType === 'all' ? undefined : filterType,
        }),
        api.getCustomers(),
      ]);
      setBrackets(brRes.brackets);
      setOverflowRate(brRes.overflow_rate_percent);
      setTransactions(txRes.transactions);
      setSummary(txRes.summary);
      setCustomers(custRes.customers);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load GCash data'
      );
    }
  }, [today, filterType]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const principal = Math.max(0, roundMoney(Number(amountInput) || 0));

  const bracketFee = useMemo(() => {
    if (principal <= 0) return 0;
    for (const b of brackets) {
      if (principal >= b.min_amount && principal <= b.max_amount) {
        return roundMoney(b.fee);
      }
    }
    return roundMoney(Math.ceil((principal * overflowRate) / 100));
  }, [principal, brackets, overflowRate]);

  const effectiveFee = overrideFee
    ? Math.max(0, roundMoney(Number(customFeeInput) || 0))
    : bracketFee;

  // Compute live handover instructions & wallet warnings
  const cashToReceive =
    txType === 'cash_in' && cashInPayMethod === 'cash'
      ? roundMoney(principal + effectiveFee)
      : 0;
  const gcashCustomerSends =
    txType === 'cash_out'
      ? cashOutFeeMode === 'included_in_gcash'
        ? roundMoney(principal + effectiveFee)
        : principal
      : 0;
  const cashPayoutToCustomer =
    txType === 'cash_out'
      ? cashOutFeeMode === 'included_in_gcash'
        ? principal
        : Math.max(0, roundMoney(principal - effectiveFee))
      : 0;

  const lowGcashWarning = txType === 'cash_in' && principal > wallets.gcash_wallet;
  const lowCashWarning =
    txType === 'cash_out' && cashPayoutToCustomer > wallets.cash_drawer;

  async function handleQuickAddCustomer() {
    if (!quickCustName.trim()) return;
    try {
      const res = await api.createCustomer({
        name: quickCustName.trim(),
        phone: quickCustPhone.trim(),
      });
      setCustomers((prev) => [res.customer, ...prev]);
      setCustomerId(String(res.customer.id));
      setQuickCustName('');
      setQuickCustPhone('');
      setQuickCustOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add customer');
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (principal <= 0) {
      setError('Please enter a valid amount greater than ₱0.');
      return;
    }
    if (txType === 'cash_in' && cashInPayMethod === 'utang' && !customerId) {
      setError('Please select a customer for GCash Cash In on Utang.');
      return;
    }
    if (
      txType === 'cash_out' &&
      cashOutFeeMode === 'deduct_from_payout' &&
      effectiveFee > principal
    ) {
      setError('Fee cannot be higher than the Cash Out amount.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.createGcashTransaction({
        type: txType,
        amount: principal,
        fee: effectiveFee,
        fee_mode: txType === 'cash_out' ? cashOutFeeMode : 'cash',
        payment_method: txType === 'cash_in' ? cashInPayMethod : 'cash',
        customer_id:
          txType === 'cash_in' && cashInPayMethod === 'utang' && customerId
            ? Number(customerId)
            : null,
        customer_name: customerName.trim(),
        customer_mobile: customerMobile.trim(),
        gcash_ref_no: gcashRefNo.trim(),
        notes: notes.trim(),
      });

      playSuccessChime();
      setLastCompleted(res);
      setAmountInput('');
      setOverrideFee(false);
      setCustomFeeInput('');
      setCustomerName('');
      setCustomerMobile('');
      setGcashRefNo('');
      setNotes('');

      if (settings.auto_open_receipt === 'true') {
        onOpenReceipt({ kind: 'gcash', transaction: res.transaction });
      }

      await loadData();
      onRefreshGlobal();
    } catch (err) {
      playErrorBeep();
      setError(
        err instanceof Error ? err.message : 'Failed to save GCash transaction'
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVoid(tx: GcashTransaction) {
    if (
      !window.confirm(
        `Void ${tx.receipt_no} (${tx.type === 'cash_in' ? 'Cash In' : 'Cash Out'} ${formatPHP(tx.amount)})? This will reverse Cash Drawer, GCash Wallet, and Utang balances.`
      )
    ) {
      return;
    }
    try {
      await api.voidGcashTransaction(tx.id, 'Voided from GCash page');
      await loadData();
      onRefreshGlobal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to void transaction');
    }
  }

  return (
    <div className="space-y-4">
      {/* Top KPI Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <Wallet className="h-3.5 w-3.5" />
            <span>Cash Drawer Now</span>
          </div>
          <div className="mt-1 text-xl font-extrabold text-slate-900">
            {formatPHP(wallets.cash_drawer)}
          </div>
        </div>
        <div className="rounded-2xl border border-blue-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-700">
            <Smartphone className="h-3.5 w-3.5" />
            <span>GCash Wallet Now</span>
          </div>
          <div className="mt-1 text-xl font-extrabold text-slate-900">
            {formatPHP(wallets.gcash_wallet)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">
            Today&apos;s Cash In
          </div>
          <div className="mt-1 text-xl font-extrabold text-blue-700">
            {formatPHP(summary.cashInVolume)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">
            Today&apos;s Cash Out
          </div>
          <div className="mt-1 text-xl font-extrabold text-emerald-700">
            {formatPHP(summary.cashOutVolume)}
          </div>
        </div>
        <div className="col-span-2 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 shadow-2xs lg:col-span-1">
          <div className="text-xs font-semibold text-indigo-700">
            Today&apos;s GCash Fee Profit
          </div>
          <div className="mt-1 text-xl font-extrabold text-indigo-900">
            {formatPHP(summary.totalFeeProfit)}
          </div>
        </div>
      </div>

      {/* Non-blocking Confirmation Banner */}
      {lastCompleted && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
            <div>
              <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-blue-950">
                <span>
                  Saved {lastCompleted.transaction.receipt_no} —{' '}
                  {lastCompleted.transaction.type === 'cash_in'
                    ? 'GCash Cash In'
                    : 'GCash Cash Out'}{' '}
                  {formatPHP(lastCompleted.transaction.amount)}
                </span>
                <span className="rounded-lg bg-blue-600 px-2 py-0.5 text-xs text-white">
                  Fee: {formatPHP(lastCompleted.transaction.fee)}
                </span>
              </div>
              {lastCompleted.warnings.length > 0 && (
                <div className="mt-1 space-y-0.5 text-xs text-amber-800">
                  {lastCompleted.warnings.map((w, i) => (
                    <div key={i} className="flex items-center gap-1">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onOpenReceipt({
                  kind: 'gcash',
                  transaction: lastCompleted.transaction,
                })
              }
              className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700"
            >
              <Printer className="h-4 w-4" />
              <span>Print Slip</span>
            </button>
            <button
              type="button"
              onClick={() => setLastCompleted(null)}
              className="rounded-lg p-1.5 text-blue-700 hover:bg-blue-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* LEFT: GCash Entry Form */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-6">
          {/* Cash In / Cash Out Switcher */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setTxType('cash_in');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-2xl border py-3.5 text-sm font-extrabold transition ${
                txType === 'cash_in'
                  ? 'border-blue-600 bg-blue-600 text-white shadow-md shadow-blue-600/20'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <ArrowUpRight className="h-5 w-5" />
              <span>GCash Cash In</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTxType('cash_out');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-2xl border py-3.5 text-sm font-extrabold transition ${
                txType === 'cash_out'
                  ? 'border-emerald-600 bg-emerald-600 text-white shadow-md shadow-emerald-600/20'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <ArrowDownLeft className="h-5 w-5" />
              <span>GCash Cash Out</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            {/* Amount + Quick Amount Buttons */}
            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-600">
                Principal Amount (₱)
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="Enter amount (e.g. 500)"
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-xl font-extrabold focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {QUICK_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setAmountInput(String(amt))}
                    className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-200"
                  >
                    ₱{amt.toLocaleString()}
                  </button>
                ))}
              </div>
            </div>

            {/* Service Fee + Manual Override */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-slate-600">
                    Service Fee (Store Profit)
                  </div>
                  <div className="text-lg font-extrabold text-slate-900">
                    {formatPHP(effectiveFee)}
                    {!overrideFee && (
                      <span className="ml-2 text-xs font-medium text-slate-500">
                        (Auto bracket)
                      </span>
                    )}
                  </div>
                </div>
                <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-blue-700">
                  <input
                    type="checkbox"
                    checked={overrideFee}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setOverrideFee(next);
                      if (next) setCustomFeeInput(String(bracketFee));
                    }}
                    className="h-4 w-4 accent-blue-600"
                  />
                  <span>Manual Fee</span>
                </label>
              </div>
              {overrideFee && (
                <div className="mt-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={customFeeInput}
                    onChange={(e) => setCustomFeeInput(e.target.value)}
                    placeholder="Enter custom fee"
                    className="w-full rounded-xl border border-blue-300 bg-white px-3 py-2 text-sm font-bold focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Mode-Specific Options */}
            {txType === 'cash_in' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCashInPayMethod('cash')}
                    className={`rounded-xl border py-2.5 text-xs font-bold ${
                      cashInPayMethod === 'cash'
                        ? 'border-blue-600 bg-blue-50 text-blue-900'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    Paid in Cash Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setCashInPayMethod('utang')}
                    className={`rounded-xl border py-2.5 text-xs font-bold ${
                      cashInPayMethod === 'utang'
                        ? 'border-violet-600 bg-violet-50 text-violet-900'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    Charge to Utang (Pay Later)
                  </button>
                </div>

                {cashInPayMethod === 'utang' && (
                  <div className="space-y-2 rounded-xl border border-violet-200 bg-violet-50/50 p-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-violet-900">
                        Select Utang Customer *
                      </label>
                      <button
                        type="button"
                        onClick={() => setQuickCustOpen((v) => !v)}
                        className="flex items-center gap-1 text-xs font-semibold text-violet-700 hover:underline"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        <span>{quickCustOpen ? 'Cancel' : 'New Customer'}</span>
                      </button>
                    </div>
                    {quickCustOpen ? (
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="text"
                          placeholder="Customer Name *"
                          value={quickCustName}
                          onChange={(e) => setQuickCustName(e.target.value)}
                          className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        />
                        <input
                          type="text"
                          placeholder="Phone"
                          value={quickCustPhone}
                          onChange={(e) => setQuickCustPhone(e.target.value)}
                          className="w-32 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                        />
                        <button
                          type="button"
                          onClick={handleQuickAddCustomer}
                          className="rounded-lg bg-violet-700 px-3 py-1.5 text-xs font-bold text-white"
                        >
                          Add
                        </button>
                      </div>
                    ) : (
                      <select
                        value={customerId}
                        onChange={(e) => setCustomerId(e.target.value)}
                        className="w-full rounded-xl border border-violet-300 bg-white px-3 py-2 text-sm font-medium"
                      >
                        <option value="">-- Choose customer --</option>
                        {customers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} (Bal: {formatPHP(c.current_balance)})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-600">
                  How is the Cash Out fee paid?
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setCashOutFeeMode('deduct_from_payout')}
                    className={`rounded-xl border p-2.5 text-left text-xs transition ${
                      cashOutFeeMode === 'deduct_from_payout'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <div className="font-bold">Fee Deducted / Paid in Cash</div>
                    <div className="mt-0.5 text-[11px] opacity-80">
                      Customer sends exact principal via GCash
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCashOutFeeMode('included_in_gcash')}
                    className={`rounded-xl border p-2.5 text-left text-xs transition ${
                      cashOutFeeMode === 'included_in_gcash'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <div className="font-bold">Fee Included in GCash</div>
                    <div className="mt-0.5 text-[11px] opacity-80">
                      Customer sends principal + fee via GCash
                    </div>
                  </button>
                </div>
              </div>
            )}

            {/* Clear Handover Guide Box */}
            {principal > 0 && (
              <div
                className={`rounded-2xl border p-4 ${
                  txType === 'cash_in'
                    ? 'border-blue-200 bg-blue-50 text-blue-950'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-950'
                }`}
              >
                <div className="text-[11px] font-bold uppercase tracking-wider opacity-70">
                  Counter Guide
                </div>
                {txType === 'cash_in' ? (
                  cashInPayMethod === 'cash' ? (
                    <div className="mt-1 space-y-1 text-sm">
                      <div>
                        1. Collect{' '}
                        <strong className="text-base">
                          {formatPHP(cashToReceive)}
                        </strong>{' '}
                        physical cash from customer.
                      </div>
                      <div>
                        2. Send{' '}
                        <strong className="text-base">
                          {formatPHP(principal)}
                        </strong>{' '}
                        from your GCash app to customer.
                      </div>
                    </div>
                  ) : (
                    <div className="mt-1 space-y-1 text-sm">
                      <div>
                        1. Send{' '}
                        <strong className="text-base">
                          {formatPHP(principal)}
                        </strong>{' '}
                        from your GCash app to customer.
                      </div>
                      <div>
                        2.{' '}
                        <strong className="text-base">
                          {formatPHP(principal + effectiveFee)}
                        </strong>{' '}
                        will be added to customer&apos;s Utang ledger.
                      </div>
                    </div>
                  )
                ) : (
                  <div className="mt-1 space-y-1 text-sm">
                    <div>
                      1. Confirm customer sent{' '}
                      <strong className="text-base">
                        {formatPHP(gcashCustomerSends)}
                      </strong>{' '}
                      to your GCash.
                    </div>
                    <div>
                      2. Give customer{' '}
                      <strong className="text-base">
                        {formatPHP(cashPayoutToCustomer)}
                      </strong>{' '}
                      net cash
                      {cashOutFeeMode === 'deduct_from_payout' && effectiveFee > 0
                        ? ` (or collect ${formatPHP(effectiveFee)} cash fee & give ${formatPHP(principal)}).`
                        : '.'}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Low Wallet Warning */}
            {(lowGcashWarning || lowCashWarning) && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  {lowGcashWarning
                    ? `GCash Wallet shows ${formatPHP(wallets.gcash_wallet)}, which is less than ${formatPHP(principal)}. You can still proceed and top up/adjust your wallet in Daily Summary.`
                    : `Cash Drawer shows ${formatPHP(wallets.cash_drawer)}, which is less than the ${formatPHP(cashPayoutToCustomer)} payout. You can still proceed and log your opening float in Daily Summary.`}
                </span>
              </div>
            )}

            {/* Optional Customer / Ref Fields */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Mobile Number (Optional)
                </label>
                <input
                  type="text"
                  value={customerMobile}
                  onChange={(e) => setCustomerMobile(e.target.value)}
                  placeholder="09XX XXX XXXX"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  GCash Ref # (Optional)
                </label>
                <input
                  type="text"
                  value={gcashRefNo}
                  onChange={(e) => setGcashRefNo(e.target.value)}
                  placeholder="Ref number"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Customer Name (Optional)
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g. Juan"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Note (Optional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Short note"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {error && (
              <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || principal <= 0}
              className={`w-full rounded-xl py-3.5 text-base font-extrabold text-white shadow-sm transition disabled:opacity-50 ${
                txType === 'cash_in'
                  ? 'bg-blue-600 hover:bg-blue-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              {submitting
                ? 'Saving...'
                : txType === 'cash_in'
                  ? `Record Cash In (${formatPHP(principal)})`
                  : `Record Cash Out (${formatPHP(principal)})`}
            </button>
          </form>
        </section>

        {/* RIGHT: Today's GCash Log */}
        <section className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xs lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Today&apos;s GCash Log
              </h3>
              <p className="text-xs text-slate-500">
                {summary.txCount} completed transaction{summary.txCount === 1 ? '' : 's'}
              </p>
            </div>
            <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs font-bold">
              {(['all', 'cash_in', 'cash_out'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilterType(f)}
                  className={`rounded-lg px-2.5 py-1 ${
                    filterType === f
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  {f === 'all' ? 'All' : f === 'cash_in' ? 'Cash In' : 'Cash Out'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto px-5">
            {transactions.length === 0 ? (
              <div className="py-16 text-center text-sm text-slate-400">
                No GCash transactions recorded today yet.
              </div>
            ) : (
              transactions.map((tx) => (
                <div
                  key={tx.id}
                  className={`flex flex-wrap items-center justify-between gap-2 py-3.5 ${
                    tx.status === 'voided' ? 'opacity-50' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-lg px-2 py-0.5 text-[11px] font-bold uppercase ${
                          tx.type === 'cash_in'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {tx.type === 'cash_in' ? 'Cash In' : 'Cash Out'}
                      </span>
                      {tx.payment_method === 'utang' && (
                        <span className="rounded-lg bg-violet-100 px-2 py-0.5 text-[11px] font-bold text-violet-800">
                          Utang
                        </span>
                      )}
                      {tx.status === 'voided' && (
                        <span className="rounded-lg bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                          VOIDED
                        </span>
                      )}
                      <span className="font-mono text-xs text-slate-500">
                        {tx.receipt_no}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-600">
                      {tx.customer_name || tx.linked_customer_name || 'Walk-in'}
                      {tx.customer_mobile ? ` • ${tx.customer_mobile}` : ''}
                      {tx.gcash_ref_no ? ` • Ref: ${tx.gcash_ref_no}` : ''}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {formatDateTime(tx.created_at)}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="text-sm font-extrabold text-slate-900">
                        {formatPHP(tx.amount)}
                      </div>
                      <div className="text-xs font-semibold text-indigo-700">
                        Fee: +{formatPHP(tx.fee)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenReceipt({ kind: 'gcash', transaction: tx })
                        }
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        title="Print slip"
                      >
                        <Printer className="h-4 w-4" />
                      </button>
                      {tx.status === 'completed' && (
                        <button
                          type="button"
                          onClick={() => handleVoid(tx)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="Void transaction"
                        >
                          <RotateCcw className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
