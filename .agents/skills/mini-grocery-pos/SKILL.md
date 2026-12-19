---
name: mini-grocery-pos
description: >-
  Architecture, accounting invariants, and offline workflows for the SariPOS
  mini grocery POS codebase. Use when adding features, modifying SQLite queries,
  changing GCash/Utang/Sales calculations, updating barcode scanning or thermal
  receipt printing, or running build and test commands in this repository.
---

# SariPOS — Mini Grocery POS Development Skill

Use this guide whenever working on `mini-grocery-pos` so all offline guarantees, accounting equations, and Windows PowerShell workflows stay intact.

## Core Invariants (Never Violate)

1. **100% Offline-First**: Never add external CDN scripts, remote fonts, or cloud API dependencies. All UI assets, icons (`lucide-react`), audio chimes (Web Audio API), and barcode decoding (`html5-qrcode`) must run locally.
2. **SQLite via Built-in `node:sqlite`**: Always use `createDatabase()` and `posDb.transaction(() => ...)` from [server/db.ts](../../../server/db.ts). Do not introduce native C++ SQLite packages that require `node-gyp` on Windows.
3. **Local Calendar Timestamps**: Always use `localNowString()` and `localDateString()` from `server/db.ts` (never UTC `toISOString()` for date filtering), so Philippine (GMT+8) daily reports never split across midnight.
4. **Decimal Quantities & Money Rounding**:
   - Round all money values with `roundMoney()`.
   - Round all stock/cart quantities with `roundQty()` (supports loose/weighed items like `0.25` kg, `0.5` kg).
5. **Never-Stall Checkout**: Do NOT block grocery checkout when `stock_qty <= 0`. Allow negative stock with a UI warning so counter lines never stall, and surface `stock_qty <= low_stock_threshold` in Low-Stock Alerts.
6. **Immutable Ledgers & Atomic Voids**:
   - Every change to `cash_drawer` or `gcash_wallet` MUST go through `adjustWallet()` so `wallet_ledger` matches `wallets.balance`.
   - Every stock change MUST insert a `stock_movements` row.
   - Every Utang charge or payment MUST insert an `utang_ledger` row and update `customers.current_balance` inside the same transaction.
   - Voiding a Sale or GCash transaction MUST reverse stock, wallets, and Utang atomically.

## GCash Accounting Reference

Given principal `P` and service fee `F` (computed by `computeGcashBracketFee()` unless overridden):

- **Cash In (Cash)**: `cash_drawer += (P + F)`, `gcash_wallet -= P`
- **Cash In (Utang)**: `cash_drawer += 0`, `gcash_wallet -= P`, `customer.current_balance += (P + F)`
- **Cash Out (Mode A — `deduct_from_payout`)**: `gcash_wallet += P`, `cash_drawer -= (P - F)`
- **Cash Out (Mode B — `included_in_gcash`)**: `gcash_wallet += (P + F)`, `cash_drawer -= P`

Always persist `cash_drawer_delta`, `gcash_wallet_delta`, and `utang_amount` on `gcash_transactions` so voiding reverses the exact stored deltas.

## Hardware & UI Conventions

- **USB/Bluetooth Barcode Scanners**: Use the global rapid-keystroke hook (`useBarcodeScanner`) without stealing normal typing from focused `<input>` / `<textarea>` fields. Scanning an unknown barcode on the POS page should trigger the Quick-Add Product modal pre-filled with that code.
- **Thermal Receipts**: Print views render inside `#thermal-receipt-print-area` with class `receipt-58mm` or `receipt-80mm` styled in [src/index.css](../../../src/index.css).

## Commands (Windows PowerShell)

On Windows systems where PowerShell blocks `.ps1` shims, always invoke `.cmd` wrappers:

```powershell
# Type-check & build production bundle
npm.cmd run build

# Run backend accounting & API tests
npm.cmd test

# Run dev servers (API :3001 + Vite :5173)
npm.cmd run dev

# Run offline production server on http://localhost:3001
npm.cmd start
```

## Reference

See [IMPLEMENTATION_PLAN.md](../../../IMPLEMENTATION_PLAN.md) for the full ER diagram, endpoint list, and milestone breakdown.
