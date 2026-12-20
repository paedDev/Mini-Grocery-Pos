import type { ReceiptData, StoreSettings } from '../types';
import { formatDateTime, formatQty } from './format';

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

/**
 * Formats Philippine Peso cleanly for standard ESC/POS 58mm/80mm printers
 * (most POS58D/XP-58 firmware uses PC437/ASCII and garbles UTF-8 "₱").
 */
function formatEscMoney(amount: number): string {
  const num = Number(amount || 0);
  const abs = Math.abs(num);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return num < 0 ? `-P${formatted}` : `P${formatted}`;
}

/** Sanitize text to printable ASCII so thermal printers never output garbled bytes. */
function toAscii(text: string): string {
  return String(text || '')
    .replace(/₱/g, 'P')
    .replace(/[•·]/g, '-')
    .replace(/[—–]/g, '-')
    .replace(/[^\x20-\x7e]/g, ' ');
}

function wrapText(text: string, width: number): string[] {
  const clean = toAscii(text).trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      if (word.length <= width) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += width) {
          lines.push(word.slice(i, i + width));
        }
      }
    } else if (current.length + 1 + word.length <= width) {
      current += ' ' + word;
    } else {
      lines.push(current);
      if (word.length <= width) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += width) {
          lines.push(word.slice(i, i + width));
        }
        current = '';
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function pairLine(left: string, right: string, width: number): string[] {
  const l = toAscii(left);
  const r = toAscii(right);
  const minGap = 1;
  if (l.length + minGap + r.length <= width) {
    return [l + ' '.repeat(width - l.length - r.length) + r];
  }
  // If too wide for one line, put label on first line and right-aligned value below
  const padRight = r.length < width ? ' '.repeat(width - r.length) + r : r;
  return [...wrapText(l, width), padRight];
}

class EscPosBuilder {
  private bytes: number[] = [];

  raw(...vals: number[]): this {
    this.bytes.push(...vals);
    return this;
  }

  init(): this {
    return this.raw(ESC, 0x40);
  }

  align(mode: 'left' | 'center' | 'right'): this {
    const n = mode === 'center' ? 1 : mode === 'right' ? 2 : 0;
    return this.raw(ESC, 0x61, n);
  }

  bold(on: boolean): this {
    return this.raw(ESC, 0x45, on ? 1 : 0);
  }

  /**
   * Character size:
   * - normal: 1x1
   * - tall:   1x2 (taller, keeps full 32/48 columns)
   * - double: 2x2 (double width + double height, half columns)
   */
  size(mode: 'normal' | 'tall' | 'double'): this {
    const n = mode === 'double' ? 0x11 : mode === 'tall' ? 0x01 : 0x00;
    return this.raw(GS, 0x21, n);
  }

  line(text = ''): this {
    const clean = toAscii(text);
    for (let i = 0; i < clean.length; i++) {
      this.bytes.push(clean.charCodeAt(i));
    }
    this.bytes.push(LF);
    return this;
  }

  lines(items: string[]): this {
    for (const item of items) this.line(item);
    return this;
  }

  divider(width: number): this {
    return this.line('-'.repeat(width));
  }

  feed(count = 3): this {
    return this.raw(ESC, 0x64, count);
  }

  toBytes(): Uint8Array {
    return new Uint8Array(this.bytes);
  }

  toBase64(): string {
    let binary = '';
    for (let i = 0; i < this.bytes.length; i++) {
      binary += String.fromCharCode(this.bytes[i]);
    }
    return btoa(binary);
  }
}

export function buildEscPosReceiptBytes(
  receipt: ReceiptData,
  settings: StoreSettings,
  paperWidth: '58mm' | '80mm'
): Uint8Array {
  // Standard thermal character widths: 32 cols on 58mm (48mm head), 48 cols on 80mm (72mm head)
  const cols = paperWidth === '80mm' ? 48 : 32;
  const b = new EscPosBuilder();

  b.init();

  // Store Header
  b.align('center').bold(true).size('tall');
  b.lines(wrapText((settings.store_name || 'SariPOS Mini Grocery').toUpperCase(), cols));
  b.size('normal').bold(false);
  if (settings.store_address) {
    b.lines(wrapText(settings.store_address, cols));
  }
  if (settings.store_phone) {
    b.lines(wrapText(`Tel: ${settings.store_phone}`, cols));
  }
  b.align('left').divider(cols);

  if (receipt.kind === 'sale') {
    b.lines(pairLine('Receipt #:', receipt.sale.receipt_no, cols));
    b.lines(pairLine('Date:', formatDateTime(receipt.sale.created_at), cols));
    b.lines(pairLine('Payment:', receipt.sale.payment_method.toUpperCase(), cols));
    if (receipt.sale.customer_name) {
      b.lines(pairLine('Customer:', receipt.sale.customer_name, cols));
    }
    if (receipt.sale.gcash_ref_no) {
      b.lines(pairLine('GCash Ref:', receipt.sale.gcash_ref_no, cols));
    }
    if (receipt.sale.status === 'voided') {
      b.align('center').bold(true).line('*** VOIDED ***').bold(false).align('left');
    }
    b.divider(cols);

    for (const item of receipt.items) {
      b.bold(true).lines(wrapText(item.product_name, cols)).bold(false);
      const qtyPrice = `${formatQty(item.qty, item.unit)} x ${formatEscMoney(item.unit_price)}`;
      b.lines(pairLine(qtyPrice, formatEscMoney(item.line_total), cols));
    }
    b.divider(cols);

    b.lines(pairLine('Subtotal', formatEscMoney(receipt.sale.subtotal), cols));
    if (receipt.sale.discount > 0) {
      b.lines(pairLine('Discount', `-${formatEscMoney(receipt.sale.discount)}`, cols));
    }
    b.bold(true).size('tall');
    b.lines(pairLine('TOTAL', formatEscMoney(receipt.sale.total_amount), cols));
    b.size('normal').bold(false);

    if (receipt.sale.cash_paid > 0) {
      b.lines(
        pairLine(
          'Cash Paid',
          formatEscMoney(receipt.sale.amount_tendered || receipt.sale.cash_paid),
          cols
        )
      );
    }
    if (receipt.sale.gcash_paid > 0) {
      b.lines(pairLine('GCash Paid', formatEscMoney(receipt.sale.gcash_paid), cols));
    }
    if (receipt.sale.utang_amount > 0) {
      b.bold(true)
        .lines(pairLine('Charged to Utang', formatEscMoney(receipt.sale.utang_amount), cols))
        .bold(false);
    }
    if (receipt.sale.change_due > 0) {
      b.bold(true)
        .lines(pairLine('CHANGE', formatEscMoney(receipt.sale.change_due), cols))
        .bold(false);
    }
  } else if (receipt.kind === 'gcash') {
    const slipTitle =
      receipt.transaction.type === 'cash_in' ? 'GCASH CASH IN SLIP' : 'GCASH CASH OUT SLIP';
    b.align('center').bold(true).line(slipTitle).bold(false).align('left');
    b.divider(cols);

    b.lines(pairLine('Slip #:', receipt.transaction.receipt_no, cols));
    b.lines(pairLine('Date:', formatDateTime(receipt.transaction.created_at), cols));
    if (receipt.transaction.customer_name) {
      b.lines(pairLine('Customer:', receipt.transaction.customer_name, cols));
    }
    if (receipt.transaction.customer_mobile) {
      b.lines(pairLine('Mobile:', receipt.transaction.customer_mobile, cols));
    }
    if (receipt.transaction.gcash_ref_no) {
      b.lines(pairLine('GCash Ref:', receipt.transaction.gcash_ref_no, cols));
    }
    if (receipt.transaction.status === 'voided') {
      b.align('center').bold(true).line('*** VOIDED ***').bold(false).align('left');
    }
    b.divider(cols);

    b.lines(pairLine('Principal', formatEscMoney(receipt.transaction.amount), cols));
    b.lines(pairLine('Service Fee', formatEscMoney(receipt.transaction.fee), cols));
    if (receipt.transaction.type === 'cash_in') {
      const label =
        receipt.transaction.payment_method === 'utang'
          ? 'CHARGED UTANG'
          : 'CASH RECEIVED';
      b.bold(true).size('tall');
      b.lines(
        pairLine(
          label,
          formatEscMoney(receipt.transaction.amount + receipt.transaction.fee),
          cols
        )
      );
      b.size('normal').bold(false);
    } else {
      b.lines(
        pairLine(
          'Fee Mode',
          receipt.transaction.fee_mode === 'included_in_gcash'
            ? 'In GCash'
            : 'Deducted/Cash',
          cols
        )
      );
      b.bold(true).size('tall');
      b.lines(
        pairLine(
          'CASH PAYOUT',
          formatEscMoney(Math.abs(receipt.transaction.cash_drawer_delta)),
          cols
        )
      );
      b.size('normal').bold(false);
    }
  } else if (receipt.kind === 'utang_payment') {
    b.align('center').bold(true).line('UTANG PAYMENT RECEIPT').bold(false).align('left');
    b.divider(cols);

    b.lines(pairLine('Date:', formatDateTime(receipt.payment.created_at), cols));
    b.lines(pairLine('Customer:', receipt.customer.name, cols));
    b.lines(
      pairLine('Paid Via:', (receipt.payment.payment_method || 'CASH').toUpperCase(), cols)
    );
    b.divider(cols);

    b.lines(pairLine('Prev Balance', formatEscMoney(receipt.previousBalance), cols));
    b.bold(true).size('tall');
    b.lines(pairLine('AMOUNT PAID', formatEscMoney(receipt.payment.amount), cols));
    b.size('normal');
    b.lines(pairLine('Remaining Bal', formatEscMoney(receipt.payment.balance_after), cols));
    b.bold(false);
  }

  b.divider(cols);
  b.align('center');
  b.lines(wrapText(settings.receipt_footer || 'Salamat po! Come again!', cols));
  b.line('Offline POS - Non-Official');
  b.feed(3);

  return b.toBytes();
}

export function buildEscPosReceiptBase64(
  receipt: ReceiptData,
  settings: StoreSettings,
  paperWidth: '58mm' | '80mm'
): string {
  const bytes = buildEscPosReceiptBytes(receipt, settings, paperWidth);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent);
}
