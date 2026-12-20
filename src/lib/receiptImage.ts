import type { ReceiptData, StoreSettings } from '../types';
import { formatDateTime, formatPHP, formatQty } from './format';

type DrawOp =
  | { kind: 'text'; text: string; x: number; y: number; font: string; align: CanvasTextAlign }
  | { kind: 'divider'; y: number };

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
      // Single long token (e.g. long reference no): break by characters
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
 * Renders a crisp monochrome PNG receipt at native 203-DPI thermal printer width:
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
  const padX = is80 ? 14 : 10;
  const padTop = is80 ? 16 : 12;
  const padBottom = is80 ? 22 : 18;
  const innerWidth = width - padX * 2;
  const centerX = width / 2;

  const fontFamily = 'Arial, "Segoe UI", Roboto, sans-serif';
  const fonts = is80
    ? {
        title: `800 36px ${fontFamily}`,
        section: `800 28px ${fontFamily}`,
        itemName: `700 28px ${fontFamily}`,
        body: `600 25px ${fontFamily}`,
        bodyBold: `700 25px ${fontFamily}`,
        total: `800 34px ${fontFamily}`,
        note: `600 21px ${fontFamily}`,
      }
    : {
        title: `800 28px ${fontFamily}`,
        section: `800 22px ${fontFamily}`,
        itemName: `700 22px ${fontFamily}`,
        body: `600 20px ${fontFamily}`,
        bodyBold: `700 20px ${fontFamily}`,
        total: `800 26px ${fontFamily}`,
        note: `600 17px ${fontFamily}`,
      };

  const lh = is80
    ? { title: 42, section: 34, itemName: 34, body: 32, total: 42, note: 26 }
    : { title: 34, section: 28, itemName: 27, body: 26, total: 34, note: 22 };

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
    const lines = wrapCanvasText(ctx, text, innerWidth);
    for (const line of lines) {
      ops.push({ kind: 'text', text: line, x: centerX, y, font, align: 'center' });
      y += lineHeight;
    }
  }

  function addLeft(text: string, font: string, lineHeight: number) {
    if (!ctx) return;
    ctx.font = font;
    const lines = wrapCanvasText(ctx, text, innerWidth);
    for (const line of lines) {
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
      // Wrap label on left, place right value cleanly right-aligned on the last line or below
      const leftLines = wrapCanvasText(ctx, left, innerWidth);
      for (const line of leftLines) {
        ops.push({ kind: 'text', text: line, x: padX, y, font: leftFont, align: 'left' });
        y += lineHeight;
      }
      ctx.font = rightFont;
      const rightLines = wrapCanvasText(ctx, right, innerWidth);
      for (const line of rightLines) {
        ops.push({ kind: 'text', text: line, x: width - padX, y, font: rightFont, align: 'right' });
        y += lineHeight;
      }
    }
  }

  function addDivider() {
    y += 6;
    ops.push({ kind: 'divider', y });
    y += 10;
  }

  // Store Header
  addCentered((settings.store_name || 'SariPOS Mini Grocery').toUpperCase(), fonts.title, lh.title);
  if (settings.store_address) {
    addCentered(settings.store_address, fonts.body, lh.body);
  }
  if (settings.store_phone) {
    addCentered(`Tel: ${settings.store_phone}`, fonts.body, lh.body);
  }
  addDivider();

  if (receipt.kind === 'sale') {
    addPair('Receipt #:', receipt.sale.receipt_no, fonts.body, fonts.bodyBold, lh.body);
    addPair('Date:', formatDateTime(receipt.sale.created_at), fonts.body, fonts.body, lh.body);
    addPair('Payment:', receipt.sale.payment_method.toUpperCase(), fonts.body, fonts.body, lh.body);
    if (receipt.sale.customer_name) {
      addPair('Customer:', receipt.sale.customer_name, fonts.body, fonts.body, lh.body);
    }
    if (receipt.sale.gcash_ref_no) {
      addPair('GCash Ref:', receipt.sale.gcash_ref_no, fonts.body, fonts.body, lh.body);
    }
    if (receipt.sale.status === 'voided') {
      y += 4;
      addCentered('*** VOIDED ***', fonts.section, lh.section);
    }
    addDivider();

    for (const item of receipt.items) {
      addLeft(item.product_name, fonts.itemName, lh.itemName);
      addPair(
        `${formatQty(item.qty, item.unit)} x ${formatPHP(item.unit_price)}`,
        formatPHP(item.line_total),
        fonts.body,
        fonts.body,
        lh.body
      );
      y += 4;
    }
    addDivider();

    addPair('Subtotal', formatPHP(receipt.sale.subtotal), fonts.body, fonts.body, lh.body);
    if (receipt.sale.discount > 0) {
      addPair('Discount', `-${formatPHP(receipt.sale.discount)}`, fonts.body, fonts.body, lh.body);
    }
    y += 4;
    addPair('TOTAL', formatPHP(receipt.sale.total_amount), fonts.total, fonts.total, lh.total);

    if (receipt.sale.cash_paid > 0) {
      addPair(
        'Cash Paid',
        formatPHP(receipt.sale.amount_tendered || receipt.sale.cash_paid),
        fonts.body,
        fonts.body,
        lh.body
      );
    }
    if (receipt.sale.gcash_paid > 0) {
      addPair('GCash Paid', formatPHP(receipt.sale.gcash_paid), fonts.body, fonts.body, lh.body);
    }
    if (receipt.sale.utang_amount > 0) {
      addPair(
        'Charged to Utang',
        formatPHP(receipt.sale.utang_amount),
        fonts.bodyBold,
        fonts.bodyBold,
        lh.body
      );
    }
    if (receipt.sale.change_due > 0) {
      addPair(
        'CHANGE',
        formatPHP(receipt.sale.change_due),
        fonts.bodyBold,
        fonts.bodyBold,
        lh.body
      );
    }
  } else if (receipt.kind === 'gcash') {
    const slipTitle =
      receipt.transaction.type === 'cash_in' ? 'GCASH CASH IN SLIP' : 'GCASH CASH OUT SLIP';
    addCentered(slipTitle, fonts.section, lh.section);
    addDivider();

    addPair('Slip #:', receipt.transaction.receipt_no, fonts.body, fonts.bodyBold, lh.body);
    addPair('Date:', formatDateTime(receipt.transaction.created_at), fonts.body, fonts.body, lh.body);
    if (receipt.transaction.customer_name) {
      addPair('Customer:', receipt.transaction.customer_name, fonts.body, fonts.body, lh.body);
    }
    if (receipt.transaction.customer_mobile) {
      addPair('Mobile:', receipt.transaction.customer_mobile, fonts.body, fonts.body, lh.body);
    }
    if (receipt.transaction.gcash_ref_no) {
      addPair('GCash Ref:', receipt.transaction.gcash_ref_no, fonts.body, fonts.body, lh.body);
    }
    if (receipt.transaction.status === 'voided') {
      y += 4;
      addCentered('*** VOIDED ***', fonts.section, lh.section);
    }
    addDivider();

    addPair('Principal', formatPHP(receipt.transaction.amount), fonts.body, fonts.body, lh.body);
    addPair('Service Fee', formatPHP(receipt.transaction.fee), fonts.body, fonts.body, lh.body);
    if (receipt.transaction.type === 'cash_in') {
      const label =
        receipt.transaction.payment_method === 'utang' ? 'CHARGED TO UTANG' : 'CASH RECEIVED';
      y += 4;
      addPair(
        label,
        formatPHP(receipt.transaction.amount + receipt.transaction.fee),
        fonts.total,
        fonts.total,
        lh.total
      );
    } else {
      addPair(
        'Fee Mode',
        receipt.transaction.fee_mode === 'included_in_gcash'
          ? 'Included in GCash'
          : 'Deducted / Cash',
        fonts.body,
        fonts.body,
        lh.body
      );
      y += 4;
      addPair(
        'CASH PAYOUT',
        formatPHP(Math.abs(receipt.transaction.cash_drawer_delta)),
        fonts.total,
        fonts.total,
        lh.total
      );
    }
  } else if (receipt.kind === 'utang_payment') {
    addCentered('UTANG PAYMENT RECEIPT', fonts.section, lh.section);
    addDivider();

    addPair('Date:', formatDateTime(receipt.payment.created_at), fonts.body, fonts.body, lh.body);
    addPair('Customer:', receipt.customer.name, fonts.body, fonts.bodyBold, lh.body);
    addPair(
      'Paid Via:',
      (receipt.payment.payment_method || 'CASH').toUpperCase(),
      fonts.body,
      fonts.body,
      lh.body
    );
    addDivider();

    addPair('Previous Balance', formatPHP(receipt.previousBalance), fonts.body, fonts.body, lh.body);
    y += 4;
    addPair('AMOUNT PAID', formatPHP(receipt.payment.amount), fonts.total, fonts.total, lh.total);
    addPair(
      'Remaining Balance',
      formatPHP(receipt.payment.balance_after),
      fonts.bodyBold,
      fonts.bodyBold,
      lh.body
    );
  }

  addDivider();
  addCentered(settings.receipt_footer || 'Salamat po! Come again!', fonts.body, lh.body);
  addCentered('Offline POS • Non-Official Receipt', fonts.note, lh.note);

  const totalHeight = Math.ceil(y + padBottom);
  canvas.width = width;
  canvas.height = totalHeight;

  // Fill pure white background and paint crisp solid black ink
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, totalHeight);
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#000000';
  ctx.textBaseline = 'top';

  for (const op of ops) {
    if (op.kind === 'text') {
      ctx.font = op.font;
      ctx.textAlign = op.align;
      ctx.fillText(op.text, op.x, op.y);
    } else {
      ctx.save();
      ctx.lineWidth = is80 ? 2.5 : 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(padX, op.y);
      ctx.lineTo(width - padX, op.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Synchronous conversion to File preserves Chrome's user-gesture token for navigator.share()
  const dataUrl = canvas.toDataURL('image/png');
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  const filename =
    receipt.kind === 'sale'
      ? `receipt-${receipt.sale.receipt_no}.png`
      : receipt.kind === 'gcash'
        ? `slip-${receipt.transaction.receipt_no}.png`
        : `utang-receipt-${receipt.payment.id}.png`;

  return new File([bytes], filename, { type: 'image/png' });
}
