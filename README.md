# SariPOS — Offline Mini Grocery POS System

A 100% offline Point of Sale (POS) web application built for Philippine mini grocery & sari-sari stores using **React + TypeScript + Tailwind CSS + Express + Node.js built-in SQLite (`node:sqlite`)**.

## Features
- **Cashier (POS) & Barcode Scanning**:
  - Plug-and-play USB / Bluetooth HID barcode scanner support + Webcam / Phone camera fallback (`html5-qrcode`)
  - Unknown-barcode 1-click Quick-Add modal
  - Barcoded and loose/weighed items with decimal quantities (`0.25`, `0.5`, `1`, `2` kg)
  - Product photos stored offline + on-the-spot cart price adjustment
  - Cash (with PHP bill quick-keys & auto change), GCash, Utang, and Split (Cash + Utang) checkout
  - Never-stall checkout (allows selling at 0 stock with warning)
- **GCash Services (Cash In & Cash Out)**:
  - Configurable tiered fee brackets + manual fee override
  - Cash In (Paid in Cash **or** Charge to Utang)
  - Cash Out (Fee Deducted / Paid in Cash **or** Fee Included in GCash Transfer) with step-by-step Counter Guide
  - Live Cash Drawer & GCash Wallet balance tracking with atomic voids
- **Products & Stock (Inventory)**:
  - Offline product photos, 1-click inline Cost & Selling Price editing, Quick Restock / Recount, Low-Stock alerts, and stock movement history
- **Utang (Customer Credit) Tracker**:
  - Unified ledger for grocery tabs, GCash Cash In on Utang, manual balances, and partial/full Cash or GCash payments
  - Optional credit limits (warn + override) and days-since-payment indicators
- **Daily Summary, Reconciliation & Offline Backups**:
  - Combined Grocery + GCash fee profit reporting, Wallet Replenishment transfers (`Cash ↔ GCash`), End-of-Day Cash & GCash count reconciliation, 58mm / 80mm thermal receipts, CSV exports, and 1-click `.sqlite` backup downloads

## Quick Start (Windows)
1. Install dependencies (one-time, requires internet):
   ```powershell
   npm.cmd install
   npm.cmd run build
   ```
2. Run offline anytime by double-clicking **`start-pos.bat`**, or via terminal:
   ```powershell
   npm.cmd start
   ```
3. Open **http://localhost:3001** (or the Store Wi-Fi URL printed in the terminal from a phone/tablet on the same Wi-Fi).

## Tests
```powershell
npm.cmd test
```
