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
import { localTodayISO, roundMoney, roundQty } from './format';

const IDB_NAME = 'saripos_offline_db';
const IDB_STORE = 'state';
const IDB_KEY = 'snapshot_v1';

const DECIMAL_UNITS = new Set(['kg', 'g', 'l', 'L', 'ml', 'liter', 'liters']);

const DEFAULT_SETTINGS: StoreSettings = {
  store_name: 'SariPOS Mini Grocery',
  store_address: 'Philippines',
  store_phone: '0917-000-0000',
  receipt_width: '58mm',
  receipt_footer: 'Salamat po! Come again!',
  auto_open_receipt: 'true',
  gcash_overflow_rate_percent: '2',
  eload_default_fee: '3',
  bills_default_fee: '20',
  low_stock_default_threshold: '5',
};

const DEFAULT_BRACKETS: GcashBracket[] = [
  { id: 1, min_amount: 1, max_amount: 500, fee: 10, sort_order: 1 },
  { id: 2, min_amount: 500.01, max_amount: 1000, fee: 15, sort_order: 2 },
  { id: 3, min_amount: 1000.01, max_amount: 1500, fee: 20, sort_order: 3 },
  { id: 4, min_amount: 1500.01, max_amount: 2000, fee: 25, sort_order: 4 },
  { id: 5, min_amount: 2000.01, max_amount: 2500, fee: 30, sort_order: 5 },
  { id: 6, min_amount: 2500.01, max_amount: 3000, fee: 35, sort_order: 6 },
  { id: 7, min_amount: 3000.01, max_amount: 3500, fee: 40, sort_order: 7 },
  { id: 8, min_amount: 3500.01, max_amount: 4000, fee: 45, sort_order: 8 },
  { id: 9, min_amount: 4000.01, max_amount: 5000, fee: 50, sort_order: 9 },
  { id: 10, min_amount: 5000.01, max_amount: 10000, fee: 100, sort_order: 10 },
];

const DEMO_PRODUCTS = [
  { barcode: '4807770270017', name: 'Lucky Me Pancit Canton Original', category: 'Noodles', unit: 'pack', image_url: '/product-images/pancit-canton-original.jpg', allow_decimal: 0, is_quick_item: 1, cost_price: 12.5, selling_price: 16, stock_qty: 48, low_stock_threshold: 10 },
  { barcode: '4807770270024', name: 'Lucky Me Pancit Canton Calamansi', category: 'Noodles', unit: 'pack', image_url: '/product-images/pancit-canton-calamansi.jpg', allow_decimal: 0, is_quick_item: 1, cost_price: 12.5, selling_price: 16, stock_qty: 36, low_stock_threshold: 10 },
  { barcode: '4800016644801', name: 'C2 Green Tea Apple 355ml', category: 'Beverages', unit: 'bottle', image_url: '/product-images/green-tea-apple.jpg', allow_decimal: 0, is_quick_item: 1, cost_price: 16, selling_price: 22, stock_qty: 24, low_stock_threshold: 6 },
  { barcode: '4801981116010', name: 'Coca-Cola Mismo 295ml', category: 'Beverages', unit: 'bottle', image_url: '/product-images/cola-mismo.jpg', allow_decimal: 0, is_quick_item: 1, cost_price: 15, selling_price: 20, stock_qty: 30, low_stock_threshold: 8 },
  { barcode: '4800194114509', name: 'Argentina Corned Beef 150g', category: 'Canned Goods', unit: 'can', image_url: '/product-images/corned-beef.jpg', allow_decimal: 0, is_quick_item: 0, cost_price: 36, selling_price: 44, stock_qty: 18, low_stock_threshold: 5 },
  { barcode: '4800361390804', name: 'Bear Brand Fortified Swak 33g', category: 'Coffee & Milk', unit: 'sachet', image_url: '/product-images/milk-sachet.jpg', allow_decimal: 0, is_quick_item: 1, cost_price: 11, selling_price: 14, stock_qty: 40, low_stock_threshold: 12 },
  { barcode: '8996001600269', name: 'Kopiko Brown Coffee 27.5g', category: 'Coffee & Milk', unit: 'sachet', image_url: '/product-images/coffee-sachet.jpg', allow_decimal: 0, is_quick_item: 1, cost_price: 7.5, selling_price: 10, stock_qty: 50, low_stock_threshold: 15 },
  { barcode: '4800010075014', name: 'Silver Swan Soy Sauce 385ml', category: 'Condiments', unit: 'bottle', image_url: '/product-images/soy-sauce.jpg', allow_decimal: 0, is_quick_item: 0, cost_price: 21, selling_price: 27, stock_qty: 4, low_stock_threshold: 5 },
  { barcode: '4800092110511', name: 'SkyFlakes Crackers Single', category: 'Snacks', unit: 'pack', image_url: '/product-images/crackers.jpg', allow_decimal: 0, is_quick_item: 0, cost_price: 6.5, selling_price: 9, stock_qty: 32, low_stock_threshold: 10 },
  { barcode: null, name: 'Dinorado Rice (Per Kilo)', category: 'Rice & Grains', unit: 'kg', image_url: '/product-images/dinorado-rice.jpg', allow_decimal: 1, is_quick_item: 1, cost_price: 48, selling_price: 56, stock_qty: 25, low_stock_threshold: 5 },
  { barcode: null, name: 'Washed Sugar (Per Kilo)', category: 'Baking & Sugar', unit: 'kg', image_url: '/product-images/washed-sugar.jpg', allow_decimal: 1, is_quick_item: 1, cost_price: 68, selling_price: 80, stock_qty: 10, low_stock_threshold: 3 },
  { barcode: null, name: 'Fresh Egg (Medium)', category: 'Fresh & Eggs', unit: 'pcs', image_url: '/product-images/fresh-eggs.jpg', allow_decimal: 0, is_quick_item: 1, cost_price: 7, selling_price: 9, stock_qty: 60, low_stock_threshold: 15 },
];

export interface LocalDbState {
  version: number;
  counters: Record<string, number>;
  settings: StoreSettings;
  wallets: {
    cash_drawer: number;
    gcash_wallet: number;
    updated_at: { cash_drawer: string; gcash_wallet: string };
  };
  wallet_ledger: WalletLedgerEntry[];
  gcash_fee_brackets: GcashBracket[];
  products: Product[];
  stock_movements: StockMovement[];
  customers: Customer[];
  sales: Sale[];
  sale_items: SaleItem[];
  gcash_transactions: GcashTransaction[];
  utang_ledger: UtangEntry[];
  reconciliations: ReconciliationRecord[];
}

function localNowString(date = new Date()): string {
  const ds = localTodayISO();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${ds} ${hh}:${mm}:${ss}`;
}

function createEmptyState(): LocalDbState {
  const now = localNowString();
  return {
    version: 2,
    counters: {
      products: 0,
      stock_movements: 0,
      customers: 0,
      sales: 0,
      sale_items: 0,
      gcash_transactions: 0,
      utang_ledger: 0,
      wallet_ledger: 0,
      reconciliations: 0,
    },
    settings: { ...DEFAULT_SETTINGS },
    wallets: {
      cash_drawer: 0,
      gcash_wallet: 0,
      updated_at: { cash_drawer: now, gcash_wallet: now },
    },
    wallet_ledger: [],
    gcash_fee_brackets: DEFAULT_BRACKETS.map((b) => ({ ...b })),
    products: [],
    stock_movements: [],
    customers: [],
    sales: [],
    sale_items: [],
    gcash_transactions: [],
    utang_ledger: [],
    reconciliations: [],
  };
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB unavailable'));
  });
}

let cachedState: LocalDbState | null = null;

async function loadState(): Promise<LocalDbState> {
  if (cachedState) return cachedState;
  try {
    const db = await openIdb();
    const state = await new Promise<LocalDbState | undefined>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve(req.result as LocalDbState | undefined);
      req.onerror = () => reject(req.error);
    });
    if (state && typeof state === 'object') {
      const merged: LocalDbState = {
        ...createEmptyState(),
        ...state,
        settings: { ...DEFAULT_SETTINGS, ...(state.settings ?? {}) },
      };
      // One-time v1 -> v2 upgrade: auto-open print slip modal after Sale/GCash/Utang
      if ((state.version ?? 1) < 2) {
        merged.version = 2;
        merged.settings.auto_open_receipt = 'true';
        cachedState = merged;
        await saveState(merged);
        return cachedState;
      }
      cachedState = merged;
      return cachedState;
    }
  } catch {
    // fallback if IndexedDB fails
  }
  cachedState = createEmptyState();
  await saveState(cachedState);
  return cachedState;
}

async function saveState(state: LocalDbState): Promise<void> {
  cachedState = state;
  const db = await openIdb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(state, IDB_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function nextId(state: LocalDbState, key: string): number {
  state.counters[key] = (state.counters[key] ?? 0) + 1;
  return state.counters[key];
}

function nextReceiptNo(
  prefix: 'POS' | 'GC' | 'EL' | 'BL',
  existing: Array<{ receipt_no: string }>
): string {
  const ymd = localTodayISO().replace(/-/g, '');
  const matchPrefix = `${prefix}-${ymd}-`;
  let maxSeq = 0;
  for (const row of existing) {
    if (row.receipt_no.startsWith(matchPrefix)) {
      const n = Number(row.receipt_no.slice(matchPrefix.length));
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `${matchPrefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

function walletSummary(state: LocalDbState): WalletSummary {
  return {
    cash_drawer: roundMoney(state.wallets.cash_drawer),
    gcash_wallet: roundMoney(state.wallets.gcash_wallet),
    combined_total: roundMoney(
      state.wallets.cash_drawer + state.wallets.gcash_wallet
    ),
    updated_at: { ...state.wallets.updated_at },
  };
}

function adjustWalletInState(
  state: LocalDbState,
  walletType: 'cash_drawer' | 'gcash_wallet',
  delta: number,
  refType: string,
  refId: number | null,
  note: string,
  now: string
): number {
  const cleanDelta = roundMoney(delta);
  const nextBalance = roundMoney(state.wallets[walletType] + cleanDelta);
  state.wallets[walletType] = nextBalance;
  state.wallets.updated_at[walletType] = now;
  state.wallet_ledger.push({
    id: nextId(state, 'wallet_ledger'),
    wallet_type: walletType,
    delta: cleanDelta,
    balance_after: nextBalance,
    ref_type: refType,
    ref_id: refId,
    note,
    created_at: now,
  });
  return nextBalance;
}

function computeBracketFee(state: LocalDbState, amount: number): number {
  const clean = roundMoney(amount);
  if (clean <= 0) return 0;
  const sorted = [...state.gcash_fee_brackets].sort(
    (a, b) => a.min_amount - b.min_amount
  );
  for (const b of sorted) {
    if (clean >= b.min_amount && clean <= b.max_amount) {
      return roundMoney(b.fee);
    }
  }
  const pct = Number(state.settings.gcash_overflow_rate_percent || 2);
  return roundMoney(Math.ceil((clean * (Number.isFinite(pct) ? pct : 2)) / 100));
}

export const localEngine = {
  async getSnapshot(): Promise<LocalDbState> {
    return loadState();
  },

  async importSnapshot(raw: unknown): Promise<void> {
    if (!raw || typeof raw !== 'object') {
      throw new Error('Invalid backup file');
    }
    const obj = raw as Partial<LocalDbState>;
    if (!Array.isArray(obj.products) || !obj.wallets) {
      throw new Error('Backup JSON is missing required SariPOS data');
    }
    const merged: LocalDbState = {
      ...createEmptyState(),
      ...obj,
      settings: { ...DEFAULT_SETTINGS, ...(obj.settings ?? {}) },
    };
    await saveState(merged);
  },

  async resetTransactionsKeepProducts(): Promise<void> {
    const state = await loadState();
    const now = localNowString();
    state.wallets = {
      cash_drawer: 0,
      gcash_wallet: 0,
      updated_at: { cash_drawer: now, gcash_wallet: now },
    };
    state.wallet_ledger = [];
    state.sales = [];
    state.sale_items = [];
    state.gcash_transactions = [];
    state.utang_ledger = [];
    state.reconciliations = [];
    state.customers = state.customers.map((c) => ({
      ...c,
      current_balance: 0,
      updated_at: now,
    }));
    await saveState(state);
  },

  async getProducts(params?: {
    q?: string;
    category?: string;
    lowStockOnly?: boolean;
    quickOnly?: boolean;
  }) {
    const state = await loadState();
    const active = state.products.filter((p) => p.is_active === 1);
    const categories = Array.from(new Set(active.map((p) => p.category))).sort();

    const summary: ProductSummary = {
      totalSkus: active.length,
      lowStockCount: active.filter((p) => p.stock_qty <= p.low_stock_threshold)
        .length,
      outOfStockCount: active.filter((p) => p.stock_qty <= 0).length,
      totalCostValue: roundMoney(
        active.reduce(
          (sum, p) => sum + (p.stock_qty > 0 ? p.stock_qty * p.cost_price : 0),
          0
        )
      ),
      totalRetailValue: roundMoney(
        active.reduce(
          (sum, p) =>
            sum + (p.stock_qty > 0 ? p.stock_qty * p.selling_price : 0),
          0
        )
      ),
    };

    const q = String(params?.q ?? '').trim().toLowerCase();
    const filtered = active
      .filter((p) => {
        if (params?.category && params.category !== 'All' && p.category !== params.category)
          return false;
        if (params?.lowStockOnly && p.stock_qty > p.low_stock_threshold) return false;
        if (params?.quickOnly && p.is_quick_item !== 1) return false;
        if (q) {
          return (
            p.name.toLowerCase().includes(q) ||
            (p.barcode && p.barcode.toLowerCase().includes(q)) ||
            p.category.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.is_quick_item - a.is_quick_item || a.name.localeCompare(b.name));

    return { products: filtered, categories, summary };
  },

  async getProductByBarcode(code: string) {
    const state = await loadState();
    const found = state.products.find(
      (p) => p.is_active === 1 && p.barcode === code.trim()
    );
    if (!found) throw new Error('Product not found');
    return { product: found };
  },

  async createProduct(body: Partial<Product>) {
    const state = await loadState();
    const name = String(body.name ?? '').trim();
    if (!name) throw new Error('Product name is required');
    const barcode = String(body.barcode ?? '').trim() || null;
    if (barcode) {
      const dup = state.products.find(
        (p) => p.is_active === 1 && p.barcode === barcode
      );
      if (dup) throw new Error(`Barcode "${barcode}" is already assigned to "${dup.name}"`);
    }

    const now = localNowString();
    const unit = String(body.unit ?? 'pcs').trim() || 'pcs';
    const stockQty = roundQty(Number(body.stock_qty ?? 0));
    const costPrice = roundMoney(Number(body.cost_price ?? 0));
    const product: Product = {
      id: nextId(state, 'products'),
      barcode,
      name,
      category: String(body.category ?? 'General').trim() || 'General',
      unit,
      image_url: String(body.image_url ?? '').trim() || null,
      allow_decimal:
        body.allow_decimal !== undefined
          ? body.allow_decimal ? 1 : 0
          : DECIMAL_UNITS.has(unit) ? 1 : 0,
      is_quick_item: body.is_quick_item ? 1 : 0,
      cost_price: costPrice,
      selling_price: roundMoney(Number(body.selling_price ?? 0)),
      stock_qty: stockQty,
      low_stock_threshold: roundQty(Number(body.low_stock_threshold ?? 5)),
      is_active: 1,
      created_at: now,
      updated_at: now,
    };
    state.products.push(product);
    if (stockQty !== 0) {
      state.stock_movements.push({
        id: nextId(state, 'stock_movements'),
        product_id: product.id,
        delta: stockQty,
        balance_after: stockQty,
        reason: 'opening',
        unit_cost: costPrice,
        ref_id: null,
        note: 'Initial stock',
        created_at: now,
      });
    }
    await saveState(state);
    return { product };
  },

  async updateProduct(id: number, body: Partial<Product>) {
    const state = await loadState();
    const idx = state.products.findIndex((p) => p.id === id && p.is_active === 1);
    if (idx < 0) throw new Error('Product not found');
    const existing = state.products[idx];

    const barcode =
      body.barcode !== undefined
        ? String(body.barcode ?? '').trim() || null
        : existing.barcode;
    if (barcode && barcode !== existing.barcode) {
      const dup = state.products.find(
        (p) => p.is_active === 1 && p.id !== id && p.barcode === barcode
      );
      if (dup) throw new Error(`Barcode "${barcode}" is already assigned to "${dup.name}"`);
    }

    const now = localNowString();
    const nextStock =
      body.stock_qty !== undefined
        ? roundQty(Number(body.stock_qty))
        : existing.stock_qty;
    const costPrice =
      body.cost_price !== undefined
        ? roundMoney(Number(body.cost_price))
        : existing.cost_price;

    const updated: Product = {
      ...existing,
      barcode,
      name: body.name !== undefined ? String(body.name).trim() || existing.name : existing.name,
      category:
        body.category !== undefined
          ? String(body.category).trim() || 'General'
          : existing.category,
      unit: body.unit !== undefined ? String(body.unit).trim() || 'pcs' : existing.unit,
      image_url:
        body.image_url !== undefined
          ? String(body.image_url ?? '').trim() || null
          : existing.image_url,
      allow_decimal:
        body.allow_decimal !== undefined
          ? body.allow_decimal ? 1 : 0
          : existing.allow_decimal,
      is_quick_item:
        body.is_quick_item !== undefined
          ? body.is_quick_item ? 1 : 0
          : existing.is_quick_item,
      cost_price: costPrice,
      selling_price:
        body.selling_price !== undefined
          ? roundMoney(Number(body.selling_price))
          : existing.selling_price,
      stock_qty: nextStock,
      low_stock_threshold:
        body.low_stock_threshold !== undefined
          ? roundQty(Number(body.low_stock_threshold))
          : existing.low_stock_threshold,
      updated_at: now,
    };

    state.products[idx] = updated;
    const diff = roundQty(nextStock - existing.stock_qty);
    if (diff !== 0) {
      state.stock_movements.push({
        id: nextId(state, 'stock_movements'),
        product_id: id,
        delta: diff,
        balance_after: nextStock,
        reason: 'adjustment',
        unit_cost: costPrice,
        ref_id: null,
        note: 'Edited in product form',
        created_at: now,
      });
    }
    await saveState(state);
    return { product: updated };
  },

  async restockProduct(
    id: number,
    body: {
      mode: 'add' | 'set';
      qty: number;
      reason?: string;
      unit_cost?: number;
      note?: string;
    }
  ) {
    const state = await loadState();
    const product = state.products.find((p) => p.id === id && p.is_active === 1);
    if (!product) throw new Error('Product not found');
    const now = localNowString();

    let nextStock = product.stock_qty;
    let delta = 0;
    if (body.mode === 'set') {
      nextStock = roundQty(Number(body.qty));
      delta = roundQty(nextStock - product.stock_qty);
    } else {
      delta = roundQty(Number(body.qty));
      if (delta === 0) throw new Error('Quantity change cannot be zero');
      nextStock = roundQty(product.stock_qty + delta);
    }

    const unitCost =
      body.unit_cost !== undefined
        ? roundMoney(Number(body.unit_cost))
        : product.cost_price;
    product.stock_qty = nextStock;
    product.cost_price = unitCost;
    product.updated_at = now;

    state.stock_movements.push({
      id: nextId(state, 'stock_movements'),
      product_id: id,
      delta,
      balance_after: nextStock,
      reason: body.reason || (body.mode === 'set' ? 'recount' : 'restock'),
      unit_cost: unitCost,
      ref_id: null,
      note: body.note || body.reason || 'restock',
      created_at: now,
    });
    await saveState(state);
    return { product };
  },

  async getProductMovements(id: number) {
    const state = await loadState();
    const movements = state.stock_movements
      .filter((m) => m.product_id === id)
      .sort((a, b) => b.id - a.id)
      .slice(0, 50);
    return { movements };
  },

  async deleteProduct(id: number) {
    const state = await loadState();
    const product = state.products.find((p) => p.id === id && p.is_active === 1);
    if (!product) throw new Error('Product not found');
    product.is_active = 0;
    product.barcode = null;
    product.updated_at = localNowString();
    await saveState(state);
    return { ok: true };
  },

  async seedDemoProducts() {
    const state = await loadState();
    const now = localNowString();
    let inserted = 0;
    for (const item of DEMO_PRODUCTS) {
      const existing = state.products.find(
        (p) =>
          p.is_active === 1 &&
          (item.barcode ? p.barcode === item.barcode : p.name === item.name)
      );
      if (existing) {
        if (!existing.image_url && item.image_url) {
          existing.image_url = item.image_url;
        }
        continue;
      }
      const p: Product = {
        id: nextId(state, 'products'),
        ...item,
        is_active: 1,
        created_at: now,
        updated_at: now,
      };
      state.products.push(p);
      state.stock_movements.push({
        id: nextId(state, 'stock_movements'),
        product_id: p.id,
        delta: p.stock_qty,
        balance_after: p.stock_qty,
        reason: 'opening',
        unit_cost: p.cost_price,
        ref_id: null,
        note: 'Sample store item',
        created_at: now,
      });
      inserted++;
    }
    await saveState(state);
    return { ok: true, inserted };
  },

  async createSale(body: {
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
  }) {
    const state = await loadState();
    if (!body.items.length) throw new Error('Cart cannot be empty');

    const now = localNowString();
    const warnings: string[] = [];
    let subtotal = 0;
    let totalCost = 0;

    const resolvedItems: Array<Omit<SaleItem, 'id' | 'sale_id'>> = [];
    for (const item of body.items) {
      const qty = roundQty(Number(item.qty));
      if (qty <= 0) throw new Error('Item quantity must be greater than 0');
      const product = state.products.find(
        (p) => p.id === item.product_id && p.is_active === 1
      );
      if (!product) throw new Error(`Product #${item.product_id} not found`);

      const unitPrice = roundMoney(
        item.unit_price !== undefined ? Number(item.unit_price) : product.selling_price
      );
      const unitCost = roundMoney(product.cost_price);
      const lineTotal = roundMoney(qty * unitPrice);
      const lineCost = roundMoney(qty * unitCost);
      const lineProfit = roundMoney(lineTotal - lineCost);
      subtotal = roundMoney(subtotal + lineTotal);
      totalCost = roundMoney(totalCost + lineCost);

      resolvedItems.push({
        product_id: product.id,
        product_name: product.name,
        barcode: product.barcode,
        unit: product.unit,
        qty,
        unit_price: unitPrice,
        unit_cost: unitCost,
        line_total: lineTotal,
        line_profit: lineProfit,
      });
    }

    const discount = Math.min(
      subtotal,
      Math.max(0, roundMoney(Number(body.discount ?? 0)))
    );
    const totalAmount = roundMoney(subtotal - discount);
    const grossProfit = roundMoney(totalAmount - totalCost);

    let cashPaid = 0;
    let gcashPaid = 0;
    let utangAmount = 0;
    let amountTendered = 0;
    let changeDue = 0;

    if (body.payment_method === 'cash') {
      cashPaid = totalAmount;
      amountTendered = roundMoney(Number(body.amount_tendered ?? totalAmount));
      if (amountTendered < totalAmount) {
        throw new Error('Cash tendered is less than total amount');
      }
      changeDue = roundMoney(amountTendered - totalAmount);
    } else if (body.payment_method === 'gcash') {
      gcashPaid = totalAmount;
      amountTendered = totalAmount;
    } else if (body.payment_method === 'utang') {
      utangAmount = totalAmount;
    } else {
      cashPaid = Math.max(0, roundMoney(Number(body.cash_paid ?? 0)));
      gcashPaid = Math.max(0, roundMoney(Number(body.gcash_paid ?? 0)));
      utangAmount =
        body.utang_amount !== undefined
          ? Math.max(0, roundMoney(Number(body.utang_amount)))
          : Math.max(0, roundMoney(totalAmount - cashPaid - gcashPaid));
      amountTendered = cashPaid;
    }

    let customer: Customer | undefined;
    if (utangAmount > 0 || body.customer_id) {
      if (utangAmount > 0 && !body.customer_id) {
        throw new Error('Customer is required for Utang transactions');
      }
      customer = state.customers.find((c) => c.id === body.customer_id);
      if (body.customer_id && !customer) {
        throw new Error('Selected customer not found');
      }
    }

    const saleId = nextId(state, 'sales');
    const receiptNo = nextReceiptNo('POS', state.sales);
    const sale: Sale = {
      id: saleId,
      receipt_no: receiptNo,
      payment_method: body.payment_method,
      subtotal,
      discount,
      total_amount: totalAmount,
      total_cost: totalCost,
      gross_profit: grossProfit,
      cash_paid: cashPaid,
      gcash_paid: gcashPaid,
      utang_amount: utangAmount,
      amount_tendered: amountTendered,
      change_due: changeDue,
      customer_id: customer?.id ?? null,
      customer_name: customer?.name ?? null,
      customer_phone: customer?.phone ?? null,
      gcash_ref_no: String(body.gcash_ref_no ?? '').trim(),
      status: 'completed',
      notes: String(body.notes ?? '').trim(),
      created_at: now,
    };
    state.sales.push(sale);

    const savedItems: SaleItem[] = [];
    for (const ri of resolvedItems) {
      const si: SaleItem = {
        id: nextId(state, 'sale_items'),
        sale_id: saleId,
        ...ri,
      };
      state.sale_items.push(si);
      savedItems.push(si);

      if (ri.product_id) {
        const prod = state.products.find((p) => p.id === ri.product_id);
        if (prod) {
          prod.stock_qty = roundQty(prod.stock_qty - ri.qty);
          prod.updated_at = now;
          state.stock_movements.push({
            id: nextId(state, 'stock_movements'),
            product_id: prod.id,
            delta: roundQty(-ri.qty),
            balance_after: prod.stock_qty,
            reason: 'sale',
            unit_cost: ri.unit_cost,
            ref_id: saleId,
            note: `Sale ${receiptNo}`,
            created_at: now,
          });
          if (prod.stock_qty < 0) {
            warnings.push(
              `${prod.name} stock is now ${prod.stock_qty} ${prod.unit} (needs recount/restock)`
            );
          }
        }
      }
    }

    if (cashPaid > 0) {
      adjustWalletInState(
        state,
        'cash_drawer',
        cashPaid,
        'sale',
        saleId,
        `Grocery sale ${receiptNo}`,
        now
      );
    }
    if (gcashPaid > 0) {
      adjustWalletInState(
        state,
        'gcash_wallet',
        gcashPaid,
        'sale',
        saleId,
        `Grocery sale ${receiptNo}`,
        now
      );
    }
    if (utangAmount > 0 && customer) {
      customer.current_balance = roundMoney(customer.current_balance + utangAmount);
      customer.updated_at = now;
      state.utang_ledger.push({
        id: nextId(state, 'utang_ledger'),
        customer_id: customer.id,
        type: 'charge',
        amount: utangAmount,
        balance_after: customer.current_balance,
        payment_method: null,
        sale_id: saleId,
        gcash_tx_id: null,
        note: `Grocery purchase ${receiptNo}`,
        created_at: now,
      });
      if (
        customer.credit_limit !== null &&
        customer.credit_limit > 0 &&
        customer.current_balance > customer.credit_limit
      ) {
        warnings.push(
          `${customer.name}'s balance (₱${customer.current_balance.toFixed(2)}) exceeded credit limit (₱${customer.credit_limit.toFixed(2)})`
        );
      }
    }

    await saveState(state);
    return { sale, items: savedItems, warnings };
  },

  async getSales(params?: {
    from?: string;
    to?: string;
    payment_method?: string;
    limit?: number;
  }) {
    const state = await loadState();
    const limit = params?.limit ?? 100;
    const filtered = state.sales
      .filter((s) => {
        const d = s.created_at.slice(0, 10);
        if (params?.from && d < params.from) return false;
        if (params?.to && d > params.to) return false;
        if (
          params?.payment_method &&
          params.payment_method !== 'all' &&
          s.payment_method !== params.payment_method
        )
          return false;
        return true;
      })
      .sort((a, b) => b.id - a.id)
      .slice(0, limit)
      .map((s) => ({
        ...s,
        customer_name:
          state.customers.find((c) => c.id === s.customer_id)?.name ?? s.customer_name ?? null,
      }));
    return { sales: filtered };
  },

  async getSaleById(id: number) {
    const state = await loadState();
    const sale = state.sales.find((s) => s.id === id);
    if (!sale) throw new Error('Sale not found');
    const items = state.sale_items.filter((i) => i.sale_id === id);
    return { sale, items };
  },

  async voidSale(id: number, reason = 'Voided by store') {
    const state = await loadState();
    const sale = state.sales.find((s) => s.id === id);
    if (!sale) throw new Error('Sale not found');
    if (sale.status === 'voided') throw new Error('Sale is already voided');

    const now = localNowString();
    sale.status = 'voided';
    sale.notes = [sale.notes, `VOID: ${reason}`].filter(Boolean).join(' | ');

    for (const item of state.sale_items.filter((i) => i.sale_id === id)) {
      if (item.product_id) {
        const prod = state.products.find((p) => p.id === item.product_id);
        if (prod) {
          prod.stock_qty = roundQty(prod.stock_qty + item.qty);
          prod.updated_at = now;
          state.stock_movements.push({
            id: nextId(state, 'stock_movements'),
            product_id: prod.id,
            delta: item.qty,
            balance_after: prod.stock_qty,
            reason: 'void',
            unit_cost: item.unit_cost,
            ref_id: id,
            note: `Void sale ${sale.receipt_no}`,
            created_at: now,
          });
        }
      }
    }

    if (sale.cash_paid > 0) {
      adjustWalletInState(
        state,
        'cash_drawer',
        -sale.cash_paid,
        'void_sale',
        id,
        `Void sale ${sale.receipt_no}`,
        now
      );
    }
    if (sale.gcash_paid > 0) {
      adjustWalletInState(
        state,
        'gcash_wallet',
        -sale.gcash_paid,
        'void_sale',
        id,
        `Void sale ${sale.receipt_no}`,
        now
      );
    }
    if (sale.utang_amount > 0 && sale.customer_id) {
      const cust = state.customers.find((c) => c.id === sale.customer_id);
      if (cust) {
        cust.current_balance = roundMoney(cust.current_balance - sale.utang_amount);
        cust.updated_at = now;
        state.utang_ledger.push({
          id: nextId(state, 'utang_ledger'),
          customer_id: cust.id,
          type: 'void_reversal',
          amount: sale.utang_amount,
          balance_after: cust.current_balance,
          payment_method: null,
          sale_id: id,
          gcash_tx_id: null,
          note: `Voided sale ${sale.receipt_no}`,
          created_at: now,
        });
      }
    }

    await saveState(state);
    return { sale };
  },

  async getGcashBrackets() {
    const state = await loadState();
    return {
      brackets: [...state.gcash_fee_brackets].sort(
        (a, b) => a.min_amount - b.min_amount
      ),
      overflow_rate_percent: Number(
        state.settings.gcash_overflow_rate_percent || 2
      ),
    };
  },

  async saveGcashBrackets(brackets: GcashBracket[], overflowRate: number) {
    const state = await loadState();
    if (!brackets.length) throw new Error('At least one fee bracket is required');
    state.gcash_fee_brackets = brackets.map((b, i) => ({
      id: i + 1,
      min_amount: roundMoney(b.min_amount),
      max_amount: roundMoney(b.max_amount),
      fee: roundMoney(b.fee),
      sort_order: i + 1,
    }));
    state.settings.gcash_overflow_rate_percent = String(overflowRate);
    await saveState(state);
    return { brackets: state.gcash_fee_brackets };
  },

  async getGcashTransactions(params?: {
    from?: string;
    to?: string;
    type?: string;
  }) {
    const state = await loadState();
    const filtered = state.gcash_transactions
      .filter((t) => {
        const d = t.created_at.slice(0, 10);
        if (params?.from && d < params.from) return false;
        if (params?.to && d > params.to) return false;
        if (params?.type && params.type !== 'all' && t.type !== params.type)
          return false;
        return true;
      })
      .sort((a, b) => b.id - a.id);

    const completed = filtered.filter((t) => t.status === 'completed');
    return {
      transactions: filtered,
      summary: {
        txCount: completed.length,
        cashInVolume: roundMoney(
          completed
            .filter((t) => t.type === 'cash_in')
            .reduce((s, t) => s + t.amount, 0)
        ),
        cashOutVolume: roundMoney(
          completed
            .filter((t) => t.type === 'cash_out')
            .reduce((s, t) => s + t.amount, 0)
        ),
        eloadVolume: roundMoney(
          completed
            .filter((t) => t.type === 'eload')
            .reduce((s, t) => s + t.amount, 0)
        ),
        billsVolume: roundMoney(
          completed
            .filter((t) => t.type === 'bills')
            .reduce((s, t) => s + t.amount, 0)
        ),
        totalFeeProfit: roundMoney(completed.reduce((s, t) => s + t.fee, 0)),
        cashInUtangTotal: roundMoney(
          completed.reduce((s, t) => s + t.utang_amount, 0)
        ),
      },
    };
  },

  async createGcashTransaction(body: {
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
  }) {
    const state = await loadState();
    const amount = roundMoney(Number(body.amount));
    if (amount <= 0) throw new Error('Amount must be greater than 0');
    const defaultFee =
      body.type === 'eload'
        ? roundMoney(Number(state.settings.eload_default_fee ?? 3))
        : body.type === 'bills'
          ? roundMoney(Number(state.settings.bills_default_fee ?? 20))
          : computeBracketFee(state, amount);
    const fee =
      body.fee !== undefined ? roundMoney(Number(body.fee)) : defaultFee;

    const now = localNowString();
    const warnings: string[] = [];
    let paymentMethod: 'cash' | 'utang' = 'cash';
    let feeMode: GcashTransaction['fee_mode'] = 'cash';
    let cashDelta = 0;
    let gcashDelta = 0;
    let utangAmount = 0;

    if (
      body.type === 'cash_in' ||
      body.type === 'eload' ||
      body.type === 'bills'
    ) {
      const typeName =
        body.type === 'eload'
          ? 'E-Load'
          : body.type === 'bills'
            ? 'Bills Payment'
            : 'GCash Cash In';
      if (body.payment_method === 'utang') {
        if (!body.customer_id)
          throw new Error(`Customer is required for ${typeName} on Utang`);
        paymentMethod = 'utang';
        feeMode = 'utang';
        cashDelta = 0;
        gcashDelta = -amount;
        utangAmount = roundMoney(amount + fee);
      } else {
        cashDelta = roundMoney(amount + fee);
        gcashDelta = -amount;
      }
    } else {
      if (body.fee_mode === 'included_in_gcash') {
        feeMode = 'included_in_gcash';
        gcashDelta = roundMoney(amount + fee);
        cashDelta = -amount;
      } else {
        feeMode = 'deduct_from_payout';
        if (fee > amount)
          throw new Error('Fee cannot exceed principal amount when deducted');
        gcashDelta = amount;
        cashDelta = -roundMoney(amount - fee);
      }
    }

    const customer = body.customer_id
      ? state.customers.find((c) => c.id === body.customer_id)
      : undefined;
    if (body.customer_id && !customer) throw new Error('Customer not found');

    const serviceProvider = String(body.service_provider ?? '').trim();
    const promoOrBiller = String(body.promo_or_biller ?? '').trim();
    const accountNumber = String(body.account_number ?? '').trim();
    const accountName = String(body.account_name ?? '').trim();
    const billEmail = String(body.bill_email ?? '').trim();
    const ecpayRefNo = String(body.ecpay_ref_no ?? '').trim();
    const dueDate = String(body.due_date ?? '').trim();

    const txId = nextId(state, 'gcash_transactions');
    const prefix =
      body.type === 'eload' ? 'EL' : body.type === 'bills' ? 'BL' : 'GC';
    const receiptNo = nextReceiptNo(prefix, state.gcash_transactions);
    const tx: GcashTransaction = {
      id: txId,
      receipt_no: receiptNo,
      type: body.type,
      amount,
      fee,
      fee_mode: feeMode,
      payment_method: paymentMethod,
      cash_drawer_delta: cashDelta,
      gcash_wallet_delta: gcashDelta,
      utang_amount: utangAmount,
      customer_id: customer?.id ?? null,
      customer_name:
        String(body.customer_name ?? '').trim() ||
        accountName ||
        customer?.name ||
        '',
      linked_customer_name: customer?.name ?? null,
      customer_mobile: String(body.customer_mobile ?? '').trim(),
      gcash_ref_no: String(body.gcash_ref_no ?? '').trim(),
      service_provider: serviceProvider,
      promo_or_biller: promoOrBiller,
      account_number: accountNumber,
      account_name: accountName,
      bill_email: billEmail,
      ecpay_ref_no: ecpayRefNo,
      due_date: dueDate,
      notes: String(body.notes ?? '').trim(),
      status: 'completed',
      created_at: now,
    };
    state.gcash_transactions.push(tx);

    const refType =
      body.type === 'eload'
        ? 'eload'
        : body.type === 'bills'
          ? 'bills_payment'
          : body.type === 'cash_in'
            ? 'gcash_cash_in'
            : 'gcash_cash_out';
    const label =
      body.type === 'eload'
        ? `E-Load ${receiptNo}${serviceProvider ? ` (${serviceProvider})` : ''}${paymentMethod === 'utang' ? ' [Utang]' : ''}`
        : body.type === 'bills'
          ? `Bills ${receiptNo}${promoOrBiller ? ` (${promoOrBiller})` : ''}${paymentMethod === 'utang' ? ' [Utang]' : ''}`
          : body.type === 'cash_in'
            ? `GCash Cash In ${receiptNo}${paymentMethod === 'utang' ? ' (Utang)' : ''}`
            : `GCash Cash Out ${receiptNo}`;

    if (cashDelta !== 0) {
      const bal = adjustWalletInState(
        state,
        'cash_drawer',
        cashDelta,
        refType,
        txId,
        label,
        now
      );
      if (bal < 0)
        warnings.push(`Cash drawer balance is negative (₱${bal.toFixed(2)}).`);
    }
    if (gcashDelta !== 0) {
      const bal = adjustWalletInState(
        state,
        'gcash_wallet',
        gcashDelta,
        refType,
        txId,
        label,
        now
      );
      if (bal < 0)
        warnings.push(`GCash wallet balance is negative (₱${bal.toFixed(2)}).`);
    }
    if (utangAmount > 0 && customer) {
      customer.current_balance = roundMoney(customer.current_balance + utangAmount);
      customer.updated_at = now;
      state.utang_ledger.push({
        id: nextId(state, 'utang_ledger'),
        customer_id: customer.id,
        type: 'charge',
        amount: utangAmount,
        balance_after: customer.current_balance,
        payment_method: null,
        sale_id: null,
        gcash_tx_id: txId,
        note: `${label} (₱${amount.toFixed(2)} + ₱${fee.toFixed(2)} fee)`,
        created_at: now,
      });
    }

    await saveState(state);
    return { transaction: tx, warnings };
  },

  async voidGcashTransaction(id: number, reason = 'Voided by store') {
    const state = await loadState();
    const tx = state.gcash_transactions.find((t) => t.id === id);
    if (!tx) throw new Error('GCash transaction not found');
    if (tx.status === 'voided') throw new Error('Transaction already voided');

    const now = localNowString();
    tx.status = 'voided';
    tx.notes = [tx.notes, `VOID: ${reason}`].filter(Boolean).join(' | ');

    if (tx.cash_drawer_delta !== 0) {
      adjustWalletInState(
        state,
        'cash_drawer',
        -tx.cash_drawer_delta,
        'void_gcash',
        id,
        `Void GCash ${tx.receipt_no}`,
        now
      );
    }
    if (tx.gcash_wallet_delta !== 0) {
      adjustWalletInState(
        state,
        'gcash_wallet',
        -tx.gcash_wallet_delta,
        'void_gcash',
        id,
        `Void GCash ${tx.receipt_no}`,
        now
      );
    }
    if (tx.utang_amount > 0 && tx.customer_id) {
      const cust = state.customers.find((c) => c.id === tx.customer_id);
      if (cust) {
        cust.current_balance = roundMoney(cust.current_balance - tx.utang_amount);
        cust.updated_at = now;
        state.utang_ledger.push({
          id: nextId(state, 'utang_ledger'),
          customer_id: cust.id,
          type: 'void_reversal',
          amount: tx.utang_amount,
          balance_after: cust.current_balance,
          payment_method: null,
          sale_id: null,
          gcash_tx_id: id,
          note: `Voided GCash Cash In ${tx.receipt_no}`,
          created_at: now,
        });
      }
    }

    await saveState(state);
    return { transaction: tx };
  },

  async getCustomers(params?: { q?: string; withBalanceOnly?: boolean }) {
    const state = await loadState();
    const today = localTodayISO();
    const q = String(params?.q ?? '').trim().toLowerCase();

    const enriched = state.customers.map((c) => {
      const rows = state.utang_ledger.filter((u) => u.customer_id === c.id);
      const payments = rows.filter((u) => u.type === 'payment');
      const charges = rows.filter(
        (u) => u.type === 'charge' || u.type === 'manual_charge'
      );
      return {
        ...c,
        last_payment_at: payments.length
          ? payments[payments.length - 1].created_at
          : null,
        first_charge_at: charges.length ? charges[0].created_at : null,
        last_activity_at: rows.length ? rows[rows.length - 1].created_at : null,
      };
    });

    const filtered = enriched
      .filter((c) => {
        if (params?.withBalanceOnly && c.current_balance <= 0) return false;
        if (q) {
          return (
            c.name.toLowerCase().includes(q) ||
            c.phone.toLowerCase().includes(q) ||
            c.address_note.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort(
        (a, b) =>
          b.current_balance - a.current_balance || a.name.localeCompare(b.name)
      );

    const collectedToday = roundMoney(
      state.utang_ledger
        .filter(
          (u) => u.type === 'payment' && u.created_at.slice(0, 10) === today
        )
        .reduce((s, u) => s + u.amount, 0)
    );

    return {
      customers: filtered,
      summary: {
        totalReceivable: roundMoney(
          state.customers
            .filter((c) => c.current_balance > 0)
            .reduce((s, c) => s + c.current_balance, 0)
        ),
        debtorsCount: state.customers.filter((c) => c.current_balance > 0).length,
        totalCustomers: state.customers.length,
        collectedToday,
      },
    };
  },

  async createCustomer(body: {
    name: string;
    phone?: string;
    address_note?: string;
    credit_limit?: number | null;
    opening_balance?: number;
  }) {
    const state = await loadState();
    const name = String(body.name ?? '').trim();
    if (!name) throw new Error('Customer name is required');
    const now = localNowString();
    const opening = Math.max(0, roundMoney(Number(body.opening_balance ?? 0)));
    const customer: Customer = {
      id: nextId(state, 'customers'),
      name,
      phone: String(body.phone ?? '').trim(),
      address_note: String(body.address_note ?? '').trim(),
      credit_limit:
        body.credit_limit !== undefined && body.credit_limit !== null
          ? Math.max(0, roundMoney(Number(body.credit_limit)))
          : null,
      current_balance: opening,
      created_at: now,
      updated_at: now,
    };
    state.customers.push(customer);
    if (opening > 0) {
      state.utang_ledger.push({
        id: nextId(state, 'utang_ledger'),
        customer_id: customer.id,
        type: 'manual_charge',
        amount: opening,
        balance_after: opening,
        payment_method: null,
        sale_id: null,
        gcash_tx_id: null,
        note: 'Opening Utang balance',
        created_at: now,
      });
    }
    await saveState(state);
    return { customer };
  },

  async updateCustomer(id: number, body: Partial<Customer>) {
    const state = await loadState();
    const customer = state.customers.find((c) => c.id === id);
    if (!customer) throw new Error('Customer not found');
    if (body.name !== undefined) customer.name = String(body.name).trim() || customer.name;
    if (body.phone !== undefined) customer.phone = String(body.phone).trim();
    if (body.address_note !== undefined)
      customer.address_note = String(body.address_note).trim();
    if (body.credit_limit !== undefined)
      customer.credit_limit =
        body.credit_limit === null ? null : Math.max(0, roundMoney(body.credit_limit));
    customer.updated_at = localNowString();
    await saveState(state);
    return { customer };
  },

  async getCustomerLedger(id: number) {
    const state = await loadState();
    const customer = state.customers.find((c) => c.id === id);
    if (!customer) throw new Error('Customer not found');
    const ledger = state.utang_ledger
      .filter((u) => u.customer_id === id)
      .sort((a, b) => b.id - a.id)
      .slice(0, 200)
      .map((u) => ({
        ...u,
        sale_receipt_no: u.sale_id
          ? state.sales.find((s) => s.id === u.sale_id)?.receipt_no ?? null
          : null,
        gcash_receipt_no: u.gcash_tx_id
          ? state.gcash_transactions.find((g) => g.id === u.gcash_tx_id)?.receipt_no ??
            null
          : null,
        sale_items: u.sale_id
          ? state.sale_items
              .filter((si) => si.sale_id === u.sale_id)
              .map((si) => ({
                product_name: si.product_name,
                qty: si.qty,
                unit: si.unit,
                line_total: si.line_total,
              }))
          : undefined,
      }));
    return { customer, ledger };
  },

  async recordUtangPayment(
    id: number,
    body: { amount: number; payment_method: 'cash' | 'gcash'; note?: string }
  ) {
    const state = await loadState();
    const customer = state.customers.find((c) => c.id === id);
    if (!customer) throw new Error('Customer not found');
    const amount = roundMoney(Number(body.amount));
    if (amount <= 0) throw new Error('Payment amount must be greater than 0');

    const now = localNowString();
    const previous_balance = customer.current_balance;
    customer.current_balance = roundMoney(previous_balance - amount);
    customer.updated_at = now;

    const payment: UtangEntry = {
      id: nextId(state, 'utang_ledger'),
      customer_id: id,
      type: 'payment',
      amount,
      balance_after: customer.current_balance,
      payment_method: body.payment_method,
      sale_id: null,
      gcash_tx_id: null,
      note:
        body.note || `Utang payment (${body.payment_method.toUpperCase()})`,
      created_at: now,
    };
    state.utang_ledger.push(payment);

    adjustWalletInState(
      state,
      body.payment_method === 'gcash' ? 'gcash_wallet' : 'cash_drawer',
      amount,
      'utang_payment',
      payment.id,
      `Utang payment from ${customer.name}`,
      now
    );

    await saveState(state);
    return { customer, payment, previous_balance };
  },

  async addManualUtang(id: number, body: { amount: number; note?: string }) {
    const state = await loadState();
    const customer = state.customers.find((c) => c.id === id);
    if (!customer) throw new Error('Customer not found');
    const amount = roundMoney(Number(body.amount));
    if (amount <= 0) throw new Error('Amount must be greater than 0');

    const now = localNowString();
    customer.current_balance = roundMoney(customer.current_balance + amount);
    customer.updated_at = now;

    const entry: UtangEntry = {
      id: nextId(state, 'utang_ledger'),
      customer_id: id,
      type: 'manual_charge',
      amount,
      balance_after: customer.current_balance,
      payment_method: null,
      sale_id: null,
      gcash_tx_id: null,
      note: body.note || 'Manual Utang entry',
      created_at: now,
    };
    state.utang_ledger.push(entry);
    await saveState(state);
    return { customer, entry };
  },

  async getWallets() {
    const state = await loadState();
    return { wallets: walletSummary(state) };
  },

  async getWalletLedger(params?: { wallet_type?: string; limit?: number }) {
    const state = await loadState();
    const ledger = state.wallet_ledger
      .filter((w) =>
        params?.wallet_type ? w.wallet_type === params.wallet_type : true
      )
      .sort((a, b) => b.id - a.id)
      .slice(0, params?.limit ?? 100);
    return { ledger, wallets: walletSummary(state) };
  },

  async adjustWallet(body: {
    wallet_type: 'cash_drawer' | 'gcash_wallet';
    mode: 'add' | 'subtract' | 'set';
    amount: number;
    ref_type?: string;
    note?: string;
  }) {
    const state = await loadState();
    const now = localNowString();
    const amt = roundMoney(Number(body.amount));
    const current = state.wallets[body.wallet_type];
    let delta = amt;
    if (body.mode === 'subtract') delta = -amt;
    else if (body.mode === 'set') delta = roundMoney(amt - current);

    if (delta !== 0) {
      adjustWalletInState(
        state,
        body.wallet_type,
        delta,
        body.ref_type || 'adjustment',
        null,
        body.note || `${body.ref_type || 'adjustment'} (${body.mode})`,
        now
      );
      await saveState(state);
    }
    return { wallets: walletSummary(state) };
  },

  async transferWallet(body: {
    direction: 'cash_to_gcash' | 'gcash_to_cash';
    amount: number;
    transfer_fee?: number;
    note?: string;
  }) {
    const state = await loadState();
    const now = localNowString();
    const amt = roundMoney(Number(body.amount));
    const fee = Math.max(0, roundMoney(Number(body.transfer_fee ?? 0)));
    if (amt <= 0) throw new Error('Transfer amount must be greater than 0');

    if (body.direction === 'cash_to_gcash') {
      adjustWalletInState(
        state,
        'cash_drawer',
        -roundMoney(amt + fee),
        'wallet_replenish',
        null,
        body.note || `Replenish GCash ₱${amt.toFixed(2)}`,
        now
      );
      adjustWalletInState(
        state,
        'gcash_wallet',
        amt,
        'wallet_replenish',
        null,
        body.note || 'Replenished from Cash Drawer',
        now
      );
    } else {
      adjustWalletInState(
        state,
        'gcash_wallet',
        -roundMoney(amt + fee),
        'wallet_replenish',
        null,
        body.note || `Withdraw to Cash ₱${amt.toFixed(2)}`,
        now
      );
      adjustWalletInState(
        state,
        'cash_drawer',
        amt,
        'wallet_replenish',
        null,
        body.note || 'Withdrawn from GCash Wallet',
        now
      );
    }
    await saveState(state);
    return { wallets: walletSummary(state) };
  },

  async getReconciliations() {
    const state = await loadState();
    return {
      reconciliations: [...state.reconciliations]
        .sort((a, b) => b.id - a.id)
        .slice(0, 30),
    };
  },

  async reconcileWallets(body: {
    counted_cash: number;
    counted_gcash: number;
    sync_balances: boolean;
    note?: string;
  }) {
    const state = await loadState();
    const now = localNowString();
    const expectedCash = roundMoney(state.wallets.cash_drawer);
    const expectedGcash = roundMoney(state.wallets.gcash_wallet);
    const countedCash = roundMoney(body.counted_cash);
    const countedGcash = roundMoney(body.counted_gcash);
    const cashVar = roundMoney(countedCash - expectedCash);
    const gcashVar = roundMoney(countedGcash - expectedGcash);

    const rec: ReconciliationRecord = {
      id: nextId(state, 'reconciliations'),
      expected_cash: expectedCash,
      counted_cash: countedCash,
      cash_variance: cashVar,
      expected_gcash: expectedGcash,
      counted_gcash: countedGcash,
      gcash_variance: gcashVar,
      synced_balances: body.sync_balances ? 1 : 0,
      note: String(body.note ?? '').trim(),
      created_at: now,
    };
    state.reconciliations.push(rec);

    if (body.sync_balances) {
      if (cashVar !== 0) {
        adjustWalletInState(
          state,
          'cash_drawer',
          cashVar,
          'reconciliation_sync',
          rec.id,
          `End-of-day count sync`,
          now
        );
      }
      if (gcashVar !== 0) {
        adjustWalletInState(
          state,
          'gcash_wallet',
          gcashVar,
          'reconciliation_sync',
          rec.id,
          `End-of-day GCash sync`,
          now
        );
      }
    }
    await saveState(state);
    return { reconciliation: rec, wallets: walletSummary(state) };
  },

  async getReportSummary(from: string, to: string) {
    const state = await loadState();
    const salesInRange = state.sales.filter((s) => {
      const d = s.created_at.slice(0, 10);
      return s.status === 'completed' && d >= from && d <= to;
    });
    const gcashInRange = state.gcash_transactions.filter((g) => {
      const d = g.created_at.slice(0, 10);
      return g.status === 'completed' && d >= from && d <= to;
    });
    const utangInRange = state.utang_ledger.filter((u) => {
      const d = u.created_at.slice(0, 10);
      return d >= from && d <= to;
    });

    const saleIdSet = new Set(salesInRange.map((s) => s.id));
    const itemAgg = new Map<
      string,
      {
        product_name: string;
        unit: string;
        total_qty: number;
        total_revenue: number;
        total_profit: number;
      }
    >();
    for (const si of state.sale_items) {
      if (!saleIdSet.has(si.sale_id)) continue;
      const key = `${si.product_name}__${si.unit}`;
      const cur = itemAgg.get(key) ?? {
        product_name: si.product_name,
        unit: si.unit,
        total_qty: 0,
        total_revenue: 0,
        total_profit: 0,
      };
      cur.total_qty = roundQty(cur.total_qty + si.qty);
      cur.total_revenue = roundMoney(cur.total_revenue + si.line_total);
      cur.total_profit = roundMoney(cur.total_profit + si.line_profit);
      itemAgg.set(key, cur);
    }

    const groceryProfit = roundMoney(
      salesInRange.reduce((s, x) => s + x.gross_profit, 0)
    );
    const gcashProfit = roundMoney(gcashInRange.reduce((s, x) => s + x.fee, 0));

    return {
      range: { from, to },
      wallets: {
        cash_drawer: roundMoney(state.wallets.cash_drawer),
        gcash_wallet: roundMoney(state.wallets.gcash_wallet),
        combined: roundMoney(
          state.wallets.cash_drawer + state.wallets.gcash_wallet
        ),
      },
      grocery: {
        txCount: salesInRange.length,
        totalSales: roundMoney(
          salesInRange.reduce((s, x) => s + x.total_amount, 0)
        ),
        totalCost: roundMoney(
          salesInRange.reduce((s, x) => s + x.total_cost, 0)
        ),
        grossProfit: groceryProfit,
        cashSales: roundMoney(salesInRange.reduce((s, x) => s + x.cash_paid, 0)),
        gcashSales: roundMoney(
          salesInRange.reduce((s, x) => s + x.gcash_paid, 0)
        ),
        utangSales: roundMoney(
          salesInRange.reduce((s, x) => s + x.utang_amount, 0)
        ),
      },
      gcash: {
        txCount: gcashInRange.length,
        cashInVolume: roundMoney(
          gcashInRange
            .filter((g) => g.type === 'cash_in')
            .reduce((s, x) => s + x.amount, 0)
        ),
        cashInCount: gcashInRange.filter((g) => g.type === 'cash_in').length,
        cashOutVolume: roundMoney(
          gcashInRange
            .filter((g) => g.type === 'cash_out')
            .reduce((s, x) => s + x.amount, 0)
        ),
        cashOutCount: gcashInRange.filter((g) => g.type === 'cash_out').length,
        eloadVolume: roundMoney(
          gcashInRange
            .filter((g) => g.type === 'eload')
            .reduce((s, x) => s + x.amount, 0)
        ),
        eloadCount: gcashInRange.filter((g) => g.type === 'eload').length,
        billsVolume: roundMoney(
          gcashInRange
            .filter((g) => g.type === 'bills')
            .reduce((s, x) => s + x.amount, 0)
        ),
        billsCount: gcashInRange.filter((g) => g.type === 'bills').length,
        feeProfit: gcashProfit,
        cashInUtang: roundMoney(
          gcashInRange.reduce((s, x) => s + x.utang_amount, 0)
        ),
      },
      combinedProfit: roundMoney(groceryProfit + gcashProfit),
      utang: {
        chargedInPeriod: roundMoney(
          utangInRange
            .filter((u) => u.type === 'charge' || u.type === 'manual_charge')
            .reduce((s, x) => s + x.amount, 0)
        ),
        collectedInPeriod: roundMoney(
          utangInRange
            .filter((u) => u.type === 'payment')
            .reduce((s, x) => s + x.amount, 0)
        ),
        totalUnpaid: roundMoney(
          state.customers
            .filter((c) => c.current_balance > 0)
            .reduce((s, x) => s + x.current_balance, 0)
        ),
        debtorsCount: state.customers.filter((c) => c.current_balance > 0).length,
      },
      lowStockProducts: state.products
        .filter((p) => p.is_active === 1 && p.stock_qty <= p.low_stock_threshold)
        .sort((a, b) => a.stock_qty - b.stock_qty)
        .slice(0, 25),
      topItems: Array.from(itemAgg.values())
        .sort((a, b) => b.total_revenue - a.total_revenue)
        .slice(0, 8),
    };
  },

  async getSettings() {
    const state = await loadState();
    return {
      settings: { ...state.settings },
      network: {
        port: 0,
        localhost: window.location.origin,
        lanUrls: [],
      },
      databasePath: 'On-Device Browser Storage (IndexedDB — No Server Needed)',
    };
  },

  async updateSettings(body: Partial<StoreSettings>) {
    const state = await loadState();
    state.settings = { ...state.settings, ...body };
    await saveState(state);
    return { settings: { ...state.settings } };
  },
};
