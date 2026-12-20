import type { ReceiptData, StoreSettings } from '../types';
import { encodeCode128B } from './barcode';
import { formatPHP } from './format';
import { buildStructuredReceipt } from './receiptModel';

type DrawOp =
  | { kind: 'text'; text: string; x: number; y: number; font: string; align: CanvasTextAlign }
  | { kind: 'stars'; y: number }
  | { kind: 'barcode'; value: string; y: number; height: number };

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const clean = String(text || '').trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else if (!current) {
      let chunk = '';
      for (const ch of word) {
        if (ctx.measureText(chunk + ch).width <= maxWidth) {
          chunk += ch;
        } else {
          if (chunk) lines.push(chunk);
          chunk = ch;
        }
      }
      current = chunk;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Renders the classic star-divider receipt into a crisp monochrome PNG at native 203-DPI width:
 * - 58mm roll (POS58D / XP-58) -> 384px wide (48mm printable head)
 * - 80mm roll                  -> 576px wide (72mm printable head)
 */
export function renderReceiptToPngFile(
  receipt: ReceiptData,
  settings: StoreSettings,
  paperWidth: '58mm' | '80mm'
): File {
  const is80 = paperWidth === '80mm';
  const width = is80 ? 576 : 384;
  const padX = is80 ? 16 : 10;
  const padTop = is80 ? 18 : 14;
  const padBottom = is80 ? 22 : 18;
  const innerWidth = width - padX * 2;
  const centerX = width / 2;

  const fontFamily = 'Arial, "Segoe UI", Roboto, sans-serif';
  const fonts = is80
    ? {
        shopName: `800 38px ${fontFamily}`,
        title: `700 29px ${fontFamily}`,
        header: `700 25px ${fontFamily}`,
        body: `600 24px ${fontFamily}`,
        sub: `600 21px ${fontFamily}`,
        total: `800 34px ${fontFamily}`,
        stars: `700 22px "Courier New", monospace`,
        thanks: `800 27px ${fontFamily}`,
      }
    : {
        shopName: `800 28px ${fontFamily}`,
        title: `700 22px ${fontFamily}`,
        header: `700 20px ${fontFamily}`,
        body: `600 19px ${fontFamily}`,
        sub: `600 17px ${fontFamily}`,
        total: `800 26px ${fontFamily}`,
        stars: `700 17px "Courier New", monospace`,
        thanks: `800 22px ${fontFamily}`,
      };

  const lh = is80
    ? { shopName: 44, title: 34, header: 32, body: 30, sub: 26, total: 40, stars: 26, thanks: 32 }
    : { shopName: 34, title: 28, header: 26, body: 25, sub: 22, total: 34, stars: 22, thanks: 28 };

  const doc = buildStructuredReceipt(receipt, settings, formatPHP);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = 100;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  const ops: DrawOp[] = [];
  let y = padTop;

  function addCentered(text: string, font: string, lineHeight: number) {
    if (!ctx) return;
    ctx.font = font;
    for (const line of wrapCanvasText(ctx, text, innerWidth)) {
      ops.push({ kind: 'text', text: line, x: centerX, y, font, align: 'center' });
      y += lineHeight;
    }
  }

  function addLeft(text: string, font: string, lineHeight: number) {
    if (!ctx) return;
    ctx.font = font;
    for (const line of wrapCanvasText(ctx, text, innerWidth)) {
      ops.push({ kind: 'text', text: line, x: padX, y, font, align: 'left' });
      y += lineHeight;
    }
  }

  function addPair(
    left: string,
    right: string,
    leftFont: string,
    rightFont: string,
    lineHeight: number
  ) {
    if (!ctx) return;
    ctx.font = rightFont;
    const rightWidth = ctx.measureText(right).width;
    ctx.font = leftFont;
    const leftWidth = ctx.measureText(left).width;
    const minGap = is80 ? 14 : 10;

    if (leftWidth + minGap + rightWidth <= innerWidth) {
      ops.push({ kind: 'text', text: left, x: padX, y, font: leftFont, align: 'left' });
      ops.push({ kind: 'text', text: right, x: width - padX, y, font: rightFont, align: 'right' });
      y += lineHeight;
    } else {
      for (const line of wrapCanvasText(ctx, left, innerWidth)) {
        ops.push({ kind: 'text', text: line, x: padX, y, font: leftFont, align: 'left' });
        y += lineHeight;
      }
      ctx.font = rightFont;
      for (const line of wrapCanvasText(ctx, right, innerWidth)) {
        ops.push({ kind: 'text', text: line, x: width - padX, y, font: rightFont, align: 'right' });
        y += lineHeight;
      }
    }
  }

  function addStars() {
    y += 4;
    ops.push({ kind: 'stars', y });
    y += lh.stars;
  }

  // Shop Header
  addCentered(doc.shopName, fonts.shopName, lh.shopName);
  if (doc.address) addCentered(doc.address, fonts.body, lh.body);
  if (doc.phone) addCentered(`Tel. ${doc.phone}`, fonts.body, lh.body);

  // Title
  addStars();
  addCentered(doc.title, fonts.title, lh.title);
  if (doc.isVoided) addCentered('*** VOIDED ***', fonts.title, lh.title);
  addStars();

  // Description / Price columns
  addPair('Description', 'Price', fonts.header, fonts.header, lh.header);
  for (const item of doc.items) {
    const priceStr = formatPHP(item.amount);
    if (item.subline) {
      addLeft(item.description, fonts.header, lh.body);
      addPair(`  ${item.subline}`, priceStr, fonts.sub, fonts.body, lh.sub);
      y += 2;
    } else {
      addPair(item.description, priceStr, fonts.body, fonts.body, lh.body);
    }
  }

  // Totals
  addStars();
  for (const row of doc.totals) {
    const amtStr = `${row.prefix ?? ''}${formatPHP(row.amount)}`;
    if (row.emphasize) {
      addPair(row.label, amtStr, fonts.total, fonts.total, lh.total);
    } else {
      addPair(row.label, amtStr, fonts.body, fonts.body, lh.body);
    }
  }

  // Reference details
  if (doc.details.length > 0) {
    addStars();
    for (const det of doc.details) {
      addPair(det.label, det.value, fonts.body, fonts.body, lh.body);
    }
  }

  // Thank You + Barcode
  addStars();
  addCentered(doc.footerTitle, fonts.thanks, lh.thanks);
  if (doc.footerMessage) {
    addCentered(doc.footerMessage, fonts.sub, lh.sub);
  }
  y += 10;
  const barcodeHeight = is80 ? 64 : 52;
  ops.push({ kind: 'barcode', value: doc.barcodeValue, y, height: barcodeHeight });
  y += barcodeHeight;

  const totalHeight = Math.ceil(y + padBottom);
  canvas.width = width;
  canvas.height = totalHeight;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, totalHeight);
  ctx.fillStyle = '#000000';
  ctx.textBaseline = 'top';

  const starText = is80
    ? Array(26).fill('*').join(' ')
    : Array(17).fill('*').join(' ');

  for (const op of ops) {
    if (op.kind === 'text') {
      ctx.font = op.font;
      ctx.textAlign = op.align;
      ctx.fillText(op.text, op.x, op.y);
    } else if (op.kind === 'stars') {
      ctx.font = fonts.stars;
      ctx.textAlign = 'center';
      ctx.fillText(starText, centerX, op.y);
    } else if (op.kind === 'barcode') {
      const encoded = encodeCode128B(op.value);
      const maxBarWidth = innerWidth - 16;
      const scale = Math.max(1, Math.min(2.5, maxBarWidth / encoded.totalModules));
      const drawnWidth = encoded.totalModules * scale;
      let bx = Math.round((width - drawnWidth) / 2);
      for (let i = 0; i < encoded.widths.length; i++) {
        const w = encoded.widths[i] * scale;
        if (i % 2 === 0) {
          ctx.fillRect(bx, op.y, Math.ceil(w), op.height);
        }
        bx += w;
      }
    }
  }

  const dataUrl = canvas.toDataURL('image/png');
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  const safeCode = doc.barcodeValue.replace(/[^a-zA-Z0-9_-]/g, '');
  return new File([bytes], `receipt-${safeCode || 'slip'}.png`, {
    type: 'image/png',
  });
}
