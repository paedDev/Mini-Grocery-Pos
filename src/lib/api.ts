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

export const api = {
  // Products
  getProducts: (params?: {
    q?: string;
    category?: string;
    lowStockOnly?: boolean;
    quickOnly?: boolean;
  }) => {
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
  getProductByBarcode: (code: string) =>
    request<{ product: Product }>(
      `/api/products/barcode/${encodeURIComponent(code)}`
    ),
  createProduct: (body: Partial<Product>) =>
    request<{ product: Product }>('/api/products', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateProduct: (id: number, body: Partial<Product>) =>
    request<{ product: Product }>(`/api/products/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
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
    request<{ product: Product }>(`/api/products/${id}/restock`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getProductMovements: (id: number) =>
    request<{ movements: StockMovement[] }>(`/api/products/${id}/movements`),
  deleteProduct: (id: number) =>
    request<{ ok: boolean }>(`/api/products/${id}`, { method: 'DELETE' }),
  seedDemoProducts: () =>
    request<{ ok: boolean; inserted: number }>('/api/products/seed-demo', {
      method: 'POST',
    }),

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
    request<{ sale: Sale; items: SaleItem[]; warnings: string[] }>(
      '/api/sales',
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
  getSales: (params?: { from?: string; to?: string; payment_method?: string; limit?: number }) => {
    const sp = new URLSearchParams();
    if (params?.from) sp.set('from', params.from);
    if (params?.to) sp.set('to', params.to);
    if (params?.payment_method) sp.set('payment_method', params.payment_method);
    if (params?.limit) sp.set('limit', String(params.limit));
    const qs = sp.toString();
    return request<{ sales: Sale[] }>(`/api/sales${qs ? `?${qs}` : ''}`);
  },
  getSaleById: (id: number) =>
    request<{ sale: Sale; items: SaleItem[] }>(`/api/sales/${id}`),
  voidSale: (id: number, reason?: string) =>
    request<{ sale: Sale }>(`/api/sales/${id}/void`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  // GCash
  getGcashBrackets: () =>
    request<{ brackets: GcashBracket[]; overflow_rate_percent: number }>(
      '/api/gcash/brackets'
    ),
  saveGcashBrackets: (brackets: GcashBracket[], overflow_rate_percent: number) =>
    request<{ brackets: GcashBracket[] }>('/api/gcash/brackets', {
      method: 'PUT',
      body: JSON.stringify({ brackets, overflow_rate_percent }),
    }),
  getGcashTransactions: (params?: { from?: string; to?: string; type?: string }) => {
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
        totalFeeProfit: number;
        cashInUtangTotal: number;
      };
    }>(`/api/gcash/transactions${qs ? `?${qs}` : ''}`);
  },
  createGcashTransaction: (body: {
    type: 'cash_in' | 'cash_out';
    amount: number;
    fee?: number;
    fee_mode?: 'deduct_from_payout' | 'included_in_gcash' | 'cash';
    payment_method?: 'cash' | 'utang';
    customer_id?: number | null;
    customer_name?: string;
    customer_mobile?: string;
    gcash_ref_no?: string;
    notes?: string;
  }) =>
    request<{ transaction: GcashTransaction; warnings: string[] }>(
      '/api/gcash/transactions',
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
  voidGcashTransaction: (id: number, reason?: string) =>
    request<{ transaction: GcashTransaction }>(
      `/api/gcash/transactions/${id}/void`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    ),

  // Utang / Customers
  getCustomers: (params?: { q?: string; withBalanceOnly?: boolean }) => {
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
  createCustomer: (body: {
    name: string;
    phone?: string;
    address_note?: string;
    credit_limit?: number | null;
    opening_balance?: number;
  }) =>
    request<{ customer: Customer }>('/api/customers', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateCustomer: (id: number, body: Partial<Customer>) =>
    request<{ customer: Customer }>(`/api/customers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  getCustomerLedger: (id: number) =>
    request<{ customer: Customer; ledger: UtangEntry[] }>(
      `/api/customers/${id}/ledger`
    ),
  recordUtangPayment: (
    id: number,
    body: { amount: number; payment_method: 'cash' | 'gcash'; note?: string }
  ) =>
    request<{
      customer: Customer;
      payment: UtangEntry;
      previous_balance: number;
    }>(`/api/customers/${id}/payment`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  addManualUtang: (id: number, body: { amount: number; note?: string }) =>
    request<{ customer: Customer; entry: UtangEntry }>(
      `/api/customers/${id}/charge`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),

  // Wallets & Reconciliation
  getWallets: () => request<{ wallets: WalletSummary }>('/api/wallets'),
  getWalletLedger: (params?: { wallet_type?: string; limit?: number }) => {
    const sp = new URLSearchParams();
    if (params?.wallet_type) sp.set('wallet_type', params.wallet_type);
    if (params?.limit) sp.set('limit', String(params.limit));
    const qs = sp.toString();
    return request<{ ledger: WalletLedgerEntry[]; wallets: WalletSummary }>(
      `/api/wallets/ledger${qs ? `?${qs}` : ''}`
    );
  },
  adjustWallet: (body: {
    wallet_type: 'cash_drawer' | 'gcash_wallet';
    mode: 'add' | 'subtract' | 'set';
    amount: number;
    ref_type?: string;
    note?: string;
  }) =>
    request<{ wallets: WalletSummary }>('/api/wallets/adjust', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  transferWallet: (body: {
    direction: 'cash_to_gcash' | 'gcash_to_cash';
    amount: number;
    transfer_fee?: number;
    note?: string;
  }) =>
    request<{ wallets: WalletSummary }>('/api/wallets/transfer', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getReconciliations: () =>
    request<{ reconciliations: ReconciliationRecord[] }>(
      '/api/wallets/reconciliations'
    ),
  reconcileWallets: (body: {
    counted_cash: number;
    counted_gcash: number;
    sync_balances: boolean;
    note?: string;
  }) =>
    request<{ reconciliation: ReconciliationRecord; wallets: WalletSummary }>(
      '/api/wallets/reconcile',
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),

  // Reports & Settings
  getReportSummary: (from: string, to: string) =>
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
  getSettings: () =>
    request<{
      settings: StoreSettings;
      network: { port: number; localhost: string; lanUrls: string[] };
      databasePath: string;
    }>('/api/settings'),
  updateSettings: (body: Partial<StoreSettings>) =>
    request<{ settings: StoreSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
};
