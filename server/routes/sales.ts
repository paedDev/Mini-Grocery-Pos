import { Router } from 'express';
import {
  PosDatabase,
  adjustWallet,
  generateReceiptNo,
  localDateString,
  localNowString,
  roundMoney,
  roundQty,
} from '../db.ts';

interface SaleItemInput {
  product_id?: number | null;
  product_name?: string;
  barcode?: string | null;
  unit?: string;
  qty: number;
  unit_price?: number;
}

export function createSalesRouter(posDb: PosDatabase) {
  const router = Router();
  const { db, transaction } = posDb;

  router.get('/', (req, res) => {
    const from = String(req.query.from ?? '').trim();
    const to = String(req.query.to ?? '').trim();
    const paymentMethod = String(req.query.payment_method ?? '').trim();
    const status = String(req.query.status ?? '').trim();
    const limit = Math.min(Math.max(Number(req.query.limit ?? 100), 1), 500);

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (from) {
      conditions.push('substr(s.created_at, 1, 10) >= ?');
      params.push(from);
    }
    if (to) {
      conditions.push('substr(s.created_at, 1, 10) <= ?');
      params.push(to);
    }
    if (paymentMethod && paymentMethod !== 'all') {
      conditions.push('s.payment_method = ?');
      params.push(paymentMethod);
    }
    if (status && status !== 'all') {
      conditions.push('s.status = ?');
      params.push(status);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sales = db
      .prepare(
        `SELECT s.*,
          c.name as customer_name,
          (SELECT COUNT(*) FROM sale_items si WHERE si.sale_id = s.id) as item_count
         FROM sales s
         LEFT JOIN customers c ON c.id = s.customer_id
         ${where}
         ORDER BY s.id DESC
         LIMIT ?`
      )
      .all(...params, limit);

    res.json({ sales });
  });

  router.get('/:id', (req, res) => {
    const id = Number(req.params.id);
    const sale = db
      .prepare(
        `SELECT s.*, c.name as customer_name, c.phone as customer_phone
         FROM sales s
         LEFT JOIN customers c ON c.id = s.customer_id
         WHERE s.id = ?`
      )
      .get(id);
    if (!sale) {
      res.status(404).json({ error: 'Sale not found' });
      return;
    }
    const items = db
      .prepare('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id ASC')
      .all(id);
    res.json({ sale, items });
  });

  router.post('/', (req, res) => {
    const rawItems: SaleItemInput[] = Array.isArray(req.body?.items)
      ? req.body.items
      : [];
    if (rawItems.length === 0) {
      res.status(400).json({ error: 'Cart cannot be empty' });
      return;
    }

    const paymentMethod = String(req.body?.payment_method ?? 'cash');
    if (!['cash', 'gcash', 'utang', 'split'].includes(paymentMethod)) {
      res.status(400).json({ error: 'Invalid payment method' });
      return;
    }

    const discount = Math.max(0, roundMoney(Number(req.body?.discount ?? 0)));
    const customerId = req.body?.customer_id ? Number(req.body.customer_id) : null;
    const gcashRefNo = String(req.body?.gcash_ref_no ?? '').trim();
    const notes = String(req.body?.notes ?? '').trim();

    try {
      const result = transaction(() => {
        const now = localNowString();
        const warnings: string[] = [];

        const resolvedItems: Array<{
          product_id: number | null;
          product_name: string;
          barcode: string | null;
          unit: string;
          qty: number;
          unit_price: number;
          unit_cost: number;
          line_total: number;
          line_profit: number;
        }> = [];

        let subtotal = 0;
        let totalCost = 0;

        for (const item of rawItems) {
          const qty = roundQty(Number(item.qty));
          if (!Number.isFinite(qty) || qty <= 0) {
            throw new Error('Item quantity must be greater than 0');
          }

          let productRow: Record<string, unknown> | undefined;
          if (item.product_id) {
            productRow = db
              .prepare('SELECT * FROM products WHERE id = ? AND is_active = 1')
              .get(Number(item.product_id)) as Record<string, unknown> | undefined;
            if (!productRow) {
              throw new Error(`Product #${item.product_id} not found`);
            }
          }

          const unitPrice = roundMoney(
            item.unit_price !== undefined
              ? Number(item.unit_price)
              : Number(productRow?.selling_price ?? 0)
          );
          const unitCost = roundMoney(Number(productRow?.cost_price ?? 0));
          const lineTotal = roundMoney(qty * unitPrice);
          const lineCost = roundMoney(qty * unitCost);
          const lineProfit = roundMoney(lineTotal - lineCost);

          subtotal = roundMoney(subtotal + lineTotal);
          totalCost = roundMoney(totalCost + lineCost);

          resolvedItems.push({
            product_id: productRow ? Number(productRow.id) : null,
            product_name: String(
              productRow?.name ?? item.product_name ?? 'Custom Item'
            ),
            barcode: (productRow?.barcode as string | null) ?? item.barcode ?? null,
            unit: String(productRow?.unit ?? item.unit ?? 'pcs'),
            qty,
            unit_price: unitPrice,
            unit_cost: unitCost,
            line_total: lineTotal,
            line_profit: lineProfit,
          });
        }

        const safeDiscount = Math.min(discount, subtotal);
        const totalAmount = roundMoney(subtotal - safeDiscount);
        const grossProfit = roundMoney(totalAmount - totalCost);

        let cashPaid = 0;
        let gcashPaid = 0;
        let utangAmount = 0;
        let amountTendered = 0;
        let changeDue = 0;

        if (paymentMethod === 'cash') {
          cashPaid = totalAmount;
          const tenderedInput = Number(req.body?.amount_tendered ?? totalAmount);
          amountTendered = roundMoney(
            Number.isFinite(tenderedInput) ? tenderedInput : totalAmount
          );
          if (amountTendered < totalAmount) {
            throw new Error('Cash tendered is less than total amount');
          }
          changeDue = roundMoney(amountTendered - totalAmount);
        } else if (paymentMethod === 'gcash') {
          gcashPaid = totalAmount;
          amountTendered = totalAmount;
        } else if (paymentMethod === 'utang') {
          utangAmount = totalAmount;
        } else {
          // split payment (e.g., partial Cash/GCash + remaining Utang)
          cashPaid = Math.max(0, roundMoney(Number(req.body?.cash_paid ?? 0)));
          gcashPaid = Math.max(0, roundMoney(Number(req.body?.gcash_paid ?? 0)));
          utangAmount =
            req.body?.utang_amount !== undefined
              ? Math.max(0, roundMoney(Number(req.body.utang_amount)))
              : Math.max(0, roundMoney(totalAmount - cashPaid - gcashPaid));

          const sum = roundMoney(cashPaid + gcashPaid + utangAmount);
          if (Math.abs(sum - totalAmount) > 0.01) {
            throw new Error(
              `Split payment total (${sum}) does not match sale total (${totalAmount})`
            );
          }
          const tenderedInput = Number(req.body?.amount_tendered ?? cashPaid);
          amountTendered = roundMoney(
            Number.isFinite(tenderedInput) && tenderedInput >= cashPaid
              ? tenderedInput
              : cashPaid
          );
          changeDue = roundMoney(Math.max(0, amountTendered - cashPaid));
        }

        let customerRow:
          | { id: number; name: string; current_balance: number; credit_limit: number | null }
          | undefined;
        if (utangAmount > 0 || customerId) {
          if (utangAmount > 0 && !customerId) {
            throw new Error('Customer is required for Utang transactions');
          }
          if (customerId) {
            customerRow = db
              .prepare(
                'SELECT id, name, current_balance, credit_limit FROM customers WHERE id = ?'
              )
              .get(customerId) as typeof customerRow;
            if (!customerRow) {
              throw new Error('Selected customer not found');
            }
          }
        }

        const receiptNo = generateReceiptNo(db, 'POS', 'sales');
        const saleInfo = db
          .prepare(
            `INSERT INTO sales
              (receipt_no, payment_method, subtotal, discount, total_amount, total_cost, gross_profit,
               cash_paid, gcash_paid, utang_amount, amount_tendered, change_due, customer_id, gcash_ref_no, status, notes, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`
          )
          .run(
            receiptNo,
            paymentMethod,
            subtotal,
            safeDiscount,
            totalAmount,
            totalCost,
            grossProfit,
            cashPaid,
            gcashPaid,
            utangAmount,
            amountTendered,
            changeDue,
            customerRow?.id ?? null,
            gcashRefNo,
            notes,
            now
          );

        const saleId = Number(saleInfo.lastInsertRowid);

        const insertItem = db.prepare(
          `INSERT INTO sale_items
            (sale_id, product_id, product_name, barcode, unit, qty, unit_price, unit_cost, line_total, line_profit)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const getStock = db.prepare('SELECT stock_qty FROM products WHERE id = ?');
        const updateStock = db.prepare(
          'UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ?'
        );
        const insertMovement = db.prepare(
          `INSERT INTO stock_movements (product_id, delta, balance_after, reason, unit_cost, ref_id, note, created_at)
           VALUES (?, ?, ?, 'sale', ?, ?, ?, ?)`
        );

        for (const item of resolvedItems) {
          insertItem.run(
            saleId,
            item.product_id,
            item.product_name,
            item.barcode,
            item.unit,
            item.qty,
            item.unit_price,
            item.unit_cost,
            item.line_total,
            item.line_profit
          );

          if (item.product_id) {
            const cur = getStock.get(item.product_id) as { stock_qty: number };
            const nextQty = roundQty(Number(cur.stock_qty) - item.qty);
            updateStock.run(nextQty, now, item.product_id);
            insertMovement.run(
              item.product_id,
              roundQty(-item.qty),
              nextQty,
              item.unit_cost,
              saleId,
              `Sale ${receiptNo}`,
              now
            );
            if (nextQty < 0) {
              warnings.push(
                `${item.product_name} stock is now ${nextQty} ${item.unit} (needs recount/restock)`
              );
            }
          }
        }

        if (cashPaid > 0) {
          adjustWallet(
            db,
            'cash_drawer',
            cashPaid,
            'sale',
            saleId,
            `Grocery sale ${receiptNo}`,
            now
          );
        }
        if (gcashPaid > 0) {
          adjustWallet(
            db,
            'gcash_wallet',
            gcashPaid,
            'sale',
            saleId,
            `Grocery sale ${receiptNo}${gcashRefNo ? ` (Ref: ${gcashRefNo})` : ''}`,
            now
          );
        }

        if (utangAmount > 0 && customerRow) {
          const nextBalance = roundMoney(
            Number(customerRow.current_balance) + utangAmount
          );
          db.prepare(
            'UPDATE customers SET current_balance = ?, updated_at = ? WHERE id = ?'
          ).run(nextBalance, now, customerRow.id);

          db.prepare(
            `INSERT INTO utang_ledger
              (customer_id, type, amount, balance_after, payment_method, sale_id, gcash_tx_id, note, created_at)
             VALUES (?, 'charge', ?, ?, NULL, ?, NULL, ?, ?)`
          ).run(
            customerRow.id,
            utangAmount,
            nextBalance,
            saleId,
            `Grocery purchase ${receiptNo}`,
            now
          );

          if (
            customerRow.credit_limit !== null &&
            customerRow.credit_limit > 0 &&
            nextBalance > customerRow.credit_limit
          ) {
            warnings.push(
              `${customerRow.name}'s balance (₱${nextBalance.toFixed(2)}) exceeded credit limit (₱${customerRow.credit_limit.toFixed(2)})`
            );
          }
        }

        const sale = db
          .prepare(
            `SELECT s.*, c.name as customer_name, c.phone as customer_phone
             FROM sales s
             LEFT JOIN customers c ON c.id = s.customer_id
             WHERE s.id = ?`
          )
          .get(saleId);
        const items = db
          .prepare('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id ASC')
          .all(saleId);

        return { sale, items, warnings };
      });

      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to complete sale',
      });
    }
  });

  router.post('/:id/void', (req, res) => {
    const id = Number(req.params.id);
    const reason = String(req.body?.reason ?? 'Voided by store').trim();

    try {
      const updated = transaction(() => {
        const sale = db
          .prepare('SELECT * FROM sales WHERE id = ?')
          .get(id) as Record<string, unknown> | undefined;
        if (!sale) {
          throw new Error('Sale not found');
        }
        if (sale.status === 'voided') {
          throw new Error('Sale is already voided');
        }

        const now = localNowString();
        const receiptNo = String(sale.receipt_no);
        db.prepare(
          "UPDATE sales SET status = 'voided', notes = ? WHERE id = ?"
        ).run(
          [String(sale.notes ?? ''), `VOID: ${reason}`].filter(Boolean).join(' | '),
          id
        );

        const items = db
          .prepare('SELECT * FROM sale_items WHERE sale_id = ?')
          .all(id) as Array<{
          product_id: number | null;
          qty: number;
          unit_cost: number;
        }>;

        const getStock = db.prepare('SELECT stock_qty FROM products WHERE id = ?');
        const updateStock = db.prepare(
          'UPDATE products SET stock_qty = ?, updated_at = ? WHERE id = ?'
        );
        const insertMovement = db.prepare(
          `INSERT INTO stock_movements (product_id, delta, balance_after, reason, unit_cost, ref_id, note, created_at)
           VALUES (?, ?, ?, 'void', ?, ?, ?, ?)`
        );

        for (const item of items) {
          if (item.product_id) {
            const cur = getStock.get(item.product_id) as
              | { stock_qty: number }
              | undefined;
            if (cur) {
              const restoredQty = roundQty(Number(cur.stock_qty) + Number(item.qty));
              updateStock.run(restoredQty, now, item.product_id);
              insertMovement.run(
                item.product_id,
                roundQty(Number(item.qty)),
                restoredQty,
                Number(item.unit_cost),
                id,
                `Void sale ${receiptNo}`,
                now
              );
            }
          }
        }

        const cashPaid = roundMoney(Number(sale.cash_paid ?? 0));
        const gcashPaid = roundMoney(Number(sale.gcash_paid ?? 0));
        const utangAmount = roundMoney(Number(sale.utang_amount ?? 0));

        if (cashPaid > 0) {
          adjustWallet(
            db,
            'cash_drawer',
            -cashPaid,
            'void_sale',
            id,
            `Void sale ${receiptNo}`,
            now
          );
        }
        if (gcashPaid > 0) {
          adjustWallet(
            db,
            'gcash_wallet',
            -gcashPaid,
            'void_sale',
            id,
            `Void sale ${receiptNo}`,
            now
          );
        }
        if (utangAmount > 0 && sale.customer_id) {
          const customer = db
            .prepare('SELECT current_balance FROM customers WHERE id = ?')
            .get(Number(sale.customer_id)) as { current_balance: number } | undefined;
          if (customer) {
            const nextBal = roundMoney(Number(customer.current_balance) - utangAmount);
            db.prepare(
              'UPDATE customers SET current_balance = ?, updated_at = ? WHERE id = ?'
            ).run(nextBal, now, Number(sale.customer_id));

            db.prepare(
              `INSERT INTO utang_ledger
                (customer_id, type, amount, balance_after, payment_method, sale_id, gcash_tx_id, note, created_at)
               VALUES (?, 'void_reversal', ?, ?, NULL, ?, NULL, ?, ?)`
            ).run(
              Number(sale.customer_id),
              utangAmount,
              nextBal,
              id,
              `Voided sale ${receiptNo}`,
              now
            );
          }
        }

        return db.prepare('SELECT * FROM sales WHERE id = ?').get(id);
      });

      res.json({ sale: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to void sale',
      });
    }
  });

  // Convenience endpoint to check today's quick sales stats
  router.get('/meta/today', (_req, res) => {
    const today = localDateString();
    const row = db
      .prepare(
        `SELECT COUNT(*) as count,
          COALESCE(SUM(total_amount), 0) as total,
          COALESCE(SUM(gross_profit), 0) as profit
         FROM sales
         WHERE status = 'completed' AND substr(created_at, 1, 10) = ?`
      )
      .get(today);
    res.json({ today, summary: row });
  });

  return router;
}
