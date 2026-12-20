import { Router } from 'express';
import {
  PosDatabase,
  adjustWallet,
  computeGcashBracketFee,
  generateReceiptNo,
  localNowString,
  roundMoney,
} from '../db.ts';

export function createGcashRouter(posDb: PosDatabase) {
  const router = Router();
  const { db, transaction } = posDb;

  router.get('/brackets', (_req, res) => {
    const brackets = db
      .prepare(
        'SELECT * FROM gcash_fee_brackets ORDER BY min_amount ASC, sort_order ASC'
      )
      .all();
    const rateRow = db
      .prepare("SELECT value FROM settings WHERE key = 'gcash_overflow_rate_percent'")
      .get() as { value: string } | undefined;

    res.json({
      brackets,
      overflow_rate_percent: Number(rateRow?.value ?? 2),
    });
  });

  router.put('/brackets', (req, res) => {
    const rawBrackets = Array.isArray(req.body?.brackets) ? req.body.brackets : null;
    if (!rawBrackets || rawBrackets.length === 0) {
      res.status(400).json({ error: 'At least one fee bracket is required' });
      return;
    }

    const overflowRate =
      req.body?.overflow_rate_percent !== undefined
        ? Number(req.body.overflow_rate_percent)
        : undefined;

    try {
      const saved = transaction(() => {
        db.prepare('DELETE FROM gcash_fee_brackets').run();
        const insert = db.prepare(
          'INSERT INTO gcash_fee_brackets (min_amount, max_amount, fee, sort_order) VALUES (?, ?, ?, ?)'
        );
        rawBrackets.forEach(
          (b: { min_amount: number; max_amount: number; fee: number }, idx: number) => {
            const minA = roundMoney(Number(b.min_amount));
            const maxA = roundMoney(Number(b.max_amount));
            const fee = roundMoney(Number(b.fee));
            if (minA <= 0 || maxA < minA || fee < 0) {
              throw new Error(`Invalid fee bracket at row ${idx + 1}`);
            }
            insert.run(minA, maxA, fee, idx + 1);
          }
        );

        if (overflowRate !== undefined && Number.isFinite(overflowRate) && overflowRate >= 0) {
          db.prepare(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('gcash_overflow_rate_percent', ?)"
          ).run(String(overflowRate));
        }

        return db
          .prepare(
            'SELECT * FROM gcash_fee_brackets ORDER BY min_amount ASC, sort_order ASC'
          )
          .all();
      });

      res.json({ brackets: saved });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to save fee brackets',
      });
    }
  });

  router.get('/calculate-fee', (req, res) => {
    const amount = roundMoney(Number(req.query.amount ?? 0));
    const fee = computeGcashBracketFee(db, amount);
    res.json({ amount, fee });
  });

  router.get('/transactions', (req, res) => {
    const from = String(req.query.from ?? '').trim();
    const to = String(req.query.to ?? '').trim();
    const type = String(req.query.type ?? '').trim();
    const status = String(req.query.status ?? '').trim();
    const limit = Math.min(Math.max(Number(req.query.limit ?? 100), 1), 500);

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (from) {
      conditions.push('substr(g.created_at, 1, 10) >= ?');
      params.push(from);
    }
    if (to) {
      conditions.push('substr(g.created_at, 1, 10) <= ?');
      params.push(to);
    }
    if (type && type !== 'all') {
      conditions.push('g.type = ?');
      params.push(type);
    }
    if (status && status !== 'all') {
      conditions.push('g.status = ?');
      params.push(status);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const transactions = db
      .prepare(
        `SELECT g.*, c.name as linked_customer_name
         FROM gcash_transactions g
         LEFT JOIN customers c ON c.id = g.customer_id
         ${where}
         ORDER BY g.id DESC
         LIMIT ?`
      )
      .all(...params, limit);

    const summaryConditions = [...conditions, "g.status = 'completed'"];
    const summaryWhere = `WHERE ${summaryConditions.join(' AND ')}`;
    const summary = db
      .prepare(
        `SELECT
          COUNT(*) as txCount,
          COALESCE(SUM(CASE WHEN g.type = 'cash_in' THEN g.amount ELSE 0 END), 0) as cashInVolume,
          COALESCE(SUM(CASE WHEN g.type = 'cash_out' THEN g.amount ELSE 0 END), 0) as cashOutVolume,
          COALESCE(SUM(CASE WHEN g.type = 'eload' THEN g.amount ELSE 0 END), 0) as eloadVolume,
          COALESCE(SUM(CASE WHEN g.type = 'bills' THEN g.amount ELSE 0 END), 0) as billsVolume,
          COALESCE(SUM(g.fee), 0) as totalFeeProfit,
          COALESCE(SUM(g.utang_amount), 0) as cashInUtangTotal
        FROM gcash_transactions g
        ${summaryWhere}`
      )
      .get(...params) as Record<string, number>;

    res.json({
      transactions,
      summary: {
        txCount: Number(summary?.txCount ?? 0),
        cashInVolume: roundMoney(Number(summary?.cashInVolume ?? 0)),
        cashOutVolume: roundMoney(Number(summary?.cashOutVolume ?? 0)),
        eloadVolume: roundMoney(Number(summary?.eloadVolume ?? 0)),
        billsVolume: roundMoney(Number(summary?.billsVolume ?? 0)),
        totalFeeProfit: roundMoney(Number(summary?.totalFeeProfit ?? 0)),
        cashInUtangTotal: roundMoney(Number(summary?.cashInUtangTotal ?? 0)),
      },
    });
  });

  router.post('/transactions', (req, res) => {
    const type = String(req.body?.type ?? '');
    if (
      type !== 'cash_in' &&
      type !== 'cash_out' &&
      type !== 'eload' &&
      type !== 'bills'
    ) {
      res.status(400).json({
        error: 'Transaction type must be cash_in, cash_out, eload, or bills',
      });
      return;
    }

    const amount = roundMoney(Number(req.body?.amount ?? 0));
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Amount must be greater than 0' });
      return;
    }

    const hasCustomFee =
      req.body?.fee !== undefined && req.body?.fee !== null && req.body?.fee !== '';
    let defaultFee = 0;
    if (!hasCustomFee) {
      if (type === 'eload') {
        const row = db
          .prepare("SELECT value FROM settings WHERE key = 'eload_default_fee'")
          .get() as { value: string } | undefined;
        defaultFee = roundMoney(Number(row?.value ?? 3));
      } else if (type === 'bills') {
        const row = db
          .prepare("SELECT value FROM settings WHERE key = 'bills_default_fee'")
          .get() as { value: string } | undefined;
        defaultFee = roundMoney(Number(row?.value ?? 20));
      } else {
        defaultFee = computeGcashBracketFee(db, amount);
      }
    }
    const fee = hasCustomFee ? roundMoney(Number(req.body.fee)) : defaultFee;
    if (!Number.isFinite(fee) || fee < 0) {
      res.status(400).json({ error: 'Fee cannot be negative' });
      return;
    }

    const rawPaymentMethod = String(req.body?.payment_method ?? 'cash');
    const rawFeeMode = String(req.body?.fee_mode ?? 'deduct_from_payout');
    const customerId = req.body?.customer_id ? Number(req.body.customer_id) : null;
    const customerNameInput = String(req.body?.customer_name ?? '').trim();
    const customerMobile = String(req.body?.customer_mobile ?? '').trim();
    const gcashRefNo = String(req.body?.gcash_ref_no ?? '').trim();
    const serviceProvider = String(req.body?.service_provider ?? '').trim();
    const promoOrBiller = String(req.body?.promo_or_biller ?? '').trim();
    const accountNumber = String(req.body?.account_number ?? '').trim();
    const accountName = String(req.body?.account_name ?? '').trim();
    const billEmail = String(req.body?.bill_email ?? '').trim();
    const ecpayRefNo = String(req.body?.ecpay_ref_no ?? '').trim();
    const dueDate = String(req.body?.due_date ?? '').trim();
    const notes = String(req.body?.notes ?? '').trim();

    try {
      const result = transaction(() => {
        const now = localNowString();
        const warnings: string[] = [];

        let paymentMethod: 'cash' | 'utang' = 'cash';
        let feeMode = 'cash';
        let cashDrawerDelta = 0;
        let gcashWalletDelta = 0;
        let utangAmount = 0;

        if (type === 'cash_in' || type === 'eload' || type === 'bills') {
          const typeName =
            type === 'eload'
              ? 'E-Load'
              : type === 'bills'
                ? 'Bills Payment'
                : 'GCash Cash In';
          if (rawPaymentMethod === 'utang') {
            if (!customerId) {
              throw new Error(`Customer is required for ${typeName} on Utang`);
            }
            paymentMethod = 'utang';
            feeMode = 'utang';
            cashDrawerDelta = 0;
            gcashWalletDelta = -amount;
            utangAmount = roundMoney(amount + fee);
          } else {
            paymentMethod = 'cash';
            feeMode = 'cash';
            cashDrawerDelta = roundMoney(amount + fee);
            gcashWalletDelta = -amount;
            utangAmount = 0;
          }
        } else {
          // cash_out
          paymentMethod = 'cash';
          if (rawFeeMode === 'included_in_gcash') {
            feeMode = 'included_in_gcash';
            gcashWalletDelta = roundMoney(amount + fee);
            cashDrawerDelta = -amount;
          } else {
            feeMode = 'deduct_from_payout';
            if (fee > amount) {
              throw new Error(
                'Fee cannot exceed principal amount when deducted from payout'
              );
            }
            gcashWalletDelta = amount;
            cashDrawerDelta = -roundMoney(amount - fee);
          }
        }

        let customerRow:
          | { id: number; name: string; current_balance: number; credit_limit: number | null }
          | undefined;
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

        const effectiveCustomerName =
          customerNameInput || accountName || customerRow?.name || '';
        const prefix = type === 'eload' ? 'EL' : type === 'bills' ? 'BL' : 'GC';
        const receiptNo = generateReceiptNo(db, prefix, 'gcash_transactions');

        const info = db
          .prepare(
            `INSERT INTO gcash_transactions
              (receipt_no, type, amount, fee, fee_mode, payment_method, cash_drawer_delta, gcash_wallet_delta, utang_amount,
               customer_id, customer_name, customer_mobile, gcash_ref_no,
               service_provider, promo_or_biller, account_number, account_name, bill_email, ecpay_ref_no, due_date,
               notes, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`
          )
          .run(
            receiptNo,
            type,
            amount,
            fee,
            feeMode,
            paymentMethod,
            cashDrawerDelta,
            gcashWalletDelta,
            utangAmount,
            customerRow?.id ?? null,
            effectiveCustomerName,
            customerMobile,
            gcashRefNo,
            serviceProvider,
            promoOrBiller,
            accountNumber,
            accountName,
            billEmail,
            ecpayRefNo,
            dueDate,
            notes,
            now
          );

        const txId = Number(info.lastInsertRowid);
        const refType =
          type === 'eload'
            ? 'eload'
            : type === 'bills'
              ? 'bills_payment'
              : type === 'cash_in'
                ? 'gcash_cash_in'
                : 'gcash_cash_out';
        const label =
          type === 'eload'
            ? `E-Load ${receiptNo}${serviceProvider ? ` (${serviceProvider})` : ''}${paymentMethod === 'utang' ? ' [Utang]' : ''}`
            : type === 'bills'
              ? `Bills ${receiptNo}${promoOrBiller ? ` (${promoOrBiller})` : ''}${paymentMethod === 'utang' ? ' [Utang]' : ''}`
              : type === 'cash_in'
                ? `GCash Cash In ${receiptNo}${paymentMethod === 'utang' ? ' (Utang)' : ''}`
                : `GCash Cash Out ${receiptNo}`;

        let nextCashBalance: number | undefined;
        let nextGcashBalance: number | undefined;

        if (cashDrawerDelta !== 0) {
          nextCashBalance = adjustWallet(
            db,
            'cash_drawer',
            cashDrawerDelta,
            refType,
            txId,
            label,
            now
          );
          if (nextCashBalance < 0) {
            warnings.push(
              `Cash drawer balance is negative (₱${nextCashBalance.toFixed(2)}). Consider logging your opening float.`
            );
          }
        }
        if (gcashWalletDelta !== 0) {
          nextGcashBalance = adjustWallet(
            db,
            'gcash_wallet',
            gcashWalletDelta,
            refType,
            txId,
            label,
            now
          );
          if (nextGcashBalance < 0) {
            warnings.push(
              `GCash wallet balance is negative (₱${nextGcashBalance.toFixed(2)}). Consider logging a top-up or float.`
            );
          }
        }

        if (utangAmount > 0 && customerRow) {
          const nextCustomerBalance = roundMoney(
            Number(customerRow.current_balance) + utangAmount
          );
          db.prepare(
            'UPDATE customers SET current_balance = ?, updated_at = ? WHERE id = ?'
          ).run(nextCustomerBalance, now, customerRow.id);

          db.prepare(
            `INSERT INTO utang_ledger
              (customer_id, type, amount, balance_after, payment_method, sale_id, gcash_tx_id, note, created_at)
             VALUES (?, 'charge', ?, ?, NULL, NULL, ?, ?, ?)`
          ).run(
            customerRow.id,
            utangAmount,
            nextCustomerBalance,
            txId,
            `${label} (₱${amount.toFixed(2)} + ₱${fee.toFixed(2)} fee)`,
            now
          );

          if (
            customerRow.credit_limit !== null &&
            customerRow.credit_limit > 0 &&
            nextCustomerBalance > customerRow.credit_limit
          ) {
            warnings.push(
              `${customerRow.name}'s Utang balance (₱${nextCustomerBalance.toFixed(2)}) exceeded credit limit (₱${customerRow.credit_limit.toFixed(2)})`
            );
          }
        }

        const tx = db
          .prepare('SELECT * FROM gcash_transactions WHERE id = ?')
          .get(txId);
        const wallets = db.prepare('SELECT * FROM wallets').all();

        return { transaction: tx, wallets, warnings };
      });

      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error ? err.message : 'Failed to record GCash transaction',
      });
    }
  });

  router.post('/transactions/:id/void', (req, res) => {
    const id = Number(req.params.id);
    const reason = String(req.body?.reason ?? 'Voided by store').trim();

    try {
      const updated = transaction(() => {
        const tx = db
          .prepare('SELECT * FROM gcash_transactions WHERE id = ?')
          .get(id) as Record<string, unknown> | undefined;
        if (!tx) {
          throw new Error('GCash transaction not found');
        }
        if (tx.status === 'voided') {
          throw new Error('Transaction is already voided');
        }

        const now = localNowString();
        const receiptNo = String(tx.receipt_no);
        db.prepare(
          "UPDATE gcash_transactions SET status = 'voided', notes = ? WHERE id = ?"
        ).run(
          [String(tx.notes ?? ''), `VOID: ${reason}`].filter(Boolean).join(' | '),
          id
        );

        const cashDelta = roundMoney(Number(tx.cash_drawer_delta ?? 0));
        const gcashDelta = roundMoney(Number(tx.gcash_wallet_delta ?? 0));
        const utangAmount = roundMoney(Number(tx.utang_amount ?? 0));

        if (cashDelta !== 0) {
          adjustWallet(
            db,
            'cash_drawer',
            -cashDelta,
            'void_gcash',
            id,
            `Void GCash ${receiptNo}`,
            now
          );
        }
        if (gcashDelta !== 0) {
          adjustWallet(
            db,
            'gcash_wallet',
            -gcashDelta,
            'void_gcash',
            id,
            `Void GCash ${receiptNo}`,
            now
          );
        }

        if (utangAmount > 0 && tx.customer_id) {
          const customer = db
            .prepare('SELECT current_balance FROM customers WHERE id = ?')
            .get(Number(tx.customer_id)) as { current_balance: number } | undefined;
          if (customer) {
            const nextBal = roundMoney(Number(customer.current_balance) - utangAmount);
            db.prepare(
              'UPDATE customers SET current_balance = ?, updated_at = ? WHERE id = ?'
            ).run(nextBal, now, Number(tx.customer_id));

            db.prepare(
              `INSERT INTO utang_ledger
                (customer_id, type, amount, balance_after, payment_method, sale_id, gcash_tx_id, note, created_at)
               VALUES (?, 'void_reversal', ?, ?, NULL, NULL, ?, ?, ?)`
            ).run(
              Number(tx.customer_id),
              utangAmount,
              nextBal,
              id,
              `Voided GCash Cash In ${receiptNo}`,
              now
            );
          }
        }

        return db.prepare('SELECT * FROM gcash_transactions WHERE id = ?').get(id);
      });

      res.json({ transaction: updated });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error ? err.message : 'Failed to void GCash transaction',
      });
    }
  });

  return router;
}
