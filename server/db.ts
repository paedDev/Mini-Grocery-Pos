import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface PosDatabase {
  db: DatabaseSync;
  dbPath: string;
  transaction: <T>(fn: () => T) => T;
}

export function roundMoney(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

export function roundQty(value: number): number {
  return Math.round((Number(value || 0) + Number.EPSILON) * 1000) / 1000;
}

export function localDateString(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function localNowString(date = new Date()): string {
  const ds = localDateString(date);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${ds} ${hh}:${mm}:${ss}`;
}

const DEFAULT_SETTINGS: Record<string, string> = {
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

const DEFAULT_GCASH_BRACKETS = [
  { min_amount: 1, max_amount: 500, fee: 10, sort_order: 1 },
  { min_amount: 500.01, max_amount: 1000, fee: 15, sort_order: 2 },
  { min_amount: 1000.01, max_amount: 1500, fee: 20, sort_order: 3 },
  { min_amount: 1500.01, max_amount: 2000, fee: 25, sort_order: 4 },
  { min_amount: 2000.01, max_amount: 2500, fee: 30, sort_order: 5 },
  { min_amount: 2500.01, max_amount: 3000, fee: 35, sort_order: 6 },
  { min_amount: 3000.01, max_amount: 3500, fee: 40, sort_order: 7 },
  { min_amount: 3500.01, max_amount: 4000, fee: 45, sort_order: 8 },
  { min_amount: 4000.01, max_amount: 5000, fee: 50, sort_order: 9 },
  { min_amount: 5000.01, max_amount: 10000, fee: 100, sort_order: 10 },
];

export function createDatabase(dbPath?: string): PosDatabase {
  const resolvedPath =
    dbPath ?? path.resolve(process.cwd(), 'data', 'pos.sqlite');

  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  if (resolvedPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wallets (
      wallet_type TEXT PRIMARY KEY,
      balance REAL NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS wallet_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wallet_type TEXT NOT NULL,
      delta REAL NOT NULL,
      balance_after REAL NOT NULL,
      ref_type TEXT NOT NULL,
      ref_id INTEGER,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS gcash_fee_brackets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      min_amount REAL NOT NULL,
      max_amount REAL NOT NULL,
      fee REAL NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      barcode TEXT UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General',
      unit TEXT NOT NULL DEFAULT 'pcs',
      image_url TEXT,
      allow_decimal INTEGER NOT NULL DEFAULT 0,
      is_quick_item INTEGER NOT NULL DEFAULT 0,
      cost_price REAL NOT NULL DEFAULT 0,
      selling_price REAL NOT NULL DEFAULT 0,
      stock_qty REAL NOT NULL DEFAULT 0,
      low_stock_threshold REAL NOT NULL DEFAULT 5,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      delta REAL NOT NULL,
      balance_after REAL NOT NULL,
      reason TEXT NOT NULL,
      unit_cost REAL,
      ref_id INTEGER,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      address_note TEXT NOT NULL DEFAULT '',
      credit_limit REAL,
      current_balance REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_no TEXT UNIQUE NOT NULL,
      payment_method TEXT NOT NULL,
      subtotal REAL NOT NULL,
      discount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL,
      total_cost REAL NOT NULL DEFAULT 0,
      gross_profit REAL NOT NULL DEFAULT 0,
      cash_paid REAL NOT NULL DEFAULT 0,
      gcash_paid REAL NOT NULL DEFAULT 0,
      utang_amount REAL NOT NULL DEFAULT 0,
      amount_tendered REAL NOT NULL DEFAULT 0,
      change_due REAL NOT NULL DEFAULT 0,
      customer_id INTEGER,
      gcash_ref_no TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'completed',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    );

    CREATE TABLE IF NOT EXISTS sale_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL,
      product_id INTEGER,
      product_name TEXT NOT NULL,
      barcode TEXT,
      unit TEXT NOT NULL DEFAULT 'pcs',
      qty REAL NOT NULL,
      unit_price REAL NOT NULL,
      unit_cost REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL,
      line_profit REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (sale_id) REFERENCES sales(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS gcash_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_no TEXT UNIQUE NOT NULL,
      type TEXT NOT NULL,
      amount REAL NOT NULL,
      fee REAL NOT NULL,
      fee_mode TEXT NOT NULL DEFAULT 'cash',
      payment_method TEXT NOT NULL DEFAULT 'cash',
      cash_drawer_delta REAL NOT NULL DEFAULT 0,
      gcash_wallet_delta REAL NOT NULL DEFAULT 0,
      utang_amount REAL NOT NULL DEFAULT 0,
      customer_id INTEGER,
      customer_name TEXT NOT NULL DEFAULT '',
      customer_mobile TEXT NOT NULL DEFAULT '',
      gcash_ref_no TEXT NOT NULL DEFAULT '',
      service_provider TEXT NOT NULL DEFAULT '',
      promo_or_biller TEXT NOT NULL DEFAULT '',
      account_number TEXT NOT NULL DEFAULT '',
      account_name TEXT NOT NULL DEFAULT '',
      bill_email TEXT NOT NULL DEFAULT '',
      ecpay_ref_no TEXT NOT NULL DEFAULT '',
      due_date TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'completed',
      created_at TEXT NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    );

    CREATE TABLE IF NOT EXISTS utang_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      amount REAL NOT NULL,
      balance_after REAL NOT NULL,
      payment_method TEXT,
      sale_id INTEGER,
      gcash_tx_id INTEGER,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES customers(id),
      FOREIGN KEY (sale_id) REFERENCES sales(id),
      FOREIGN KEY (gcash_tx_id) REFERENCES gcash_transactions(id)
    );

    CREATE TABLE IF NOT EXISTS reconciliations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      expected_cash REAL NOT NULL,
      counted_cash REAL NOT NULL,
      cash_variance REAL NOT NULL,
      expected_gcash REAL NOT NULL,
      counted_gcash REAL NOT NULL,
      gcash_variance REAL NOT NULL,
      synced_balances INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
    CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active);
    CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at);
    CREATE INDEX IF NOT EXISTS idx_gcash_created_at ON gcash_transactions(created_at);
    CREATE INDEX IF NOT EXISTS idx_wallet_ledger_created ON wallet_ledger(created_at);
    CREATE INDEX IF NOT EXISTS idx_utang_customer ON utang_ledger(customer_id);
  `);

  // Safe migration for existing databases created before image_url was added
  const productCols = db
    .prepare('PRAGMA table_info(products)')
    .all() as Array<{ name: string }>;
  if (!productCols.some((c) => c.name === 'image_url')) {
    db.exec('ALTER TABLE products ADD COLUMN image_url TEXT;');
  }

  // Safe migration for existing databases created before E-Load & Bills fields were added
  const gcashCols = db
    .prepare('PRAGMA table_info(gcash_transactions)')
    .all() as Array<{ name: string }>;
  for (const col of [
    'service_provider',
    'promo_or_biller',
    'account_number',
    'account_name',
    'bill_email',
    'ecpay_ref_no',
    'due_date',
  ]) {
    if (!gcashCols.some((c) => c.name === col)) {
      db.exec(
        `ALTER TABLE gcash_transactions ADD COLUMN ${col} TEXT NOT NULL DEFAULT '';`
      );
    }
  }

  // Seed default settings
  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)'
  );
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    insertSetting.run(k, v);
  }

  // Seed default wallets
  const now = localNowString();
  const insertWallet = db.prepare(
    'INSERT OR IGNORE INTO wallets (wallet_type, balance, updated_at) VALUES (?, ?, ?)'
  );
  insertWallet.run('cash_drawer', 0, now);
  insertWallet.run('gcash_wallet', 0, now);

  // Seed default GCash brackets if empty
  const bracketCount = db
    .prepare('SELECT COUNT(*) as cnt FROM gcash_fee_brackets')
    .get() as { cnt: number };
  if (bracketCount.cnt === 0) {
    const insertBracket = db.prepare(
      'INSERT INTO gcash_fee_brackets (min_amount, max_amount, fee, sort_order) VALUES (?, ?, ?, ?)'
    );
    for (const b of DEFAULT_GCASH_BRACKETS) {
      insertBracket.run(b.min_amount, b.max_amount, b.fee, b.sort_order);
    }
  }

  function transaction<T>(fn: () => T): T {
    db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      db.exec('COMMIT;');
      return result;
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore rollback failure if already rolled back
      }
      throw err;
    }
  }

  return { db, dbPath: resolvedPath, transaction };
}

export function adjustWallet(
  db: DatabaseSync,
  walletType: 'cash_drawer' | 'gcash_wallet',
  delta: number,
  refType: string,
  refId: number | null,
  note: string,
  now = localNowString()
): number {
  const cleanDelta = roundMoney(delta);
  const current = db
    .prepare('SELECT balance FROM wallets WHERE wallet_type = ?')
    .get(walletType) as { balance: number } | undefined;
  const currentBalance = current ? Number(current.balance) : 0;
  const nextBalance = roundMoney(currentBalance + cleanDelta);

  db.prepare(
    'UPDATE wallets SET balance = ?, updated_at = ? WHERE wallet_type = ?'
  ).run(nextBalance, now, walletType);

  db.prepare(
    `INSERT INTO wallet_ledger (wallet_type, delta, balance_after, ref_type, ref_id, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(walletType, cleanDelta, nextBalance, refType, refId, note, now);

  return nextBalance;
}

export function generateReceiptNo(
  db: DatabaseSync,
  prefix: 'POS' | 'GC' | 'EL' | 'BL',
  table: 'sales' | 'gcash_transactions',
  date = new Date()
): string {
  const ymd = localDateString(date).replace(/-/g, '');
  const likePattern = `${prefix}-${ymd}-%`;
  const row = db
    .prepare(
      `SELECT receipt_no FROM ${table} WHERE receipt_no LIKE ? ORDER BY id DESC LIMIT 1`
    )
    .get(likePattern) as { receipt_no: string } | undefined;

  let seq = 1;
  if (row?.receipt_no) {
    const parts = row.receipt_no.split('-');
    const lastNum = Number(parts[parts.length - 1]);
    if (Number.isFinite(lastNum) && lastNum > 0) {
      seq = lastNum + 1;
    }
  }
  return `${prefix}-${ymd}-${String(seq).padStart(4, '0')}`;
}

export function computeGcashBracketFee(db: DatabaseSync, amount: number): number {
  const cleanAmount = roundMoney(amount);
  if (cleanAmount <= 0) return 0;

  const brackets = db
    .prepare(
      'SELECT min_amount, max_amount, fee FROM gcash_fee_brackets ORDER BY min_amount ASC, sort_order ASC'
    )
    .all() as Array<{ min_amount: number; max_amount: number; fee: number }>;

  for (const b of brackets) {
    if (cleanAmount >= b.min_amount && cleanAmount <= b.max_amount) {
      return roundMoney(b.fee);
    }
  }

  const rateSetting = db
    .prepare("SELECT value FROM settings WHERE key = 'gcash_overflow_rate_percent'")
    .get() as { value: string } | undefined;
  const pct = Number(rateSetting?.value ?? 2);
  const safePct = Number.isFinite(pct) && pct >= 0 ? pct : 2;
  return roundMoney(Math.ceil((cleanAmount * safePct) / 100));
}
