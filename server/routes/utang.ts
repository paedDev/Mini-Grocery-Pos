import { Router } from 'express';
import {
  PosDatabase,
  adjustWallet,
  localDateString,
  localNowString,
  roundMoney,
} from '../db.ts';

export function createUtangRouter(posDb: PosDatabase) {
  const router = Router();
  const { db, transaction } = posDb;

  router.get('/', (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const withBalanceOnly =
      req.query.withBalanceOnly === 'true' || req.query.withBalanceOnly === '1';

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (q) {
      conditions.push('(c.name LIKE ? OR c.phone LIKE ? OR c.address_note LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    if (withBalanceOnly) {
      conditions.push('c.current_balance > 0');
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const customers = db
      .prepare(
        `SELECT c.*,
          (SELECT MAX(created_at) FROM utang_ledger ul WHERE ul.customer_id = c.id AND ul.type = 'payment') as last_payment_at,
          (SELECT MIN(created_at) FROM utang_ledger ul WHERE ul.customer_id = c.id AND ul.type IN ('charge', 'manual_charge')) as first_charge_at,
          (SELECT MAX(created_at) FROM utang_ledger ul WHERE ul.customer_id = c.id) as last_activity_at
         FROM customers c
         ${where}
         ORDER BY c.current_balance DESC, c.name ASC`
      )
      .all(...params);

    const today = localDateString();
    const summaryRow = db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN current_balance > 0 THEN current_balance ELSE 0 END), 0) as totalReceivable,
          SUM(CASE WHEN current_balance > 0 THEN 1 ELSE 0 END) as debtorsCount,
          COUNT(*) as totalCustomers
         FROM customers`
      )
      .get() as Record<string, number>;

    const collectedTodayRow = db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) as collectedToday
         FROM utang_ledger
         WHERE type = 'payment' AND substr(created_at, 1, 10) = ?`
      )
      .get(today) as { collectedToday: number };

    res.json({
      customers,
      summary: {
        totalReceivable: roundMoney(Number(summaryRow?.totalReceivable ?? 0)),
        debtorsCount: Number(summaryRow?.debtorsCount ?? 0),
        totalCustomers: Number(summaryRow?.totalCustomers ?? 0),
        collectedToday: roundMoney(Number(collectedTodayRow?.collectedToday ?? 0)),
      },
    });
  });

  router.post('/', (req, res) => {
    const name = String(req.body?.name ?? '').trim();
    if (!name) {
      res.status(400).json({ error: 'Customer name is required' });
      return;
    }

    const phone = String(req.body?.phone ?? '').trim();
    const addressNote = String(req.body?.address_note ?? '').trim();
    const creditLimitRaw = req.body?.credit_limit;
    const creditLimit =
      creditLimitRaw !== undefined &&
      creditLimitRaw !== null &&
      creditLimitRaw !== ''
        ? Math.max(0, roundMoney(Number(creditLimitRaw)))
        : null;
    const openingBalance = Math.max(
      0,
      roundMoney(Number(req.body?.opening_balance ?? 0))
    );

    const now = localNowString();
    const customer = transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO customers (name, phone, address_note, credit_limit, current_balance, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(name, phone, addressNote, creditLimit, openingBalance, now, now);

      const id = Number(info.lastInsertRowid);
      if (openingBalance > 0) {
        db.prepare(
          `INSERT INTO utang_ledger
            (customer_id, type, amount, balance_after, payment_method, sale_id, gcash_tx_id, note, created_at)
           VALUES (?, 'manual_charge', ?, ?, NULL, NULL, NULL, 'Opening Utang balance', ?)`
        ).run(id, openingBalance, openingBalance, now);
      }

      return db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    });

    res.status(201).json({ customer });
  });

  router.put('/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM customers WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }

    const name = String(req.body?.name ?? existing.name).trim();
    if (!name) {
      res.status(400).json({ error: 'Customer name is required' });
      return;
    }
    const phone = String(req.body?.phone ?? existing.phone).trim();
    const addressNote = String(req.body?.address_note ?? existing.address_note).trim();
    const creditLimitRaw = req.body?.credit_limit;
    const creditLimit =
      creditLimitRaw === undefined
        ? (existing.credit_limit as number | null)
        : creditLimitRaw === null || creditLimitRaw === ''
          ? null
          : Math.max(0, roundMoney(Number(creditLimitRaw)));

    const now = localNowString();
    db.prepare(
      'UPDATE customers SET name = ?, phone = ?, address_note = ?, credit_limit = ?, updated_at = ? WHERE id = ?'
    ).run(name, phone, addressNote, creditLimit, now, id);

    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    res.json({ customer });
  });

  router.get('/:id/ledger', (req, res) => {
    const id = Number(req.params.id);
    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (!customer) {
      res.status(404).json({ error: 'Customer not found' });
      return;
    }

    const entries = db
      .prepare(
        `SELECT ul.*,
          s.receipt_no as sale_receipt_no,
          g.receipt_no as gcash_receipt_no,
          g.type as gcash_type,
          g.amount as gcash_principal,
          g.fee as gcash_fee
         FROM utang_ledger ul
         LEFT JOIN sales s ON s.id = ul.sale_id
         LEFT JOIN gcash_transactions g ON g.id = ul.gcash_tx_id
         WHERE ul.customer_id = ?
         ORDER BY ul.id DESC
         LIMIT 200`
      )
      .all(id) as Array<Record<string, unknown>>;

    // Attach brief item summary for sale-linked charges
    const itemsStmt = db.prepare(
      'SELECT product_name, qty, unit, line_total FROM sale_items WHERE sale_id = ?'
    );
    const enriched = entries.map((entry) => {
      if (entry.sale_id) {
        return {
          ...entry,
          sale_items: itemsStmt.all(Number(entry.sale_id)),
        };
      }
      return entry;
    });

    res.json({ customer, ledger: enriched });
  });

  router.post('/:id/payment', (req, res) => {
    const id = Number(req.params.id);
    const amount = roundMoney(Number(req.body?.amount ?? 0));
    const paymentMethod = String(req.body?.payment_method ?? 'cash');
    const note = String(req.body?.note ?? '').trim();

    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Payment amount must be greater than 0' });
      return;
    }
    if (paymentMethod !== 'cash' && paymentMethod !== 'gcash') {
      res.status(400).json({ error: 'Payment method must be cash or gcash' });
      return;
    }

    try {
      const result = transaction(() => {
        const customer = db
          .prepare('SELECT * FROM customers WHERE id = ?')
          .get(id) as { id: number; name: string; current_balance: number } | undefined;
        if (!customer) {
          throw new Error('Customer not found');
        }

        const now = localNowString();
        const previousBalance = roundMoney(Number(customer.current_balance));
        const nextBalance = roundMoney(previousBalance - amount);

        db.prepare(
          'UPDATE customers SET current_balance = ?, updated_at = ? WHERE id = ?'
        ).run(nextBalance, now, id);

        const info = db
          .prepare(
            `INSERT INTO utang_ledger
              (customer_id, type, amount, balance_after, payment_method, sale_id, gcash_tx_id, note, created_at)
             VALUES (?, 'payment', ?, ?, ?, NULL, NULL, ?, ?)`
          )
          .run(
            id,
            amount,
            nextBalance,
            paymentMethod,
            note || `Utang payment (${paymentMethod.toUpperCase()})`,
            now
          );

        const ledgerId = Number(info.lastInsertRowid);
        const walletType =
          paymentMethod === 'gcash' ? 'gcash_wallet' : 'cash_drawer';
        adjustWallet(
          db,
          walletType,
          amount,
          'utang_payment',
          ledgerId,
          `Utang payment from ${customer.name}`,
          now
        );

        const updatedCustomer = db
          .prepare('SELECT * FROM customers WHERE id = ?')
          .get(id);
        const entry = db
          .prepare('SELECT * FROM utang_ledger WHERE id = ?')
          .get(ledgerId);

        return {
          customer: updatedCustomer,
          payment: entry,
          previous_balance: previousBalance,
        };
      });

      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to record payment',
      });
    }
  });

  router.post('/:id/charge', (req, res) => {
    const id = Number(req.params.id);
    const amount = roundMoney(Number(req.body?.amount ?? 0));
    const note = String(req.body?.note ?? 'Manual Utang entry').trim();

    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Amount must be greater than 0' });
      return;
    }

    try {
      const result = transaction(() => {
        const customer = db
          .prepare('SELECT * FROM customers WHERE id = ?')
          .get(id) as { id: number; name: string; current_balance: number } | undefined;
        if (!customer) {
          throw new Error('Customer not found');
        }

        const now = localNowString();
        const nextBalance = roundMoney(Number(customer.current_balance) + amount);

        db.prepare(
          'UPDATE customers SET current_balance = ?, updated_at = ? WHERE id = ?'
        ).run(nextBalance, now, id);

        const info = db
          .prepare(
            `INSERT INTO utang_ledger
              (customer_id, type, amount, balance_after, payment_method, sale_id, gcash_tx_id, note, created_at)
             VALUES (?, 'manual_charge', ?, ?, NULL, NULL, NULL, ?, ?)`
          )
          .run(id, amount, nextBalance, note, now);

        return {
          customer: db.prepare('SELECT * FROM customers WHERE id = ?').get(id),
          entry: db
            .prepare('SELECT * FROM utang_ledger WHERE id = ?')
            .get(Number(info.lastInsertRowid)),
        };
      });

      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to add manual Utang',
      });
    }
  });

  return router;
}
