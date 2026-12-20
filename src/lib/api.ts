import type {
  Customer,
  GcashBracket,
  GcashTransaction,
  Product,
  ProductSummary,
  ReconciliationRecord,
  Sale,
  SaleItem,
  StockMovement,
  StoreSettings,
  UtangEntry,
  WalletLedgerEntry,
  WalletSummary,
} from '../types';
import { localTodayISO, roundMoney } from './format';
import { localEngine } from './localEngine';

export type StorageMode = 'server' | 'offline_browser';

const FORCE_OFFLINE_KEY = 'saripos_force_offline';
let detectedMode: StorageMode | null = null;
let detectPromise: Promise<StorageMode> | null = null;

export function isForceOfflineEnabled(): boolean {
  try {
    return localStorage.getItem(FORCE_OFFLINE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setForceOfflineEnabled(enabled: boolean) {
  try {
    localStorage.setItem(FORCE_OFFLINE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore
  }
  detectedMode = enabled ? 'offline_browser' : null;
  detectPromise = null;
}

export async function resolveStorageMode(): Promise<StorageMode> {
  if (isForceOfflineEnabled()) {
    detectedMode = 'offline_browser';
    return 'offline_browser';
  }
  if (detectedMode) return detectedMode;
  if (detectPromise) return detectPromise;

  detectPromise = (async () => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 900);
      const res = await fetch('/api/health', { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data && data.ok === true) {
          detectedMode = 'server';
          return 'server';
        }
      }
    } catch {
      // No local Express server reachable -> run 100% standalone offline via IndexedDB!
    }
    detectedMode = 'offline_browser';
    return 'offline_browser';
  })();

  return detectPromise;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

async function runMode<T>(
  serverFn: () => Promise<T>,
  offlineFn: () => Promise<T>
): Promise<T> {
  const mode = await resolveStorageMode();
  if (mode === 'offline_browser') {
    return offlineFn();
  }
  try {
    return await serverFn();
  } catch (err) {
    // If the PC server went offline mid-session (network error), seamlessly fallback to device IndexedDB
    if (err instanceof TypeError) {
      detectedMode = 'offline_browser';
      return offlineFn();
    }
    throw err;
  }
}

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvEscape(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export const api = {
  getStorageMode: () => resolveStorageMode(),

  // Products
  getProducts: (params?: {
    q?: string;
    category?: string;
    lowStockOnly?: boolean;
    quickOnly?: boolean;
  }) =>
    runMode(
      () => {
        const sp = new URLSearchParams();
        if (params?.q) sp.set('q', params.q);
        if (params?.category && params.category !== 'All')
          sp.set('category', params.category);
        if (params?.lowStockOnly) sp.set('lowStockOnly', 'true');
        if (params?.quickOnly) sp.set('quickOnly', 'true');
        const qs = sp.toString();
        return request<{
          products: Product[];
          categories: string[];
          summary: ProductSummary;
        }>(`/api/products${qs ? `?${qs}` : ''}`);
      },
      () => localEngine.getProducts(params)
    ),

  getProductByBarcode: (code: string) =>
    runMode(
      () =>
        request<{ product: Product }>(
          `/api/products/barcode/${encodeURIComponent(code)}`
        ),
      () => localEngine.getProductByBarcode(code)
    ),

  createProduct: (body: Partial<Product>) =>
    runMode(
      () =>
        request<{ product: Product }>('/api/products', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => localEngine.createProduct(body)
    ),

  updateProduct: (id: number, body: Partial<Product>) =>
    runMode(
      () =>
        request<{ product: Product }>(`/api/products/${id}`, {
          method: 'PUT',
          body: JSON.stringify(body),
        }),
      () => localEngine.updateProduct(id, body)
    ),

  restockProduct: (
    id: number,
    body: {
      mode: 'add' | 'set';
      qty: number;
      reason?: string;
      unit_cost?: number;
      note?: string;
    }
  ) =>
    runMode(
      () =>
        request<{ product: Product }>(`/api/products/${id}/restock`, {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => localEngine.restockProduct(id, body)
    ),

  getProductMovements: (id: number) =>
    runMode(
      () => request<{ movements: StockMovement[] }>(`/api/products/${id}/movements`),
      () => localEngine.getProductMovements(id)
    ),

  deleteProduct: (id: number) =>
    runMode(
      () => request<{ ok: boolean }>(`/api/products/${id}`, { method: 'DELETE' }),
      () => localEngine.deleteProduct(id)
    ),

  seedDemoProducts: () =>
    runMode(
      () =>
        request<{ ok: boolean; inserted: number }>('/api/products/seed-demo', {
          method: 'POST',
        }),
      () => localEngine.seedDemoProducts()
    ),

  // Sales
  createSale: (body: {
    items: Array<{ product_id: number; qty: number; unit_price?: number }>;
    discount?: number;
    payment_method: 'cash' | 'gcash' | 'utang' | 'split';
    cash_paid?: number;
    gcash_paid?: number;
    utang_amount?: number;
    amount_tendered?: number;
    customer_id?: number | null;
    gcash_ref_no?: string;
    notes?: string;
  }) =>
    runMode(
      () =>
        request<{ sale: Sale; items: SaleItem[]; warnings: string[] }>(
          '/api/sales',
          { method: 'POST', body: JSON.stringify(body) }
        ),
      () => localEngine.createSale(body)
    ),

  getSales: (params?: {
    from?: string;
    to?: string;
    payment_method?: string;
    limit?: number;
  }) =>
    runMode(
      () => {
        const sp = new URLSearchParams();
        if (params?.from) sp.set('from', params.from);
        if (params?.to) sp.set('to', params.to);
        if (params?.payment_method) sp.set('payment_method', params.payment_method);
        if (params?.limit) sp.set('limit', String(params.limit));
        const qs = sp.toString();
        return request<{ sales: Sale[] }>(`/api/sales${qs ? `?${qs}` : ''}`);
      },
      () => localEngine.getSales(params)
    ),

  getSaleById: (id: number) =>
    runMode(
      () => request<{ sale: Sale; items: SaleItem[] }>(`/api/sales/${id}`),
      () => localEngine.getSaleById(id)
    ),

  voidSale: (id: number, reason?: string) =>
    runMode(
      () =>
        request<{ sale: Sale }>(`/api/sales/${id}/void`, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        }),
      () => localEngine.voidSale(id, reason)
    ),

  // GCash
  getGcashBrackets: () =>
    runMode(
      () =>
        request<{ brackets: GcashBracket[]; overflow_rate_percent: number }>(
          '/api/gcash/brackets'
        ),
      () => localEngine.getGcashBrackets()
    ),

  saveGcashBrackets: (brackets: GcashBracket[], overflow_rate_percent: number) =>
    runMode(
      () =>
        request<{ brackets: GcashBracket[] }>('/api/gcash/brackets', {
          method: 'PUT',
          body: JSON.stringify({ brackets, overflow_rate_percent }),
        }),
      () => localEngine.saveGcashBrackets(brackets, overflow_rate_percent)
    ),

  getGcashTransactions: (params?: {
    from?: string;
    to?: string;
    type?: string;
  }) =>
    runMode(
      () => {
        const sp = new URLSearchParams();
        if (params?.from) sp.set('from', params.from);
        if (params?.to) sp.set('to', params.to);
        if (params?.type) sp.set('type', params.type);
        const qs = sp.toString();
        return request<{
          transactions: GcashTransaction[];
          summary: {
            txCount: number;
            cashInVolume: number;
            cashOutVolume: number;
            eloadVolume: number;
            billsVolume: number;
            totalFeeProfit: number;
            cashInUtangTotal: number;
          };
        }>(`/api/gcash/transactions${qs ? `?${qs}` : ''}`);
      },
      () => localEngine.getGcashTransactions(params)
    ),

  createGcashTransaction: (body: {
    type: 'cash_in' | 'cash_out' | 'eload' | 'bills';
    amount: number;
    fee?: number;
    fee_mode?: 'deduct_from_payout' | 'included_in_gcash' | 'cash';
    payment_method?: 'cash' | 'utang';
    customer_id?: number | null;
    customer_name?: string;
    customer_mobile?: string;
    gcash_ref_no?: string;
    service_provider?: string;
    promo_or_biller?: string;
    account_number?: string;
    account_name?: string;
    bill_email?: string;
    ecpay_ref_no?: string;
    due_date?: string;
    notes?: string;
  }) =>
    runMode(
      () =>
        request<{ transaction: GcashTransaction; warnings: string[] }>(
          '/api/gcash/transactions',
          { method: 'POST', body: JSON.stringify(body) }
        ),
      () => localEngine.createGcashTransaction(body)
    ),

  voidGcashTransaction: (id: number, reason?: string) =>
    runMode(
      () =>
        request<{ transaction: GcashTransaction }>(
          `/api/gcash/transactions/${id}/void`,
          { method: 'POST', body: JSON.stringify({ reason }) }
        ),
      () => localEngine.voidGcashTransaction(id, reason)
    ),

  // Utang / Customers
  getCustomers: (params?: { q?: string; withBalanceOnly?: boolean }) =>
    runMode(
      () => {
        const sp = new URLSearchParams();
        if (params?.q) sp.set('q', params.q);
        if (params?.withBalanceOnly) sp.set('withBalanceOnly', 'true');
        const qs = sp.toString();
        return request<{
          customers: Customer[];
          summary: {
            totalReceivable: number;
            debtorsCount: number;
            totalCustomers: number;
            collectedToday: number;
          };
        }>(`/api/customers${qs ? `?${qs}` : ''}`);
      },
      () => localEngine.getCustomers(params)
    ),

  createCustomer: (body: {
    name: string;
    phone?: string;
    address_note?: string;
    credit_limit?: number | null;
    opening_balance?: number;
  }) =>
    runMode(
      () =>
        request<{ customer: Customer }>('/api/customers', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => localEngine.createCustomer(body)
    ),

  updateCustomer: (id: number, body: Partial<Customer>) =>
    runMode(
      () =>
        request<{ customer: Customer }>(`/api/customers/${id}`, {
          method: 'PUT',
          body: JSON.stringify(body),
        }),
      () => localEngine.updateCustomer(id, body)
    ),

  getCustomerLedger: (id: number) =>
    runMode(
      () =>
        request<{ customer: Customer; ledger: UtangEntry[] }>(
          `/api/customers/${id}/ledger`
        ),
      () => localEngine.getCustomerLedger(id)
    ),

  recordUtangPayment: (
    id: number,
    body: { amount: number; payment_method: 'cash' | 'gcash'; note?: string }
  ) =>
    runMode(
      () =>
        request<{
          customer: Customer;
          payment: UtangEntry;
          previous_balance: number;
        }>(`/api/customers/${id}/payment`, {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => localEngine.recordUtangPayment(id, body)
    ),

  addManualUtang: (id: number, body: { amount: number; note?: string }) =>
    runMode(
      () =>
        request<{ customer: Customer; entry: UtangEntry }>(
          `/api/customers/${id}/charge`,
          { method: 'POST', body: JSON.stringify(body) }
        ),
      () => localEngine.addManualUtang(id, body)
    ),

  // Wallets & Reconciliation
  getWallets: () =>
    runMode(
      () => request<{ wallets: WalletSummary }>('/api/wallets'),
      () => localEngine.getWallets()
    ),

  getWalletLedger: (params?: { wallet_type?: string; limit?: number }) =>
    runMode(
      () => {
        const sp = new URLSearchParams();
        if (params?.wallet_type) sp.set('wallet_type', params.wallet_type);
        if (params?.limit) sp.set('limit', String(params.limit));
        const qs = sp.toString();
        return request<{ ledger: WalletLedgerEntry[]; wallets: WalletSummary }>(
          `/api/wallets/ledger${qs ? `?${qs}` : ''}`
        );
      },
      () => localEngine.getWalletLedger(params)
    ),

  adjustWallet: (body: {
    wallet_type: 'cash_drawer' | 'gcash_wallet';
    mode: 'add' | 'subtract' | 'set';
    amount: number;
    ref_type?: string;
    note?: string;
  }) =>
    runMode(
      () =>
        request<{ wallets: WalletSummary }>('/api/wallets/adjust', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => localEngine.adjustWallet(body)
    ),

  transferWallet: (body: {
    direction: 'cash_to_gcash' | 'gcash_to_cash';
    amount: number;
    transfer_fee?: number;
    note?: string;
  }) =>
    runMode(
      () =>
        request<{ wallets: WalletSummary }>('/api/wallets/transfer', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => localEngine.transferWallet(body)
    ),

  getReconciliations: () =>
    runMode(
      () =>
        request<{ reconciliations: ReconciliationRecord[] }>(
          '/api/wallets/reconciliations'
        ),
      () => localEngine.getReconciliations()
    ),

  reconcileWallets: (body: {
    counted_cash: number;
    counted_gcash: number;
    sync_balances: boolean;
    note?: string;
  }) =>
    runMode(
      () =>
        request<{ reconciliation: ReconciliationRecord; wallets: WalletSummary }>(
          '/api/wallets/reconcile',
          { method: 'POST', body: JSON.stringify(body) }
        ),
      () => localEngine.reconcileWallets(body)
    ),

  // Reports & Settings
  getReportSummary: (from: string, to: string) =>
    runMode(
      () =>
        request<{
          range: { from: string; to: string };
          wallets: { cash_drawer: number; gcash_wallet: number; combined: number };
          grocery: {
            txCount: number;
            totalSales: number;
            totalCost: number;
            grossProfit: number;
            cashSales: number;
            gcashSales: number;
            utangSales: number;
          };
          gcash: {
            txCount: number;
            cashInVolume: number;
            cashInCount: number;
            cashOutVolume: number;
            cashOutCount: number;
            eloadVolume: number;
            eloadCount: number;
            billsVolume: number;
            billsCount: number;
            feeProfit: number;
            cashInUtang: number;
          };
          combinedProfit: number;
          utang: {
            chargedInPeriod: number;
            collectedInPeriod: number;
            totalUnpaid: number;
            debtorsCount: number;
          };
          lowStockProducts: Product[];
          topItems: Array<{
            product_name: string;
            unit: string;
            total_qty: number;
            total_revenue: number;
            total_profit: number;
          }>;
        }>(
          `/api/reports/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
        ),
      () => localEngine.getReportSummary(from, to)
    ),

  getSettings: () =>
    runMode(
      () =>
        request<{
          settings: StoreSettings;
          network: { port: number; localhost: string; lanUrls: string[] };
          databasePath: string;
        }>('/api/settings'),
      () => localEngine.getSettings()
    ),

  updateSettings: (body: Partial<StoreSettings>) =>
    runMode(
      () =>
        request<{ settings: StoreSettings }>('/api/settings', {
          method: 'PUT',
          body: JSON.stringify(body),
        }),
      () => localEngine.updateSettings(body)
    ),

  resetTransactionsOnly: () =>
    runMode(
      () =>
        request<{ ok: boolean }>('/api/settings/reset-transactions', {
          method: 'POST',
        }),
      async () => {
        await localEngine.resetTransactionsKeepProducts();
        return { ok: true };
      }
    ),

  // Offline-capable client exports & JSON backup/restore
  async downloadSalesCsv(from: string, to: string) {
    const mode = await resolveStorageMode();
    if (mode === 'server') {
      window.location.href = `/api/reports/export/sales.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
      return;
    }
    const { sales } = await localEngine.getSales({ from, to, limit: 10000 });
    const headers = [
      'Receipt No', 'Date/Time', 'Status', 'Payment Method', 'Subtotal',
      'Discount', 'Total', 'Cost', 'Profit', 'Cash Paid', 'GCash Paid',
      'Utang', 'Customer', 'GCash Ref',
    ];
    const lines = [
      headers.join(','),
      ...sales.map((s) =>
        [
          s.receipt_no, s.created_at, s.status, s.payment_method, s.subtotal,
          s.discount, s.total_amount, s.total_cost, s.gross_profit, s.cash_paid,
          s.gcash_paid, s.utang_amount, s.customer_name ?? '', s.gcash_ref_no,
        ].map(csvEscape).join(',')
      ),
    ];
    triggerDownload(
      `sales-${localTodayISO()}.csv`,
      lines.join('\r\n'),
      'text/csv;charset=utf-8'
    );
  },

  async downloadInventoryCsv() {
    const mode = await resolveStorageMode();
    if (mode === 'server') {
      window.location.href = '/api/reports/export/inventory.csv';
      return;
    }
    const { products } = await localEngine.getProducts();
    const headers = [
      'Barcode', 'Name', 'Category', 'Unit', 'Cost Price', 'Selling Price',
      'Unit Profit', 'Stock Qty', 'Low Stock Threshold',
    ];
    const lines = [
      headers.join(','),
      ...products.map((p) =>
        [
          p.barcode ?? '', p.name, p.category, p.unit, p.cost_price,
          p.selling_price, roundMoney(p.selling_price - p.cost_price),
          p.stock_qty, p.low_stock_threshold,
        ].map(csvEscape).join(',')
      ),
    ];
    triggerDownload(
      `inventory-${localTodayISO()}.csv`,
      lines.join('\r\n'),
      'text/csv;charset=utf-8'
    );
  },

  async downloadJsonBackup() {
    const snapshot = await localEngine.getSnapshot();
    triggerDownload(
      `saripos-offline-backup-${localTodayISO()}.json`,
      JSON.stringify(snapshot, null, 2),
      'application/json'
    );
  },

  async restoreJsonBackup(file: File) {
    const text = await file.text();
    const parsed = JSON.parse(text);
    await localEngine.importSnapshot(parsed);
  },
};
