# SariPOS — Offline Mini Grocery POS Implementation Plan

## Goal
Build a 100% offline Point of Sale (POS) web application tailored for a Philippine mini grocery / sari-sari store, running locally on the store PC with **Node.js (Express) + built-in SQLite (`node:sqlite`)** and a **React + TypeScript + Tailwind CSS** frontend. Once built, it requires zero internet access and is optionally reachable from phones/tablets on the same local store Wi-Fi.

---

## Key Requirements & Design Decisions

| Area | Decision |
| --- | --- |
| **Runtime & Storage** | Node.js 22+ + Express + built-in `node:sqlite` (`data/pos.sqlite` in WAL mode) — zero native C++ build dependencies on Windows |
| **Access & Auth** | No login / PIN wall — opens directly to POS for instant checkout speed |
| **Products & Units** | Supports both barcoded and non-barcoded/loose items with decimal quantities (`0.25`, `0.5`, `1` kg) and quick-tap presets |
| **Out-of-Stock Rule** | Allows checkout with a clear warning badge (stock can go negative) so the counter never stalls; negative/low items appear prominently in Low-Stock Alerts |
| **Barcode Scanning** | Global USB/Bluetooth HID keyboard-wedge scanner listener (with Web Audio beep feedback + 1-click Quick-Add for unknown barcodes) + Webcam/Camera fallback (`html5-qrcode`) |
| **GCash Fees** | Shared configurable fee bracket table for Cash In & Cash Out (2% overflow fallback above top tier), editable in Settings + per-transaction manual override |
| **GCash Cash In on Utang** | Supported — sends GCash immediately (`gcash_wallet - P`), records `P + F` in the customer's Utang ledger, updates Cash Drawer when paid later |
| **Utang Tracker** | Unified ledger for grocery tabs, GCash Cash In on Utang, manual balances, and partial/full Cash or GCash payments; optional credit limit (warn + allow override) + days since last payment / oldest unpaid charge |
| **Receipts** | Non-blocking "Sale Complete" banner with 1-click Print Receipt button (optional auto-open toggle in Settings); 58mm & 80mm `@media print` thermal layout |
| **Daily Closing** | Wallet Replenishment transfers (Cash ↔ GCash with optional bank/agent fee) + End-of-Day Cash/GCash Count Reconciliation (shortage/overage tracking) + 1-click `.sqlite` backup & CSV exports |

---

## System Architecture

```mermaid
flowchart LR
    subgraph StorePC["Store PC (100% Offline)"]
        UI["React + Vite + Tailwind UI\n(POS, GCash, Inventory, Utang, Dashboard, Settings)"]
        Scanner["USB/BT HID Listener\n+ Webcam Scanner (html5-qrcode)"]
        Printer["58mm / 80mm Print View\n(@media print)"]
        API["Node.js + Express API\n(0.0.0.0:3001)"]
        DB[("SQLite Database\ndata/pos.sqlite (WAL)")]
    end

    Scanner --> UI
    UI --> Printer
    UI <-->|"Local REST API (/api/*)"| API
    API <-->|"node:sqlite (ACID Transactions)"| DB
```

---

## Accounting Rules (Cash Drawer, GCash Wallet & Utang)

Every transaction executes inside a single SQLite `BEGIN IMMEDIATE` transaction and writes immutable ledger rows (`wallet_ledger`, `stock_movements`, `utang_ledger`).

### 1. Grocery Checkout (`POST /api/sales`)
- **Cash**: `cash_drawer += total_amount`
- **GCash**: `gcash_wallet += total_amount`
- **Utang**: `customers.current_balance += total_amount` (logs `utang_ledger` charge linked to `sale_id`)
- **Split (Partial Cash/GCash + Utang)**: Credits respective wallets and adds remaining `utang_amount` to `customers.current_balance`
- **Stock**: `products.stock_qty -= qty` (decimal `REAL`, allowed to go negative with warning)
- **Void Sale**: Atomically restores `stock_qty`, reverses wallet deltas, and reverses any `utang_amount`.

### 2. GCash Services (`POST /api/gcash/transactions`)
Let Principal = `P` and Service Fee = `F`:
- **Cash In (Paid in Cash)**:
  - `cash_drawer += (P + F)`
  - `gcash_wallet -= P`
  - Fee Profit = `F`
- **Cash In (On Utang)**:
  - `cash_drawer += 0`
  - `gcash_wallet -= P`
  - `customers.current_balance += (P + F)` (logs `utang_ledger` charge linked to `gcash_tx_id`)
  - Fee Profit = `F`
- **Cash Out — Mode A (Fee Deducted / Paid in Cash)**:
  - Customer sends `P` via GCash; net cash given out is `P - F`
  - `gcash_wallet += P`
  - `cash_drawer -= (P - F)`
  - Fee Profit = `F`
- **Cash Out — Mode B (Fee Included in GCash)**:
  - Customer sends `P + F` via GCash; store hands out full `P` cash
  - `gcash_wallet += (P + F)`
  - `cash_drawer -= P`
  - Fee Profit = `F`
- **Void GCash**: Atomically reverses `cash_drawer_delta`, `gcash_wallet_delta`, and any `utang_amount`.

### 3. Utang Payments (`POST /api/customers/:id/payment`)
- `customers.current_balance -= payment_amount`
- If paid via **Cash**: `cash_drawer += payment_amount`
- If paid via **GCash**: `gcash_wallet += payment_amount`

### 4. Wallet Replenishment & End-of-Day Reconciliation
- **Cash → GCash Replenish**: `cash_drawer -= (amount + transfer_fee)`, `gcash_wallet += amount`
- **GCash → Cash Withdraw**: `gcash_wallet -= (amount + transfer_fee)`, `cash_drawer += amount`
- **End-of-Day Count**: Records `expected_cash`, `counted_cash`, `cash_variance`, `expected_gcash`, `counted_gcash`, `gcash_variance`; optionally syncs live wallet balances with an explicit `reconciliation_sync` ledger entry.

---

## Database Schema (`server/db.ts`)

```mermaid
erDiagram
    PRODUCTS ||--o{ SALE_ITEMS : "sold in"
    PRODUCTS ||--o{ STOCK_MOVEMENTS : "tracked by"
    SALES ||--|{ SALE_ITEMS : "contains"
    CUSTOMERS ||--o{ SALES : "buys on utang"
    CUSTOMERS ||--o{ GCASH_TRANSACTIONS : "cash-in on utang"
    CUSTOMERS ||--o{ UTANG_LEDGER : "has ledger"
    WALLETS ||--o{ WALLET_LEDGER : "recorded in"
```

Tables: `settings`, `wallets`, `wallet_ledger`, `gcash_fee_brackets`, `products`, `stock_movements`, `customers`, `sales`, `sale_items`, `gcash_transactions`, `utang_ledger`, `reconciliations`.

---

## Commit-by-Commit Build Roadmap

1. **Commit 1 — Project Setup & SQLite Schema**
   - `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/index.css`, `start-pos.bat`, `.gitignore`, `server/db.ts`, `IMPLEMENTATION_PLAN.md`, `.agents/skills/mini-grocery-pos/SKILL.md`.
2. **Commit 2 — Backend REST API & Automated Accounting Tests**
   - `server/app.ts`, `server/index.ts`, `server/routes/{products,sales,gcash,utang,wallets,reports,settings}.ts`, `server/tests/api.test.ts` verified via `npm.cmd test`.
3. **Commit 3 — Frontend Foundation, Barcode Scanner & POS Checkout**
   - `src/lib/{api,format,sound}.ts`, `src/hooks/useBarcodeScanner.ts`, `src/components/{Layout,CameraScannerModal,ReceiptModal}.tsx`, `src/pages/PosPage.tsx`, `src/App.tsx`, `src/main.tsx`.
4. **Commit 4 — GCash Services & Inventory Management**
   - `src/pages/GcashPage.tsx` (Cash In/Out, bracket calculator, Utang Cash In, handover banner), `src/pages/InventoryPage.tsx` (decimal units, restock modal, low-stock alerts, sample seed).
5. **Commit 5 — Utang Tracker, Dashboard/Reconciliation & Settings/Backup**
   - `src/pages/UtangPage.tsx`, `src/pages/DashboardPage.tsx`, `src/pages/SettingsPage.tsx`.
6. **Final Verification**
   - `npm.cmd test`, `npm.cmd run build`, and live end-to-end check on `http://localhost:3001`.
