import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Printer,
  RotateCcw,
  Signal,
  Smartphone,
  UserPlus,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import type {
  Customer,
  GcashBracket,
  GcashTransaction,
  ReceiptData,
  ServiceTxType,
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

type ServiceTab = 'gcash' | 'eload' | 'bills';
type BillCategory = 'Electric' | 'Water' | 'Internet' | 'Other';

const QUICK_GCASH_AMOUNTS = [100, 200, 500, 1000, 2000, 3000, 5000];
const QUICK_ELOAD_AMOUNTS = [10, 15, 20, 30, 50, 100, 150, 200, 300, 500];
const ELOAD_NETWORKS = ['Smart', 'TNT', 'Globe', 'TM', 'DITO', 'Other'] as const;
const ELOAD_PROMO_PRESETS = ['Regular Load', 'Go50', 'Go90', 'PowerAll 99', 'Magic Data 99'];

const BILL_PRESETS: Record<BillCategory, string[]> = {
  Electric: ['ISECO'],
  Water: ['Water District', 'PrimeWater'],
  Internet: ['PLDT', 'Converge', 'Globe Fiber', 'Smart Bro'],
  Other: ['Home Credit', 'SSS / Pag-IBIG', 'Cable TV'],
};

const BILL_EMAIL_STORAGE_KEY = 'saripos_default_bill_email';

function getTxLabel(type: ServiceTxType): string {
  if (type === 'cash_in') return 'Cash In';
  if (type === 'cash_out') return 'Cash Out';
  if (type === 'eload') return 'E-Load';
  return 'Bills';
}

function getTxBadgeClass(type: ServiceTxType): string {
  if (type === 'cash_in') return 'bg-blue-100 text-blue-800';
  if (type === 'cash_out') return 'bg-emerald-100 text-emerald-800';
  if (type === 'eload') return 'bg-amber-100 text-amber-900';
  return 'bg-cyan-100 text-cyan-900';
}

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
    eloadVolume: 0,
    billsVolume: 0,
    totalFeeProfit: 0,
    cashInUtangTotal: 0,
  });
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [filterType, setFilterType] = useState<'all' | ServiceTxType>('all');

  // Top sub-tab & GCash direction
  const [serviceTab, setServiceTab] = useState<ServiceTab>('gcash');
  const [gcashDirection, setGcashDirection] = useState<'cash_in' | 'cash_out'>('cash_in');

  const activeTxType: ServiceTxType =
    serviceTab === 'gcash' ? gcashDirection : serviceTab;

  // Shared form state
  const [amountInput, setAmountInput] = useState('');
  const [overrideFee, setOverrideFee] = useState(false);
  const [customFeeInput, setCustomFeeInput] = useState('');
  const [payMethod, setPayMethod] = useState<'cash' | 'utang'>('cash');
  const [cashOutFeeMode, setCashOutFeeMode] = useState<
    'deduct_from_payout' | 'included_in_gcash'
  >('deduct_from_payout');
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [gcashRefNo, setGcashRefNo] = useState('');
  const [notes, setNotes] = useState('');

  // E-Load fields
  const [eloadNetwork, setEloadNetwork] = useState<string>('Smart');
  const [eloadPromo, setEloadPromo] = useState<string>('Regular Load');

  // Bills Payment fields (Ilocos default: ISECO)
  const [billCategory, setBillCategory] = useState<BillCategory>('Electric');
  const [billerName, setBillerName] = useState<string>('ISECO');
  const [accountNumber, setAccountNumber] = useState<string>('');
  const [accountName, setAccountName] = useState<string>('');
  const [billEmail, setBillEmail] = useState<string>(() => {
    try {
      return localStorage.getItem(BILL_EMAIL_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [ecpayRefNo, setEcpayRefNo] = useState<string>('');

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
      setSummary({
        ...txRes.summary,
        eloadVolume: txRes.summary.eloadVolume ?? 0,
        billsVolume: txRes.summary.billsVolume ?? 0,
      });
      setCustomers(custRes.customers);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load service data'
      );
    }
  }, [today, filterType]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const principal = Math.max(0, roundMoney(Number(amountInput) || 0));

  const autoFee = useMemo(() => {
    if (principal <= 0) return 0;
    if (serviceTab === 'eload') {
      return Math.max(0, roundMoney(Number(settings.eload_default_fee ?? 3)));
    }
    if (serviceTab === 'bills') {
      return Math.max(0, roundMoney(Number(settings.bills_default_fee ?? 20)));
    }
    for (const b of brackets) {
      if (principal >= b.min_amount && principal <= b.max_amount) {
        return roundMoney(b.fee);
      }
    }
    return roundMoney(Math.ceil((principal * overflowRate) / 100));
  }, [
    principal,
    serviceTab,
    settings.eload_default_fee,
    settings.bills_default_fee,
    brackets,
    overflowRate,
  ]);

  const effectiveFee = overrideFee
    ? Math.max(0, roundMoney(Number(customFeeInput) || 0))
    : autoFee;

  const isGcashFunded = activeTxType !== 'cash_out';
  const cashToReceive =
    isGcashFunded && payMethod === 'cash'
      ? roundMoney(principal + effectiveFee)
      : 0;
  const gcashCustomerSends =
    activeTxType === 'cash_out'
      ? cashOutFeeMode === 'included_in_gcash'
        ? roundMoney(principal + effectiveFee)
        : principal
      : 0;
  const cashPayoutToCustomer =
    activeTxType === 'cash_out'
      ? cashOutFeeMode === 'included_in_gcash'
        ? principal
        : Math.max(0, roundMoney(principal - effectiveFee))
      : 0;

  const lowGcashWarning = isGcashFunded && principal > wallets.gcash_wallet;
  const lowCashWarning =
    activeTxType === 'cash_out' && cashPayoutToCustomer > wallets.cash_drawer;

  function switchServiceTab(next: ServiceTab) {
    setServiceTab(next);
    setOverrideFee(false);
    setCustomFeeInput('');
    setError(null);
  }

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
    if (serviceTab === 'eload' && !customerMobile.trim()) {
      setError('Please enter the mobile number to load.');
      return;
    }
    if (serviceTab === 'bills') {
      if (!billerName.trim()) {
        setError('Please enter the biller name (e.g. ISECO).');
        return;
      }
      if (!accountNumber.trim()) {
        setError('Please enter the 10-digit account number.');
        return;
      }
    }
    if (isGcashFunded && payMethod === 'utang' && !customerId) {
      setError(`Please select a customer for ${getTxLabel(activeTxType)} on Utang.`);
      return;
    }
    if (
      activeTxType === 'cash_out' &&
      cashOutFeeMode === 'deduct_from_payout' &&
      effectiveFee > principal
    ) {
      setError('Fee cannot be higher than the Cash Out amount.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.createGcashTransaction({
        type: activeTxType,
        amount: principal,
        fee: effectiveFee,
        fee_mode: activeTxType === 'cash_out' ? cashOutFeeMode : 'cash',
        payment_method: isGcashFunded ? payMethod : 'cash',
        customer_id:
          isGcashFunded && payMethod === 'utang' && customerId
            ? Number(customerId)
            : null,
        customer_name: customerName.trim(),
        customer_mobile: customerMobile.trim(),
        gcash_ref_no: gcashRefNo.trim(),
        service_provider:
          serviceTab === 'eload'
            ? eloadNetwork
            : serviceTab === 'bills'
              ? billCategory
              : '',
        promo_or_biller:
          serviceTab === 'eload'
            ? eloadPromo.trim() || 'Regular Load'
            : serviceTab === 'bills'
              ? billerName.trim()
              : '',
        account_number: serviceTab === 'bills' ? accountNumber.trim() : '',
        account_name: serviceTab === 'bills' ? accountName.trim() : '',
        bill_email: serviceTab === 'bills' ? billEmail.trim() : '',
        ecpay_ref_no: serviceTab === 'bills' ? ecpayRefNo.trim() : '',
        notes: notes.trim(),
      });

      if (serviceTab === 'bills' && billEmail.trim()) {
        try {
          localStorage.setItem(BILL_EMAIL_STORAGE_KEY, billEmail.trim());
        } catch {
          // ignore storage quota errors
        }
      }

      playSuccessChime();
      setLastCompleted(res);
      setAmountInput('');
      setOverrideFee(false);
      setCustomFeeInput('');
      setCustomerName('');
      setCustomerMobile('');
      setGcashRefNo('');
      setAccountNumber('');
      setAccountName('');
      setEcpayRefNo('');
      setNotes('');

      if (settings.auto_open_receipt !== 'false') {
        onOpenReceipt({ kind: 'gcash', transaction: res.transaction });
      }

      await loadData();
      onRefreshGlobal();
    } catch (err) {
      playErrorBeep();
      setError(
        err instanceof Error ? err.message : 'Failed to save transaction'
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVoid(tx: GcashTransaction) {
    if (
      !window.confirm(
        `Void ${tx.receipt_no} (${getTxLabel(tx.type)} ${formatPHP(tx.amount)})? This will reverse Cash Drawer, GCash Wallet, and Utang balances.`
      )
    ) {
      return;
    }
    try {
      await api.voidGcashTransaction(tx.id, 'Voided from E-Services page');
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
            Today&apos;s GCash
          </div>
          <div className="mt-1 text-lg font-extrabold text-blue-700">
            {formatPHP(summary.cashInVolume + summary.cashOutVolume)}
          </div>
          <div className="text-[11px] text-slate-500">
            In {formatPHP(summary.cashInVolume)} • Out {formatPHP(summary.cashOutVolume)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">
            Today&apos;s Load &amp; Bills
          </div>
          <div className="mt-1 text-lg font-extrabold text-amber-700">
            {formatPHP(summary.eloadVolume + summary.billsVolume)}
          </div>
          <div className="text-[11px] text-slate-500">
            Load {formatPHP(summary.eloadVolume)} • Bills {formatPHP(summary.billsVolume)}
          </div>
        </div>
        <div className="col-span-2 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 shadow-2xs lg:col-span-1">
          <div className="text-xs font-semibold text-indigo-700">
            Today&apos;s Service Profit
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
                  {getTxLabel(lastCompleted.transaction.type)}{' '}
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
        {/* LEFT: Unified GCash / E-Load / Bills Form */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-6">
          {/* 3 Main Service Sub-Tabs */}
          <div className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => switchServiceTab('gcash')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-extrabold transition sm:text-sm ${
                serviceTab === 'gcash'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Smartphone className="h-4 w-4" />
              <span>GCash</span>
            </button>
            <button
              type="button"
              onClick={() => switchServiceTab('eload')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-extrabold transition sm:text-sm ${
                serviceTab === 'eload'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Signal className="h-4 w-4" />
              <span>E-Load</span>
            </button>
            <button
              type="button"
              onClick={() => switchServiceTab('bills')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-extrabold transition sm:text-sm ${
                serviceTab === 'bills'
                  ? 'bg-cyan-700 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Zap className="h-4 w-4" />
              <span>Bills</span>
            </button>
          </div>

          {/* GCash Cash In / Cash Out Switcher */}
          {serviceTab === 'gcash' && (
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setGcashDirection('cash_in');
                  setError(null);
                }}
                className={`flex items-center justify-center gap-2 rounded-2xl border py-3 text-sm font-extrabold transition ${
                  gcashDirection === 'cash_in'
                    ? 'border-blue-600 bg-blue-600 text-white shadow-md shadow-blue-600/20'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <ArrowUpRight className="h-5 w-5" />
                <span>Cash In</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setGcashDirection('cash_out');
                  setError(null);
                }}
                className={`flex items-center justify-center gap-2 rounded-2xl border py-3 text-sm font-extrabold transition ${
                  gcashDirection === 'cash_out'
                    ? 'border-emerald-600 bg-emerald-600 text-white shadow-md shadow-emerald-600/20'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <ArrowDownLeft className="h-5 w-5" />
                <span>Cash Out</span>
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            {/* E-Load Network & Promo Picker */}
            {serviceTab === 'eload' && (
              <div className="space-y-3">
                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-600">
                    Mobile Network
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {ELOAD_NETWORKS.map((net) => (
                      <button
                        key={net}
                        type="button"
                        onClick={() => setEloadNetwork(net)}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                          eloadNetwork === net
                            ? 'border-amber-600 bg-amber-600 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {net}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      Recipient Mobile # *
                    </label>
                    <input
                      type="text"
                      required
                      value={customerMobile}
                      onChange={(e) => setCustomerMobile(e.target.value)}
                      placeholder="09XX XXX XXXX"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      Promo / Load Type
                    </label>
                    <input
                      type="text"
                      value={eloadPromo}
                      onChange={(e) => setEloadPromo(e.target.value)}
                      placeholder="e.g. Regular Load, Go50"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ELOAD_PROMO_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setEloadPromo(p)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                        eloadPromo === p
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Bills Category & ISECO / Utility Account Details */}
            {serviceTab === 'bills' && (
              <div className="space-y-3">
                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-600">
                    Bill Type
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['Electric', 'Water', 'Internet', 'Other'] as const).map(
                      (cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            setBillCategory(cat);
                            setBillerName(BILL_PRESETS[cat][0] || '');
                          }}
                          className={`rounded-xl border py-2 text-xs font-bold transition ${
                            billCategory === cat
                              ? 'border-cyan-700 bg-cyan-700 text-white'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {cat === 'Electric' ? 'ISECO' : cat}
                        </button>
                      )
                    )}
                  </div>
                </div>

                {billCategory !== 'Electric' && (
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      Biller Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={billerName}
                      onChange={(e) => setBillerName(e.target.value)}
                      placeholder="Enter biller name"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold"
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {BILL_PRESETS[billCategory].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setBillerName(preset)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                            billerName === preset
                              ? 'bg-cyan-100 text-cyan-900'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      {billCategory === 'Electric'
                        ? 'Account Number (10-Digit) *'
                        : 'Account Number *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value)}
                      placeholder="e.g. 0101500650"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-semibold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      Account Name
                    </label>
                    <input
                      type="text"
                      value={accountName}
                      onChange={(e) => setAccountName(e.target.value)}
                      placeholder="e.g. Marcelino Laranang Sr"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Email (Optional — remembers last used)
                  </label>
                  <input
                    type="email"
                    value={billEmail}
                    onChange={(e) => setBillEmail(e.target.value)}
                    placeholder="e.g. paedstore@gmail.com"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      GCash Reference No. (Optional)
                    </label>
                    <input
                      type="text"
                      value={gcashRefNo}
                      onChange={(e) => setGcashRefNo(e.target.value)}
                      placeholder="e.g. 022657743"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
                      ECPay Reference No. (Optional)
                    </label>
                    <input
                      type="text"
                      value={ecpayRefNo}
                      onChange={(e) => setEcpayRefNo(e.target.value)}
                      placeholder="Optional"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Amount + Quick Amount Chips */}
            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-600">
                {serviceTab === 'eload'
                  ? 'Load Amount (₱)'
                  : serviceTab === 'bills'
                    ? 'Bill Amount (₱)'
                    : 'Principal Amount (₱)'}
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder={
                  serviceTab === 'eload'
                    ? 'Enter load amount (e.g. 50)'
                    : serviceTab === 'bills'
                      ? 'Enter exact bill amount (e.g. 1450.50)'
                      : 'Enter amount (e.g. 500)'
                }
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-xl font-extrabold focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
              {serviceTab !== 'bills' && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(serviceTab === 'eload'
                    ? QUICK_ELOAD_AMOUNTS
                    : QUICK_GCASH_AMOUNTS
                  ).map((amt) => (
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
              )}
            </div>

            {/* Service Fee + Manual Override */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-slate-600">
                    {serviceTab === 'bills'
                      ? 'Convenience Fee (Store Profit)'
                      : 'Service Fee (Store Profit)'}
                  </div>
                  <div className="text-lg font-extrabold text-slate-900">
                    {formatPHP(effectiveFee)}
                    {!overrideFee && (
                      <span className="ml-2 text-xs font-medium text-slate-500">
                        {serviceTab === 'gcash'
                          ? '(Auto bracket)'
                          : '(Default in Settings)'}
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
                      if (next) setCustomFeeInput(String(autoFee));
                    }}
                    className="h-4 w-4 accent-blue-600"
                  />
                  <span>Edit Fee</span>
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

            {/* Payment Method (Cash vs Utang for Cash In, E-Load, Bills) OR Cash Out Fee Mode */}
            {isGcashFunded ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPayMethod('cash')}
                    className={`rounded-xl border py-2.5 text-xs font-bold ${
                      payMethod === 'cash'
                        ? 'border-blue-600 bg-blue-50 text-blue-900'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    Paid in Cash Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayMethod('utang')}
                    className={`rounded-xl border py-2.5 text-xs font-bold ${
                      payMethod === 'utang'
                        ? 'border-violet-600 bg-violet-50 text-violet-900'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    Charge to Utang (Pay Later)
                  </button>
                </div>

                {payMethod === 'utang' && (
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
                  serviceTab === 'eload'
                    ? 'border-amber-200 bg-amber-50 text-amber-950'
                    : serviceTab === 'bills'
                      ? 'border-cyan-200 bg-cyan-50 text-cyan-950'
                      : activeTxType === 'cash_in'
                        ? 'border-blue-200 bg-blue-50 text-blue-950'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-950'
                }`}
              >
                <div className="text-[11px] font-bold uppercase tracking-wider opacity-70">
                  Counter Guide
                </div>
                {isGcashFunded ? (
                  payMethod === 'cash' ? (
                    <div className="mt-1 space-y-1 text-sm">
                      <div>
                        1. Collect{' '}
                        <strong className="text-base">
                          {formatPHP(cashToReceive)}
                        </strong>{' '}
                        physical cash from customer.
                      </div>
                      <div>
                        2. Deducts{' '}
                        <strong className="text-base">
                          {formatPHP(principal)}
                        </strong>{' '}
                        from your GCash Wallet (Profit:{' '}
                        <strong>+{formatPHP(effectiveFee)}</strong>).
                      </div>
                    </div>
                  ) : (
                    <div className="mt-1 space-y-1 text-sm">
                      <div>
                        1. Deducts{' '}
                        <strong className="text-base">
                          {formatPHP(principal)}
                        </strong>{' '}
                        from your GCash Wallet.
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
            {serviceTab === 'gcash' && (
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
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {serviceTab === 'eload' ? (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Ref # (Optional)
                  </label>
                  <input
                    type="text"
                    value={gcashRefNo}
                    onChange={(e) => setGcashRefNo(e.target.value)}
                    placeholder="Load ref number"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              ) : serviceTab === 'bills' ? (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Customer Mobile (Optional)
                  </label>
                  <input
                    type="text"
                    value={customerMobile}
                    onChange={(e) => setCustomerMobile(e.target.value)}
                    placeholder="09XX XXX XXXX"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              ) : (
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
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  {serviceTab === 'eload'
                    ? 'Customer Name (Optional)'
                    : 'Note (Optional)'}
                </label>
                {serviceTab === 'eload' ? (
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Juan"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                ) : (
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Short note"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                )}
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
                serviceTab === 'eload'
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : serviceTab === 'bills'
                    ? 'bg-cyan-700 hover:bg-cyan-800'
                    : activeTxType === 'cash_in'
                      ? 'bg-blue-600 hover:bg-blue-700'
                      : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              {submitting
                ? 'Saving...'
                : serviceTab === 'eload'
                  ? `Record E-Load (${formatPHP(principal)})`
                  : serviceTab === 'bills'
                    ? `Record Bill Payment (${formatPHP(principal)})`
                    : activeTxType === 'cash_in'
                      ? `Record Cash In (${formatPHP(principal)})`
                      : `Record Cash Out (${formatPHP(principal)})`}
            </button>
          </form>
        </section>

        {/* RIGHT: Today's GCash, E-Load & Bills Log */}
        <section className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xs lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Today&apos;s E-Services Log
              </h3>
              <p className="text-xs text-slate-500">
                {summary.txCount} completed transaction{summary.txCount === 1 ? '' : 's'}
              </p>
            </div>
            <div className="flex flex-wrap rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs font-bold">
              {(['all', 'cash_in', 'cash_out', 'eload', 'bills'] as const).map(
                (f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFilterType(f)}
                    className={`rounded-lg px-2 py-1 ${
                      filterType === f
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500'
                    }`}
                  >
                    {f === 'all' ? 'All' : getTxLabel(f)}
                  </button>
                )
              )}
            </div>
          </div>

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto px-5">
            {transactions.length === 0 ? (
              <div className="py-16 text-center text-sm text-slate-400">
                No GCash, E-Load, or Bills transactions recorded today yet.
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
                        className={`rounded-lg px-2 py-0.5 text-[11px] font-bold uppercase ${getTxBadgeClass(
                          tx.type
                        )}`}
                      >
                        {getTxLabel(tx.type)}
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
                    <div className="mt-1 text-xs text-slate-700">
                      {tx.type === 'eload' && (
                        <span className="font-semibold">
                          {[tx.service_provider, tx.promo_or_biller]
                            .filter(Boolean)
                            .join(' • ')}
                          {' • '}
                        </span>
                      )}
                      {tx.type === 'bills' && (
                        <span className="font-semibold">
                          {tx.promo_or_biller || tx.service_provider}
                          {tx.account_number ? ` (#${tx.account_number})` : ''}
                          {' • '}
                        </span>
                      )}
                      {tx.account_name ||
                        tx.customer_name ||
                        tx.linked_customer_name ||
                        'Walk-in'}
                      {tx.customer_mobile ? ` • ${tx.customer_mobile}` : ''}
                      {tx.gcash_ref_no ? ` • Ref: ${tx.gcash_ref_no}` : ''}
                      {tx.ecpay_ref_no ? ` • ECPay: ${tx.ecpay_ref_no}` : ''}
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
