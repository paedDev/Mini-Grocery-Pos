import os from 'node:os';
import { createApp } from './app.ts';
import { createDatabase } from './db.ts';

const PORT = Number(process.env.PORT ?? 3001);
const posDb = createDatabase(process.env.POS_DB_PATH);
const app = createApp(posDb, PORT);

app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n================================================`);
  console.log(`  SariPOS — Offline Mini Grocery POS`);
  console.log(`  Local PC:   http://localhost:${PORT}`);
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`  Store WiFi: http://${net.address}:${PORT}`);
      }
    }
  }
  console.log(`  Database:   ${posDb.dbPath}`);
  console.log(`================================================\n`);
});
