import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../app.ts';
import { createDatabase } from '../db.ts';

let server: http.Server;
let baseUrl: string;
let tempDir: string;
let dbFile: string;

async function api<T = any>(
  urlPath: string,
  options?: { method?: string; body?: unknown }
): Promise<{ status: number; data: T }> {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options?.method ?? 'GET',
    headers: options?.body ? { 'Content-Type': 'application/json' } : undefined,
    body: options?.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data: any = text;
  try {
    data = JSON.parse(text);
  } catch {
    // non-json response (e.g. csv)
  }
  return { status: res.status, data };
}

describe('SariPOS Backend API & Accounting Invariants', () => {
  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saripos-test-'));
    dbFile = path.join(tempDir, 'test.sqlite');
    const posDb = createDatabase(dbFile);
    const app = createApp(posDb, 0);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore on windows if sqlite handle still closing
    }
  });

  it('manages products, unique barcodes, decimal stock, and low-stock filtering', async () => {
    const p1 = await api('/api/products', {
      method: 'POST',
      body: {
        barcode: '4800011122233',
        name: 'Pancit Canton',
        category: 'Noodles',
        unit: 'pack',
        cost_price: 12,
        selling_price: 16,
        stock_qty: 2,
        low_stock_threshold: 5,
      },
    });
    assert.equal(p1.status, 201);
    assert.equal(p1.data.product.barcode, '4800011122233');

    // Duplicate barcode rejected
    const dup = await api('/api/products', {
      method: 'POST',
      body: {
        barcode: '4800011122233',
        name: 'Duplicate Item',
        selling_price: 10,
      },
    });
    assert.equal(dup.status, 409);

    // Non-barcoded weighed item
    const rice = await api('/api/products', {
      method: 'POST',
      body: {
        barcode: '',
        name: 'Dinorado Rice',
        category: 'Rice',
        unit: 'kg',
        cost_price: 48,
        selling_price: 56,
        stock_qty: 10,
        low_stock_threshold: 3,
      },
    });
    assert.equal(rice.status, 201);
    assert.equal(rice.data.product.barcode, null);
    assert.equal(rice.data.product.allow_decimal, 1);

    // Barcode lookup
    const found = await api('/api/products/barcode/4800011122233');
    assert.equal(found.status, 200);
    assert.equal(found.data.product.name, 'Pancit Canton');

    // Low stock filter
    const low = await api('/api/products?lowStockOnly=true');
    assert.equal(low.data.products.length, 1);
    assert.equal(low.data.products[0].name, 'Pancit Canton');
  });

  it('handles grocery cash sale, decimal qty, never-stall negative stock, and atomic void', async () => {
    // Set opening cash float = 1000, gcash float = 5000
    await api('/api/wallets/adjust', {
      method: 'POST',
      body: { wallet_type: 'cash_drawer', mode: 'set', amount: 1000, ref_type: 'opening_balance', note: 'Opening cash' },
    });
    await api('/api/wallets/adjust', {
      method: 'POST',
      body: { wallet_type: 'gcash_wallet', mode: 'set', amount: 5000, ref_type: 'opening_balance', note: 'Opening GCash' },
    });

    const list = await api('/api/products');
    const canton = list.data.products.find((p: any) => p.name === 'Pancit Canton');
    const rice = list.data.products.find((p: any) => p.name === 'Dinorado Rice');

    // Sell 3 canton (stock was 2 -> goes to -1 with warning!) + 0.5 kg rice (cost 24, sell 28)
    // Subtotal = 3*16 + 0.5*56 = 48 + 28 = 76; Cost = 3*12 + 0.5*48 = 36 + 24 = 60; Profit = 16
    const saleRes = await api('/api/sales', {
      method: 'POST',
      body: {
        items: [
          { product_id: canton.id, qty: 3 },
          { product_id: rice.id, qty: 0.5 },
        ],
        payment_method: 'cash',
        amount_tendered: 100,
      },
    });
    assert.equal(saleRes.status, 201);
    assert.equal(saleRes.data.sale.total_amount, 76);
    assert.equal(saleRes.data.sale.gross_profit, 16);
    assert.equal(saleRes.data.sale.change_due, 24);
    assert.equal(saleRes.data.warnings.length, 1); // negative stock warning

    // Verify stock went to -1 and 9.5
    const afterList = await api('/api/products');
    const cantonAfter = afterList.data.products.find((p: any) => p.id === canton.id);
    const riceAfter = afterList.data.products.find((p: any) => p.id === rice.id);
    assert.equal(cantonAfter.stock_qty, -1);
    assert.equal(riceAfter.stock_qty, 9.5);

    // Verify cash drawer = 1076
    const w1 = await api('/api/wallets');
    assert.equal(w1.data.wallets.cash_drawer, 1076);

    // Void sale -> restores stock (2 and 10) and cash drawer (1000)
    const voidRes = await api(`/api/sales/${saleRes.data.sale.id}/void`, {
      method: 'POST',
      body: { reason: 'Customer cancelled' },
    });
    assert.equal(voidRes.status, 200);
    assert.equal(voidRes.data.sale.status, 'voided');

    const restoredList = await api('/api/products');
    assert.equal(restoredList.data.products.find((p: any) => p.id === canton.id).stock_qty, 2);
    assert.equal(restoredList.data.products.find((p: any) => p.id === rice.id).stock_qty, 10);

    const w2 = await api('/api/wallets');
    assert.equal(w2.data.wallets.cash_drawer, 1000);
  });

  it('tracks GCash Cash In (cash & utang), Cash Out (both fee modes), and atomic void', async () => {
    // Create customer for Utang tests
    const custRes = await api('/api/customers', {
      method: 'POST',
      body: { name: 'Aling Nena', phone: '09171234567', credit_limit: 1000 },
    });
    assert.equal(custRes.status, 201);
    const customerId = custRes.data.customer.id;

    // Bracket fee check: 1000 -> 15
    const calc = await api('/api/gcash/calculate-fee?amount=1000');
    assert.equal(calc.data.fee, 15);

    // 1. GCash Cash In (Paid in Cash): P=500, default fee=10
    // Cash Drawer: 1000 + 510 = 1510; GCash Wallet: 5000 - 500 = 4500
    const ciCash = await api('/api/gcash/transactions', {
      method: 'POST',
      body: { type: 'cash_in', amount: 500, payment_method: 'cash', customer_mobile: '09179998888' },
    });
    assert.equal(ciCash.status, 201);
    assert.equal(ciCash.data.transaction.fee, 10);
    let w = await api('/api/wallets');
    assert.equal(w.data.wallets.cash_drawer, 1510);
    assert.equal(w.data.wallets.gcash_wallet, 4500);

    // 2. GCash Cash In (On Utang): P=500, manual fee override=15
    // Cash Drawer unchanged (1510); GCash Wallet: 4500 - 500 = 4000; Customer Utang: +515
    const ciUtang = await api('/api/gcash/transactions', {
      method: 'POST',
      body: {
        type: 'cash_in',
        amount: 500,
        fee: 15,
        payment_method: 'utang',
        customer_id: customerId,
      },
    });
    assert.equal(ciUtang.status, 201);
    assert.equal(ciUtang.data.transaction.utang_amount, 515);
    w = await api('/api/wallets');
    assert.equal(w.data.wallets.cash_drawer, 1510);
    assert.equal(w.data.wallets.gcash_wallet, 4000);

    let ledger = await api(`/api/customers/${customerId}/ledger`);
    assert.equal(ledger.data.customer.current_balance, 515);

    // Void the GCash Cash In on Utang -> GCash back to 4500, customer balance back to 0
    const voidCi = await api(`/api/gcash/transactions/${ciUtang.data.transaction.id}/void`, {
      method: 'POST',
      body: { reason: 'Wrong number' },
    });
    assert.equal(voidCi.status, 200);
    w = await api('/api/wallets');
    assert.equal(w.data.wallets.gcash_wallet, 4500);
    ledger = await api(`/api/customers/${customerId}/ledger`);
    assert.equal(ledger.data.customer.current_balance, 0);

    // 3. GCash Cash Out — Mode A (deduct_from_payout): P=1000, fee=15
    // GCash Wallet: 4500 + 1000 = 5500; Cash Drawer: 1510 - (1000 - 15) = 525
    const coA = await api('/api/gcash/transactions', {
      method: 'POST',
      body: { type: 'cash_out', amount: 1000, fee_mode: 'deduct_from_payout' },
    });
    assert.equal(coA.status, 201);
    w = await api('/api/wallets');
    assert.equal(w.data.wallets.gcash_wallet, 5500);
    assert.equal(w.data.wallets.cash_drawer, 525);

    // 4. GCash Cash Out — Mode B (included_in_gcash): P=500, fee=10
    // GCash Wallet: 5500 + 510 = 6010; Cash Drawer: 525 - 500 = 25
    const coB = await api('/api/gcash/transactions', {
      method: 'POST',
      body: { type: 'cash_out', amount: 500, fee_mode: 'included_in_gcash' },
    });
    assert.equal(coB.status, 201);
    w = await api('/api/wallets');
    assert.equal(w.data.wallets.gcash_wallet, 6010);
    assert.equal(w.data.wallets.cash_drawer, 25);
  });

  it('tracks split Cash + Utang sale, partial Utang payment, wallet replenish, reconciliation, and backup', async () => {
    const customers = await api('/api/customers');
    const customerId = customers.data.customers[0].id;
    const products = await api('/api/products');
    const rice = products.data.products.find((p: any) => p.name === 'Dinorado Rice');

    // Buy 2 kg rice = 112 (cost 96, profit 16). Pay 50 Cash + 62 Utang.
    const splitSale = await api('/api/sales', {
      method: 'POST',
      body: {
        items: [{ product_id: rice.id, qty: 2 }],
        payment_method: 'split',
        cash_paid: 50,
        utang_amount: 62,
        customer_id: customerId,
      },
    });
    assert.equal(splitSale.status, 201);

    // Cash Drawer: 25 + 50 = 75; Customer Utang: 62
    let w = await api('/api/wallets');
    assert.equal(w.data.wallets.cash_drawer, 75);

    // Partial payment of 30 via Cash -> Cash Drawer: 105; Utang: 32
    const pay = await api(`/api/customers/${customerId}/payment`, {
      method: 'POST',
      body: { amount: 30, payment_method: 'cash', note: 'Partial bayad' },
    });
    assert.equal(pay.status, 201);
    assert.equal(pay.data.customer.current_balance, 32);

    w = await api('/api/wallets');
    assert.equal(w.data.wallets.cash_drawer, 105);

    // Wallet Replenish: GCash -> Cash 2000 with 15 transfer fee
    // GCash: 6010 - 2015 = 3995; Cash: 105 + 2000 = 2105
    const transfer = await api('/api/wallets/transfer', {
      method: 'POST',
      body: { direction: 'gcash_to_cash', amount: 2000, transfer_fee: 15, note: 'ATM withdrawal' },
    });
    assert.equal(transfer.status, 201);
    assert.equal(transfer.data.wallets.gcash_wallet, 3995);
    assert.equal(transfer.data.wallets.cash_drawer, 2105);

    // End-of-day reconciliation: counted_cash = 2100 (-5 short), counted_gcash = 3995 (0 variance), sync = true
    const rec = await api('/api/wallets/reconcile', {
      method: 'POST',
      body: { counted_cash: 2100, counted_gcash: 3995, sync_balances: true, note: 'Closing shift' },
    });
    assert.equal(rec.status, 201);
    assert.equal(rec.data.reconciliation.cash_variance, -5);
    assert.equal(rec.data.reconciliation.gcash_variance, 0);
    assert.equal(rec.data.wallets.cash_drawer, 2100);

    // Report summary check: grocery profit = 16, gcash fee profit = 10 + 15 + 10 = 35 -> combined = 51
    const report = await api('/api/reports/summary');
    assert.equal(report.status, 200);
    assert.equal(report.data.grocery.grossProfit, 16);
    assert.equal(report.data.gcash.feeProfit, 35);
    assert.equal(report.data.combinedProfit, 51);
    assert.equal(report.data.utang.totalUnpaid, 32);

    // Backup SQLite endpoint check
    const backupRes = await fetch(`${baseUrl}/api/settings/backup/sqlite`);
    assert.equal(backupRes.status, 200);
    const bytes = new Uint8Array(await backupRes.arrayBuffer());
    assert.ok(bytes.length > 4096, 'SQLite backup file should be non-empty');
  });

  it('tracks E-Load and Electric Bills Payment (GCash-funded, Cash & Utang, and atomic void)', async () => {
    const customers = await api('/api/customers');
    const customerId = customers.data.customers[0].id;
    const beforeWallets = (await api('/api/wallets')).data.wallets;
    const beforeCash = beforeWallets.cash_drawer;
    const beforeGcash = beforeWallets.gcash_wallet;
    const beforeUtang = (await api(`/api/customers/${customerId}/ledger`)).data
      .customer.current_balance;

    // 1. E-Load (Cash): P50 load + default P3 fee -> Cash +53, GCash -50
    const eload = await api('/api/gcash/transactions', {
      method: 'POST',
      body: {
        type: 'eload',
        amount: 50,
        payment_method: 'cash',
        service_provider: 'Smart',
        promo_or_biller: 'Go50',
        customer_mobile: '09171234567',
      },
    });
    assert.equal(eload.status, 201);
    assert.ok(eload.data.transaction.receipt_no.startsWith('EL-'));
    assert.equal(eload.data.transaction.fee, 3);
    assert.equal(eload.data.transaction.service_provider, 'Smart');
    assert.equal(eload.data.transaction.promo_or_biller, 'Go50');

    let w = (await api('/api/wallets')).data.wallets;
    assert.equal(w.cash_drawer, beforeCash + 53);
    assert.equal(w.gcash_wallet, beforeGcash - 50);

    // 2. ISECO Electric Bill Payment (Utang): P1200 + default P20 fee -> GCash -1200, Utang +1220
    const bill = await api('/api/gcash/transactions', {
      method: 'POST',
      body: {
        type: 'bills',
        amount: 1200,
        payment_method: 'utang',
        customer_id: customerId,
        service_provider: 'Electric',
        promo_or_biller: 'ISECO',
        account_number: '0101500650',
        account_name: 'Marcelino Laranang Sr',
        bill_email: 'paedstore@gmail.com',
        gcash_ref_no: '022657743',
        ecpay_ref_no: '20263089pyO7K8',
      },
    });
    assert.equal(bill.status, 201);
    assert.ok(bill.data.transaction.receipt_no.startsWith('BL-'));
    assert.equal(bill.data.transaction.fee, 20);
    assert.equal(bill.data.transaction.utang_amount, 1220);
    assert.equal(bill.data.transaction.account_number, '0101500650');
    assert.equal(bill.data.transaction.bill_email, 'paedstore@gmail.com');
    assert.equal(bill.data.transaction.ecpay_ref_no, '20263089pyO7K8');

    w = (await api('/api/wallets')).data.wallets;
    assert.equal(w.cash_drawer, beforeCash + 53);
    assert.equal(w.gcash_wallet, beforeGcash - 1250);
    let custBal = (await api(`/api/customers/${customerId}/ledger`)).data.customer
      .current_balance;
    assert.equal(custBal, beforeUtang + 1220);

    // Report summary reflects E-Load & Bills volumes and combined service fee profit
    const rep = (await api('/api/reports/summary')).data;
    assert.equal(rep.gcash.eloadVolume, 50);
    assert.equal(rep.gcash.billsVolume, 1200);
    assert.equal(rep.gcash.feeProfit, 35 + 3 + 20);

    // 3. Void the Electric Bill -> GCash and Utang reverse atomically
    const voidBill = await api(
      `/api/gcash/transactions/${bill.data.transaction.id}/void`,
      { method: 'POST', body: { reason: 'Wrong CAN' } }
    );
    assert.equal(voidBill.status, 200);
    w = (await api('/api/wallets')).data.wallets;
    assert.equal(w.gcash_wallet, beforeGcash - 50);
    custBal = (await api(`/api/customers/${customerId}/ledger`)).data.customer
      .current_balance;
    assert.equal(custBal, beforeUtang);
  });
});
