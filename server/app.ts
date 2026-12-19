import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { PosDatabase } from './db.ts';
import { createGcashRouter } from './routes/gcash.ts';
import { createProductsRouter } from './routes/products.ts';
import { createReportsRouter } from './routes/reports.ts';
import { createSalesRouter } from './routes/sales.ts';
import { createSettingsRouter } from './routes/settings.ts';
import { createUtangRouter } from './routes/utang.ts';
import { createWalletsRouter } from './routes/wallets.ts';

export function createApp(posDb: PosDatabase, port = 3001) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, offline: true, dbPath: posDb.dbPath });
  });

  app.use('/api/products', createProductsRouter(posDb));
  app.use('/api/sales', createSalesRouter(posDb));
  app.use('/api/gcash', createGcashRouter(posDb));
  app.use('/api/customers', createUtangRouter(posDb));
  app.use('/api/wallets', createWalletsRouter(posDb));
  app.use('/api/reports', createReportsRouter(posDb));
  app.use('/api/settings', createSettingsRouter(posDb, port));

  // Serve built frontend in offline production mode
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
        return;
      }
      next();
    });
  }

  return app;
}
