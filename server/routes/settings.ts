import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Router } from 'express';
import { PosDatabase, localDateString, localNowString } from '../db.ts';

function getLocalLanUrls(port: number): string[] {
  const urls: string[] = [];
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        urls.push(`http://${net.address}:${port}`);
      }
    }
  }
  return urls;
}

export function createSettingsRouter(posDb: PosDatabase, port: number) {
  const router = Router();
  const { db, dbPath } = posDb;

  function readSettingsMap(): Record<string, string> {
    const rows = db
      .prepare('SELECT key, value FROM settings')
      .all() as Array<{ key: string; value: string }>;
    const map: Record<string, string> = {};
    for (const r of rows) {
      map[r.key] = r.value;
    }
    return map;
  }

  router.get('/', (_req, res) => {
    res.json({
      settings: readSettingsMap(),
      network: {
        port,
        localhost: `http://localhost:${port}`,
        lanUrls: getLocalLanUrls(port),
      },
      databasePath: dbPath,
    });
  });

  router.put('/', (req, res) => {
    const body = req.body ?? {};
    const allowedKeys = new Set([
      'store_name',
      'store_address',
      'store_phone',
      'receipt_width',
      'receipt_footer',
      'auto_open_receipt',
      'gcash_overflow_rate_percent',
      'eload_default_fee',
      'bills_default_fee',
      'low_stock_default_threshold',
    ]);

    const upsert = db.prepare(
      'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)'
    );

    posDb.transaction(() => {
      for (const [k, v] of Object.entries(body)) {
        if (!allowedKeys.has(k)) continue;
        upsert.run(k, String(v ?? '').trim());
      }
    });

    res.json({ settings: readSettingsMap() });
  });

  router.get('/backup/sqlite', (_req, res) => {
    if (dbPath === ':memory:') {
      res.status(400).json({ error: 'Cannot export backup from in-memory database' });
      return;
    }

    const filename = `pos-backup-${localDateString()}.sqlite`;
    const tempPath = path.join(
      os.tmpdir(),
      `saripos-backup-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`
    );

    try {
      const escaped = tempPath.replace(/'/g, "''");
      db.exec(`VACUUM INTO '${escaped}';`);
      const buffer = fs.readFileSync(tempPath);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to create SQLite backup',
      });
    } finally {
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // ignore cleanup error
      }
    }
  });

  router.post('/reset-transactions', (_req, res) => {
    const now = localNowString();
    posDb.transaction(() => {
      db.exec(`
        DELETE FROM utang_ledger;
        DELETE FROM sale_items;
        DELETE FROM sales;
        DELETE FROM gcash_transactions;
        DELETE FROM wallet_ledger;
        DELETE FROM reconciliations;
      `);
      db.prepare('UPDATE wallets SET balance = 0, updated_at = ?').run(now);
      db.prepare('UPDATE customers SET current_balance = 0, updated_at = ?').run(now);
    });
    res.json({ ok: true });
  });

  return router;
}
