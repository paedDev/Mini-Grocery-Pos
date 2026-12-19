import { Router } from 'express';
import {
  PosDatabase,
  adjustWallet,
  localNowString,
  roundMoney,
} from '../db.ts';

export function createWalletsRouter(posDb: PosDatabase) {
  const router = Router();
  const { db, transaction } = posDb;

  function getWalletMap() {
    const rows = db
      .prepare('SELECT wallet_type, balance, updated_at FROM wallets')
      .all() as Array<{ wallet_type: string; balance: number; updated_at: string }>;
    const cash = rows.find((r) => r.wallet_type === 'cash_drawer');
    const gcash = rows.find((r) => r.wallet_type === 'gcash_wallet');
    return {
      cash_drawer: roundMoney(Number(cash?.balance ?? 0)),
      gcash_wallet: roundMoney(Number(gcash?.balance ?? 0)),
      combined_total: roundMoney(
        Number(cash?.balance ?? 0) + Number(gcash?.balance ?? 0)
      ),
      updated_at: {
        cash_drawer: cash?.updated_at ?? '',
        gcash_wallet: gcash?.updated_at ?? '',
      },
    };
  }

  router.get('/', (_req, res) => {
    res.json({ wallets: getWalletMap() });
  });

  router.get('/ledger', (req, res) => {
    const walletType = String(req.query.wallet_type ?? '').trim();
    const from = String(req.query.from ?? '').trim();
    const to = String(req.query.to ?? '').trim();
    const limit = Math.min(Math.max(Number(req.query.limit ?? 100), 1), 500);

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (walletType === 'cash_drawer' || walletType === 'gcash_wallet') {
      conditions.push('wallet_type = ?');
      params.push(walletType);
    }
    if (from) {
      conditions.push('substr(created_at, 1, 10) >= ?');
      params.push(from);
    }
    if (to) {
      conditions.push('substr(created_at, 1, 10) <= ?');
      params.push(to);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const ledger = db
      .prepare(
        `SELECT * FROM wallet_ledger ${where} ORDER BY id DESC LIMIT ?`
      )
      .all(...params, limit);

    res.json({ ledger, wallets: getWalletMap() });
  });

  router.post('/adjust', (req, res) => {
    const walletType = String(req.body?.wallet_type ?? '');
    if (walletType !== 'cash_drawer' && walletType !== 'gcash_wallet') {
      res.status(400).json({ error: 'wallet_type must be cash_drawer or gcash_wallet' });
      return;
    }

    const mode = String(req.body?.mode ?? 'add'); // 'add' | 'subtract' | 'set'
    const amount = roundMoney(Number(req.body?.amount ?? 0));
    const refType = String(req.body?.ref_type ?? 'adjustment').trim() || 'adjustment';
    const note = String(req.body?.note ?? '').trim();

    if (!Number.isFinite(amount) || (mode !== 'set' && amount <= 0)) {
      res.status(400).json({ error: 'Amount must be greater than 0' });
      return;
    }

    const wallets = transaction(() => {
      const now = localNowString();
      const current = db
        .prepare('SELECT balance FROM wallets WHERE wallet_type = ?')
        .get(walletType) as { balance: number } | undefined;
      const currentBal = roundMoney(Number(current?.balance ?? 0));

      let delta = amount;
      if (mode === 'subtract') {
        delta = -amount;
      } else if (mode === 'set') {
        delta = roundMoney(amount - currentBal);
      }

      if (delta !== 0) {
        adjustWallet(
          db,
          walletType,
          delta,
          refType,
          null,
          note || `${refType} (${mode})`,
          now
        );
      }
      return getWalletMap();
    });

    res.status(201).json({ wallets });
  });

  router.post('/transfer', (req, res) => {
    const direction = String(req.body?.direction ?? '');
    if (direction !== 'cash_to_gcash' && direction !== 'gcash_to_cash') {
      res
        .status(400)
        .json({ error: 'direction must be cash_to_gcash or gcash_to_cash' });
      return;
    }

    const amount = roundMoney(Number(req.body?.amount ?? 0));
    const transferFee = Math.max(0, roundMoney(Number(req.body?.transfer_fee ?? 0)));
    const note = String(req.body?.note ?? '').trim();

    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Transfer amount must be greater than 0' });
      return;
    }

    const wallets = transaction(() => {
      const now = localNowString();
      if (direction === 'cash_to_gcash') {
        const cashOut = roundMoney(amount + transferFee);
        adjustWallet(
          db,
          'cash_drawer',
          -cashOut,
          'wallet_replenish',
          null,
          note ||
            `Replenish GCash ₱${amount.toFixed(2)}${transferFee > 0 ? ` (+₱${transferFee.toFixed(2)} fee)` : ''}`,
          now
        );
        adjustWallet(
          db,
          'gcash_wallet',
          amount,
          'wallet_replenish',
          null,
          note || `Replenished from Cash Drawer`,
          now
        );
      } else {
        const gcashOut = roundMoney(amount + transferFee);
        adjustWallet(
          db,
          'gcash_wallet',
          -gcashOut,
          'wallet_replenish',
          null,
          note ||
            `Withdraw to Cash Drawer ₱${amount.toFixed(2)}${transferFee > 0 ? ` (+₱${transferFee.toFixed(2)} fee)` : ''}`,
          now
        );
        adjustWallet(
          db,
          'cash_drawer',
          amount,
          'wallet_replenish',
          null,
          note || `Withdrawn from GCash Wallet`,
          now
        );
      }
      return getWalletMap();
    });

    res.status(201).json({ wallets });
  });

  router.get('/reconciliations', (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit ?? 30), 1), 200);
    const reconciliations = db
      .prepare('SELECT * FROM reconciliations ORDER BY id DESC LIMIT ?')
      .all(limit);
    res.json({ reconciliations });
  });

  router.post('/reconcile', (req, res) => {
    const countedCash = roundMoney(Number(req.body?.counted_cash));
    const countedGcash = roundMoney(Number(req.body?.counted_gcash));
    const syncBalances = Boolean(req.body?.sync_balances);
    const note = String(req.body?.note ?? '').trim();

    if (!Number.isFinite(countedCash) || !Number.isFinite(countedGcash)) {
      res.status(400).json({ error: 'Counted cash and counted GCash must be valid numbers' });
      return;
    }

    const result = transaction(() => {
      const now = localNowString();
      const current = getWalletMap();
      const expectedCash = current.cash_drawer;
      const expectedGcash = current.gcash_wallet;
      const cashVariance = roundMoney(countedCash - expectedCash);
      const gcashVariance = roundMoney(countedGcash - expectedGcash);

      const info = db
        .prepare(
          `INSERT INTO reconciliations
            (expected_cash, counted_cash, cash_variance, expected_gcash, counted_gcash, gcash_variance, synced_balances, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          expectedCash,
          countedCash,
          cashVariance,
          expectedGcash,
          countedGcash,
          gcashVariance,
          syncBalances ? 1 : 0,
          note,
          now
        );

      const recId = Number(info.lastInsertRowid);

      if (syncBalances) {
        if (cashVariance !== 0) {
          adjustWallet(
            db,
            'cash_drawer',
            cashVariance,
            'reconciliation_sync',
            recId,
            `End-of-day count sync (${cashVariance >= 0 ? '+' : ''}₱${cashVariance.toFixed(2)})`,
            now
          );
        }
        if (gcashVariance !== 0) {
          adjustWallet(
            db,
            'gcash_wallet',
            gcashVariance,
            'reconciliation_sync',
            recId,
            `End-of-day GCash sync (${gcashVariance >= 0 ? '+' : ''}₱${gcashVariance.toFixed(2)})`,
            now
          );
        }
      }

      return {
        reconciliation: db
          .prepare('SELECT * FROM reconciliations WHERE id = ?')
          .get(recId),
        wallets: getWalletMap(),
      };
    });

    res.status(201).json(result);
  });

  return router;
}
