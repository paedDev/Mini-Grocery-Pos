import { Router } from 'express';
import { PosDatabase, localDateString, roundMoney } from '../db.ts';

function csvEscape(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function createReportsRouter(posDb: PosDatabase) {
  const router = Router();
  const { db } = posDb;

  router.get('/summary', (req, res) => {
    const today = localDateString();
    const from = String(req.query.from ?? today).trim() || today;
    const to = String(req.query.to ?? today).trim() || today;

    const salesRow = db
      .prepare(
        `SELECT
          COUNT(*) as txCount,
          COALESCE(SUM(total_amount), 0) as totalSales,
          COALESCE(SUM(total_cost), 0) as totalCost,
          COALESCE(SUM(gross_profit), 0) as grossProfit,
          COALESCE(SUM(cash_paid), 0) as cashSales,
          COALESCE(SUM(gcash_paid), 0) as gcashSales,
          COALESCE(SUM(utang_amount), 0) as utangSales
         FROM sales
         WHERE status = 'completed'
           AND substr(created_at, 1, 10) >= ?
           AND substr(created_at, 1, 10) <= ?`
      )
      .get(from, to) as Record<string, number>;

    const gcashRow = db
      .prepare(
        `SELECT
          COUNT(*) as txCount,
          COALESCE(SUM(CASE WHEN type = 'cash_in' THEN amount ELSE 0 END), 0) as cashInVolume,
          SUM(CASE WHEN type = 'cash_in' THEN 1 ELSE 0 END) as cashInCount,
          COALESCE(SUM(CASE WHEN type = 'cash_out' THEN amount ELSE 0 END), 0) as cashOutVolume,
          SUM(CASE WHEN type = 'cash_out' THEN 1 ELSE 0 END) as cashOutCount,
          COALESCE(SUM(CASE WHEN type = 'eload' THEN amount ELSE 0 END), 0) as eloadVolume,
          SUM(CASE WHEN type = 'eload' THEN 1 ELSE 0 END) as eloadCount,
          COALESCE(SUM(CASE WHEN type = 'bills' THEN amount ELSE 0 END), 0) as billsVolume,
          SUM(CASE WHEN type = 'bills' THEN 1 ELSE 0 END) as billsCount,
          COALESCE(SUM(fee), 0) as feeProfit,
          COALESCE(SUM(utang_amount), 0) as cashInUtang
         FROM gcash_transactions
         WHERE status = 'completed'
           AND substr(created_at, 1, 10) >= ?
           AND substr(created_at, 1, 10) <= ?`
      )
      .get(from, to) as Record<string, number>;

    const utangPeriodRow = db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN type IN ('charge', 'manual_charge') THEN amount ELSE 0 END), 0) as charged,
          COALESCE(SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END), 0) as collected
         FROM utang_ledger
         WHERE substr(created_at, 1, 10) >= ?
           AND substr(created_at, 1, 10) <= ?`
      )
      .get(from, to) as Record<string, number>;

    const utangTotalRow = db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN current_balance > 0 THEN current_balance ELSE 0 END), 0) as totalUnpaid,
          SUM(CASE WHEN current_balance > 0 THEN 1 ELSE 0 END) as debtorsCount
         FROM customers`
      )
      .get() as Record<string, number>;

    const walletRows = db
      .prepare('SELECT wallet_type, balance FROM wallets')
      .all() as Array<{ wallet_type: string; balance: number }>;
    const cashDrawer = roundMoney(
      Number(walletRows.find((w) => w.wallet_type === 'cash_drawer')?.balance ?? 0)
    );
    const gcashWallet = roundMoney(
      Number(walletRows.find((w) => w.wallet_type === 'gcash_wallet')?.balance ?? 0)
    );

    const lowStockProducts = db
      .prepare(
        `SELECT id, barcode, name, category, unit, stock_qty, low_stock_threshold, selling_price
         FROM products
         WHERE is_active = 1 AND stock_qty <= low_stock_threshold
         ORDER BY stock_qty ASC, name ASC
         LIMIT 25`
      )
      .all();

    const topItems = db
      .prepare(
        `SELECT si.product_name, si.unit,
          SUM(si.qty) as total_qty,
          SUM(si.line_total) as total_revenue,
          SUM(si.line_profit) as total_profit
         FROM sale_items si
         INNER JOIN sales s ON s.id = si.sale_id
         WHERE s.status = 'completed'
           AND substr(s.created_at, 1, 10) >= ?
           AND substr(s.created_at, 1, 10) <= ?
         GROUP BY si.product_name, si.unit
         ORDER BY total_revenue DESC
         LIMIT 8`
      )
      .all(from, to);

    const groceryProfit = roundMoney(Number(salesRow?.grossProfit ?? 0));
    const gcashProfit = roundMoney(Number(gcashRow?.feeProfit ?? 0));

    res.json({
      range: { from, to },
      wallets: {
        cash_drawer: cashDrawer,
        gcash_wallet: gcashWallet,
        combined: roundMoney(cashDrawer + gcashWallet),
      },
      grocery: {
        txCount: Number(salesRow?.txCount ?? 0),
        totalSales: roundMoney(Number(salesRow?.totalSales ?? 0)),
        totalCost: roundMoney(Number(salesRow?.totalCost ?? 0)),
        grossProfit: groceryProfit,
        cashSales: roundMoney(Number(salesRow?.cashSales ?? 0)),
        gcashSales: roundMoney(Number(salesRow?.gcashSales ?? 0)),
        utangSales: roundMoney(Number(salesRow?.utangSales ?? 0)),
      },
      gcash: {
        txCount: Number(gcashRow?.txCount ?? 0),
        cashInVolume: roundMoney(Number(gcashRow?.cashInVolume ?? 0)),
        cashInCount: Number(gcashRow?.cashInCount ?? 0),
        cashOutVolume: roundMoney(Number(gcashRow?.cashOutVolume ?? 0)),
        cashOutCount: Number(gcashRow?.cashOutCount ?? 0),
        eloadVolume: roundMoney(Number(gcashRow?.eloadVolume ?? 0)),
        eloadCount: Number(gcashRow?.eloadCount ?? 0),
        billsVolume: roundMoney(Number(gcashRow?.billsVolume ?? 0)),
        billsCount: Number(gcashRow?.billsCount ?? 0),
        feeProfit: gcashProfit,
        cashInUtang: roundMoney(Number(gcashRow?.cashInUtang ?? 0)),
      },
      combinedProfit: roundMoney(groceryProfit + gcashProfit),
      utang: {
        chargedInPeriod: roundMoney(Number(utangPeriodRow?.charged ?? 0)),
        collectedInPeriod: roundMoney(Number(utangPeriodRow?.collected ?? 0)),
        totalUnpaid: roundMoney(Number(utangTotalRow?.totalUnpaid ?? 0)),
        debtorsCount: Number(utangTotalRow?.debtorsCount ?? 0),
      },
      lowStockProducts,
      topItems,
    });
  });

  router.get('/export/sales.csv', (req, res) => {
    const from = String(req.query.from ?? '').trim();
    const to = String(req.query.to ?? '').trim();
    const conditions: string[] = [];
    const params: string[] = [];
    if (from) {
      conditions.push('substr(s.created_at, 1, 10) >= ?');
      params.push(from);
    }
    if (to) {
      conditions.push('substr(s.created_at, 1, 10) <= ?');
      params.push(to);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT s.receipt_no, s.created_at, s.status, s.payment_method,
          s.subtotal, s.discount, s.total_amount, s.total_cost, s.gross_profit,
          s.cash_paid, s.gcash_paid, s.utang_amount, c.name as customer_name, s.gcash_ref_no
         FROM sales s
         LEFT JOIN customers c ON c.id = s.customer_id
         ${where}
         ORDER BY s.id DESC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const headers = [
      'Receipt No',
      'Date/Time',
      'Status',
      'Payment Method',
      'Subtotal',
      'Discount',
      'Total',
      'Cost',
      'Profit',
      'Cash Paid',
      'GCash Paid',
      'Utang',
      'Customer',
      'GCash Ref',
    ];
    const lines = [
      headers.join(','),
      ...rows.map((r) =>
        [
          r.receipt_no,
          r.created_at,
          r.status,
          r.payment_method,
          r.subtotal,
          r.discount,
          r.total_amount,
          r.total_cost,
          r.gross_profit,
          r.cash_paid,
          r.gcash_paid,
          r.utang_amount,
          r.customer_name ?? '',
          r.gcash_ref_no ?? '',
        ]
          .map(csvEscape)
          .join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="sales-${localDateString()}.csv"`
    );
    res.send(lines.join('\r\n'));
  });

  router.get('/export/inventory.csv', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT barcode, name, category, unit, cost_price, selling_price, stock_qty, low_stock_threshold
         FROM products WHERE is_active = 1 ORDER BY category ASC, name ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const headers = [
      'Barcode',
      'Name',
      'Category',
      'Unit',
      'Cost Price',
      'Selling Price',
      'Unit Profit',
      'Stock Qty',
      'Low Stock Threshold',
    ];
    const lines = [
      headers.join(','),
      ...rows.map((r) =>
        [
          r.barcode ?? '',
          r.name,
          r.category,
          r.unit,
          r.cost_price,
          r.selling_price,
          roundMoney(Number(r.selling_price) - Number(r.cost_price)),
          r.stock_qty,
          r.low_stock_threshold,
        ]
          .map(csvEscape)
          .join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="inventory-${localDateString()}.csv"`
    );
    res.send(lines.join('\r\n'));
  });

  return router;
}
