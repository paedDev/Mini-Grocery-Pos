export type TabKey =
  | 'pos'
  | 'gcash'
  | 'inventory'
  | 'utang'
  | 'dashboard'
  | 'settings';

export interface Product {
  id: number;
  barcode: string | null;
  name: string;
  category: string;
  unit: string;
  image_url: string | null;
  allow_decimal: number;
  is_quick_item: number;
  cost_price: number;
  selling_price: number;
  stock_qty: number;
  low_stock_threshold: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface ProductSummary {
  totalSkus: number;
  lowStockCount: number;
  outOfStockCount: number;
  totalCostValue: number;
  totalRetailValue: number;
}

export interface StockMovement {
  id: number;
  product_id: number;
  delta: number;
  balance_after: number;
  reason: string;
  unit_cost: number | null;
  ref_id: number | null;
  note: string;
  created_at: string;
}

export interface CartItem {
  product: Product;
  qty: number;
  unitPrice: number;
}

export interface SaleItem {
  id: number;
  sale_id: number;
  product_id: number | null;
  product_name: string;
  barcode: string | null;
  unit: string;
  qty: number;
  unit_price: number;
  unit_cost: number;
  line_total: number;
  line_profit: number;
}

export interface Sale {
  id: number;
  receipt_no: string;
  payment_method: 'cash' | 'gcash' | 'utang' | 'split';
  subtotal: number;
  discount: number;
  total_amount: number;
  total_cost: number;
  gross_profit: number;
  cash_paid: number;
  gcash_paid: number;
  utang_amount: number;
  amount_tendered: number;
  change_due: number;
  customer_id: number | null;
  customer_name?: string | null;
  customer_phone?: string | null;
  gcash_ref_no: string;
  status: 'completed' | 'voided';
  notes: string;
  item_count?: number;
  created_at: string;
}

export interface GcashBracket {
  id?: number;
  min_amount: number;
  max_amount: number;
  fee: number;
  sort_order?: number;
}

export type ServiceTxType = 'cash_in' | 'cash_out' | 'eload' | 'bills';

export interface GcashTransaction {
  id: number;
  receipt_no: string;
  type: ServiceTxType;
  amount: number;
  fee: number;
  fee_mode: 'cash' | 'utang' | 'deduct_from_payout' | 'included_in_gcash';
  payment_method: 'cash' | 'utang';
  cash_drawer_delta: number;
  gcash_wallet_delta: number;
  utang_amount: number;
  customer_id: number | null;
  customer_name: string;
  linked_customer_name?: string | null;
  customer_mobile: string;
  gcash_ref_no: string;
  service_provider?: string;
  promo_or_biller?: string;
  account_number?: string;
  account_name?: string;
  bill_email?: string;
  ecpay_ref_no?: string;
  due_date?: string;
  notes: string;
  status: 'completed' | 'voided';
  created_at: string;
}

export interface Customer {
  id: number;
  name: string;
  phone: string;
  address_note: string;
  credit_limit: number | null;
  current_balance: number;
  last_payment_at?: string | null;
  first_charge_at?: string | null;
  last_activity_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface UtangEntry {
  id: number;
  customer_id: number;
  type: 'charge' | 'manual_charge' | 'payment' | 'void_reversal';
  amount: number;
  balance_after: number;
  payment_method: 'cash' | 'gcash' | null;
  sale_id: number | null;
  gcash_tx_id: number | null;
  sale_receipt_no?: string | null;
  gcash_receipt_no?: string | null;
  sale_items?: Array<{
    product_name: string;
    qty: number;
    unit: string;
    line_total: number;
  }>;
  note: string;
  created_at: string;
}

export interface WalletSummary {
  cash_drawer: number;
  gcash_wallet: number;
  combined_total: number;
  updated_at: {
    cash_drawer: string;
    gcash_wallet: string;
  };
}

export interface WalletLedgerEntry {
  id: number;
  wallet_type: 'cash_drawer' | 'gcash_wallet';
  delta: number;
  balance_after: number;
  ref_type: string;
  ref_id: number | null;
  note: string;
  created_at: string;
}

export interface ReconciliationRecord {
  id: number;
  expected_cash: number;
  counted_cash: number;
  cash_variance: number;
  expected_gcash: number;
  counted_gcash: number;
  gcash_variance: number;
  synced_balances: number;
  note: string;
  created_at: string;
}

export interface StoreSettings {
  store_name: string;
  store_address: string;
  store_phone: string;
  receipt_width: '58mm' | '80mm';
  receipt_footer: string;
  auto_open_receipt: string;
  gcash_overflow_rate_percent: string;
  eload_default_fee?: string;
  bills_default_fee?: string;
  low_stock_default_threshold: string;
}

export type ReceiptData =
  | { kind: 'sale'; sale: Sale; items: SaleItem[] }
  | { kind: 'gcash'; transaction: GcashTransaction }
  | {
      kind: 'utang_payment';
      customer: Customer;
      payment: UtangEntry;
      previousBalance: number;
    };
