import type { ReceiptData, StoreSettings } from '../types';
import { buildStructuredReceipt } from './receiptModel';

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
  if (l.length + 1 + r.length <= width) {
    return [l + ' '.repeat(width - l.length - r.length) + r];
  }
  const padRight = r.length < width ? ' '.repeat(width - r.length) + r : r;
  return [...wrapText(l, width), padRight];
}

function starDivider(width: number): string {
  const stars = Math.floor((width + 1) / 2);
  return Array(stars).fill('*').join(' ');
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

  stars(width: number): this {
    return this.align('center').line(starDivider(width)).align('left');
  }

  /** Native ESC/POS Code 128B barcode (GS k 73) supported by POS58D / XP-58. */
  barcode128(rawValue: string, is58mm: boolean): this {
    const data = toAscii(rawValue).trim();
    if (!data) return this;
    // Choose module width so barcode always fits inside 384 dots (58mm) or 576 dots (80mm)
    const moduleWidth = is58mm && data.length > 10 ? 1 : 2;
    const payload = [0x7b, 0x42]; // "{B" = Code 128 subset B
    for (let i = 0; i < data.length; i++) {
      payload.push(data.charCodeAt(i));
    }
    this.align('center');
    this.raw(GS, 0x68, 48); // barcode height: 48 dots (~6mm)
    this.raw(GS, 0x77, moduleWidth); // module width
    this.raw(GS, 0x48, 0); // HRI text off (Receipt # already printed above)
    this.raw(GS, 0x6b, 73, payload.length, ...payload);
    this.raw(LF);
    return this;
  }

  feed(count = 3): this {
    return this.raw(ESC, 0x64, count);
  }

  toBytes(): Uint8Array {
    return new Uint8Array(this.bytes);
  }
}

export function buildEscPosReceiptBytes(
  receipt: ReceiptData,
  settings: StoreSettings,
  paperWidth: '58mm' | '80mm'
): Uint8Array {
  const is58mm = paperWidth !== '80mm';
  const cols = is58mm ? 32 : 48;
  const doc = buildStructuredReceipt(receipt, settings, formatEscMoney);
  const b = new EscPosBuilder();

  b.init();

  // Shop Header
  b.align('center').bold(true).size('tall');
  b.lines(wrapText(doc.shopName, cols));
  b.size('normal').bold(false);
  if (doc.address) {
    b.lines(wrapText(doc.address, cols));
  }
  if (doc.phone) {
    b.lines(wrapText(`Tel. ${doc.phone}`, cols));
  }

  // Title Block
  b.stars(cols);
  b.align('center').bold(true).line(doc.title).bold(false);
  if (doc.isVoided) {
    b.bold(true).line('*** VOIDED ***').bold(false);
  }
  b.stars(cols);

  // Description / Price Columns
  b.align('left').bold(true);
  b.lines(pairLine('Description', 'Price', cols));
  b.bold(false);

  for (const item of doc.items) {
    const priceStr = formatEscMoney(item.amount);
    if (item.subline) {
      b.lines(wrapText(item.description, cols));
      b.lines(pairLine(`  ${item.subline}`, priceStr, cols));
    } else {
      b.lines(pairLine(item.description, priceStr, cols));
    }
  }

  // Totals Block
  b.stars(cols);
  for (const row of doc.totals) {
    const amtStr = `${row.prefix ?? ''}${formatEscMoney(row.amount)}`;
    if (row.emphasize) {
      b.bold(true).size('tall');
      b.lines(pairLine(row.label, amtStr, cols));
      b.size('normal').bold(false);
    } else {
      b.lines(pairLine(row.label, amtStr, cols));
    }
  }

  // Reference / Payment Details Block
  if (doc.details.length > 0) {
    b.stars(cols);
    for (const det of doc.details) {
      b.lines(pairLine(det.label, det.value, cols));
    }
  }

  // Thank You + Barcode
  b.stars(cols);
  b.align('center').bold(true).line(doc.footerTitle).bold(false);
  if (doc.footerMessage) {
    b.lines(wrapText(doc.footerMessage, cols));
  }
  b.line('');
  b.barcode128(doc.barcodeValue, is58mm);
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
