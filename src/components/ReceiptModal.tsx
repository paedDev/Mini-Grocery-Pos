import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bluetooth, CheckCircle2, Printer, Share2, X } from 'lucide-react';
import type { ReceiptData, StoreSettings } from '../types';
import { formatDateTime, formatPHP, formatQty } from '../lib/format';
import { buildEscPosReceiptBytes, isAndroidDevice } from '../lib/escpos';
import { renderReceiptToPngFile } from '../lib/receiptImage';
import {
  hasRememberedSerialPort,
  isWebSerialSupported,
  printEscPosViaWebSerial,
} from '../lib/webSerialPrint';

interface ReceiptModalProps {
  receipt: ReceiptData | null;
  settings: StoreSettings;
  onClose: () => void;
}

export function ReceiptModal({
  receipt,
  settings,
  onClose,
}: ReceiptModalProps) {
  const [paperWidth, setPaperWidth] = useState<'58mm' | '80mm'>(
    settings.receipt_width === '80mm' ? '80mm' : '58mm'
  );
  const [directPrinting, setDirectPrinting] = useState(false);
  const [directStatus, setDirectStatus] = useState<string | null>(null);
  const [directError, setDirectError] = useState<string | null>(null);
  const [hasSerialPort, setHasSerialPort] = useState(false);

  useEffect(() => {
    setPaperWidth(settings.receipt_width === '80mm' ? '80mm' : '58mm');
  }, [settings.receipt_width]);

  useEffect(() => {
    if (!receipt) return;
    setDirectStatus(null);
    setDirectError(null);
    document.body.classList.add('printing-receipt');
    if (isWebSerialSupported()) {
      hasRememberedSerialPort().then(setHasSerialPort).catch(() => {});
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.classList.remove('printing-receipt');
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [receipt, onClose]);

  if (!receipt) return null;

  const widthClass = paperWidth === '80mm' ? 'receipt-80mm max-w-[320px]' : 'receipt-58mm max-w-[240px]';
  const isAndroid = isAndroidDevice();
  const canDirectSerial = isWebSerialSupported();

  async function handleDirectSerialPrint(forceSelectPort = false) {
    if (!receipt) return;
    setDirectPrinting(true);
    setDirectError(null);
    setDirectStatus(null);
    try {
      const bytes = buildEscPosReceiptBytes(receipt, settings, paperWidth);
      await printEscPosViaWebSerial(bytes, forceSelectPort);
      setHasSerialPort(true);
      setDirectStatus('Printed directly to thermal printer!');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotFoundError') {
        // User cancelled Chrome port picker
        return;
      }
      setDirectError(
        err instanceof Error ? err.message : 'Direct thermal print failed'
      );
    } finally {
      setDirectPrinting(false);
    }
  }

  async function handleThermerShare() {
    if (!receipt) return;
    const file = renderReceiptToPngFile(receipt, settings, paperWidth);
    const shareData: ShareData = {
      files: [file],
      title: 'SariPOS Receipt',
    };

    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      (!navigator.canShare || navigator.canShare(shareData))
    ) {
      try {
        await navigator.share(shareData);
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }

    // Fallback: download crisp 58mm/80mm PNG so it can be opened directly in Thermer
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  return createPortal(
    <div className="receipt-modal-portal fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="receipt-modal-shell flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="receipt-no-print flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <Printer className="h-5 w-5 text-emerald-600" />
            <span>Receipt Preview</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-medium">
              <button
                type="button"
                onClick={() => setPaperWidth('58mm')}
                className={`rounded-md px-2.5 py-1 ${
                  paperWidth === '58mm'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                58mm
              </button>
              <button
                type="button"
                onClick={() => setPaperWidth('80mm')}
                className={`rounded-md px-2.5 py-1 ${
                  paperWidth === '80mm'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                80mm
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="receipt-modal-scroll flex-1 overflow-y-auto bg-slate-100 p-5">
          <div
            id="thermal-receipt-print-area"
            className={`${widthClass} mx-auto rounded-lg border border-slate-200 bg-white p-4 font-mono text-xs text-slate-900 shadow-xs`}
          >
            {/* Store Header */}
            <div className="break-inside-avoid border-b border-dashed border-slate-400 pb-2 text-center">
              <div className="receipt-title text-sm font-bold uppercase tracking-wide break-words">
                {settings.store_name || 'SariPOS Mini Grocery'}
              </div>
              {settings.store_address && (
                <div className="receipt-body mt-0.5 text-[11px] break-words">{settings.store_address}</div>
              )}
              {settings.store_phone && (
                <div className="receipt-body text-[11px] break-words">Tel: {settings.store_phone}</div>
              )}
            </div>

            {receipt.kind === 'sale' && (
              <>
                <div className="receipt-body break-inside-avoid border-b border-dashed border-slate-400 py-2 text-[11px]">
                  <div className="flex justify-between gap-2">
                    <span className="shrink-0">Receipt #:</span>
                    <span className="text-right font-bold break-all">{receipt.sale.receipt_no}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="shrink-0">Date:</span>
                    <span className="text-right">{formatDateTime(receipt.sale.created_at)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="shrink-0">Payment:</span>
                    <span className="text-right uppercase">{receipt.sale.payment_method}</span>
                  </div>
                  {receipt.sale.customer_name && (
                    <div className="flex justify-between gap-2">
                      <span className="shrink-0">Customer:</span>
                      <span className="text-right break-words">{receipt.sale.customer_name}</span>
                    </div>
                  )}
                  {receipt.sale.gcash_ref_no && (
                    <div className="flex justify-between gap-2">
                      <span className="shrink-0">GCash Ref:</span>
                      <span className="text-right break-all">{receipt.sale.gcash_ref_no}</span>
                    </div>
                  )}
                  {receipt.sale.status === 'voided' && (
                    <div className="receipt-section-title mt-1 text-center font-bold uppercase text-rose-600">
                      *** VOIDED ***
                    </div>
                  )}
                </div>

                <div className="border-b border-dashed border-slate-400 py-2">
                  {receipt.items.map((item) => (
                    <div key={item.id} className="mb-1.5 break-inside-avoid">
                      <div className="receipt-item-name font-semibold break-words">{item.product_name}</div>
                      <div className="receipt-body flex justify-between gap-2 text-[11px]">
                        <span className="min-w-0">
                          {formatQty(item.qty, item.unit)} x {formatPHP(item.unit_price)}
                        </span>
                        <span className="shrink-0 text-right">{formatPHP(item.line_total)}</span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="receipt-body break-inside-avoid space-y-1 border-b border-dashed border-slate-400 py-2 text-[11px]">
                  <div className="flex justify-between gap-2">
                    <span>Subtotal</span>
                    <span className="shrink-0 text-right">{formatPHP(receipt.sale.subtotal)}</span>
                  </div>
                  {receipt.sale.discount > 0 && (
                    <div className="flex justify-between gap-2">
                      <span>Discount</span>
                      <span className="shrink-0 text-right">-{formatPHP(receipt.sale.discount)}</span>
                    </div>
                  )}
                  <div className="receipt-total flex justify-between gap-2 pt-1 text-sm font-bold">
                    <span>TOTAL</span>
                    <span className="shrink-0 text-right">{formatPHP(receipt.sale.total_amount)}</span>
                  </div>
                  {receipt.sale.cash_paid > 0 && (
                    <div className="flex justify-between gap-2">
                      <span>Cash Paid</span>
                      <span className="shrink-0 text-right">{formatPHP(receipt.sale.amount_tendered || receipt.sale.cash_paid)}</span>
                    </div>
                  )}
                  {receipt.sale.gcash_paid > 0 && (
                    <div className="flex justify-between gap-2">
                      <span>GCash Paid</span>
                      <span className="shrink-0 text-right">{formatPHP(receipt.sale.gcash_paid)}</span>
                    </div>
                  )}
                  {receipt.sale.utang_amount > 0 && (
                    <div className="flex justify-between gap-2 font-bold">
                      <span>Charged to Utang</span>
                      <span className="shrink-0 text-right">{formatPHP(receipt.sale.utang_amount)}</span>
                    </div>
                  )}
                  {receipt.sale.change_due > 0 && (
                    <div className="flex justify-between gap-2 font-bold">
                      <span>CHANGE</span>
                      <span className="shrink-0 text-right">{formatPHP(receipt.sale.change_due)}</span>
                    </div>
                  )}
                </div>
              </>
            )}

            {receipt.kind === 'gcash' && (
              <>
                <div className="receipt-section-title border-b border-dashed border-slate-400 py-2 text-center font-bold uppercase">
                  GCash {receipt.transaction.type === 'cash_in' ? 'Cash In' : 'Cash Out'} Slip
                </div>
                <div className="receipt-body break-inside-avoid space-y-1 border-b border-dashed border-slate-400 py-2 text-[11px]">
                  <div className="flex justify-between gap-2">
                    <span className="shrink-0">Slip #:</span>
                    <span className="text-right font-bold break-all">{receipt.transaction.receipt_no}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="shrink-0">Date:</span>
                    <span className="text-right">{formatDateTime(receipt.transaction.created_at)}</span>
                  </div>
                  {receipt.transaction.customer_name && (
                    <div className="flex justify-between gap-2">
                      <span className="shrink-0">Customer:</span>
                      <span className="text-right break-words">{receipt.transaction.customer_name}</span>
                    </div>
                  )}
                  {receipt.transaction.customer_mobile && (
                    <div className="flex justify-between gap-2">
                      <span className="shrink-0">Mobile:</span>
                      <span className="text-right break-all">{receipt.transaction.customer_mobile}</span>
                    </div>
                  )}
                  {receipt.transaction.gcash_ref_no && (
                    <div className="flex justify-between gap-2">
                      <span className="shrink-0">GCash Ref:</span>
                      <span className="text-right break-all">{receipt.transaction.gcash_ref_no}</span>
                    </div>
                  )}
                  {receipt.transaction.status === 'voided' && (
                    <div className="receipt-section-title mt-1 text-center font-bold uppercase text-rose-600">
                      *** VOIDED ***
                    </div>
                  )}
                </div>

                <div className="receipt-body break-inside-avoid space-y-1 border-b border-dashed border-slate-400 py-2 text-[11px]">
                  <div className="flex justify-between gap-2">
                    <span>Principal Amount</span>
                    <span className="shrink-0 text-right">{formatPHP(receipt.transaction.amount)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>Service Fee</span>
                    <span className="shrink-0 text-right">{formatPHP(receipt.transaction.fee)}</span>
                  </div>
                  {receipt.transaction.type === 'cash_in' ? (
                    <div className="receipt-total flex justify-between gap-2 pt-1 text-sm font-bold">
                      <span>
                        {receipt.transaction.payment_method === 'utang'
                          ? 'CHARGED TO UTANG'
                          : 'CASH RECEIVED'}
                      </span>
                      <span className="shrink-0 text-right">
                        {formatPHP(
                          receipt.transaction.amount + receipt.transaction.fee
                        )}
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-between gap-2">
                        <span className="shrink-0">Fee Mode</span>
                        <span className="text-right">
                          {receipt.transaction.fee_mode === 'included_in_gcash'
                            ? 'Included in GCash'
                            : 'Deducted / Cash'}
                        </span>
                      </div>
                      <div className="receipt-total flex justify-between gap-2 pt-1 text-sm font-bold">
                        <span>CASH PAYOUT</span>
                        <span className="shrink-0 text-right">
                          {formatPHP(Math.abs(receipt.transaction.cash_drawer_delta))}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </>
            )}

            {receipt.kind === 'utang_payment' && (
              <>
                <div className="receipt-section-title border-b border-dashed border-slate-400 py-2 text-center font-bold uppercase">
                  Utang Payment Receipt
                </div>
                <div className="receipt-body break-inside-avoid space-y-1 border-b border-dashed border-slate-400 py-2 text-[11px]">
                  <div className="flex justify-between gap-2">
                    <span className="shrink-0">Date:</span>
                    <span className="text-right">{formatDateTime(receipt.payment.created_at)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="shrink-0">Customer:</span>
                    <span className="text-right font-bold break-words">{receipt.customer.name}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="shrink-0">Paid Via:</span>
                    <span className="text-right uppercase">
                      {receipt.payment.payment_method || 'CASH'}
                    </span>
                  </div>
                </div>
                <div className="receipt-body break-inside-avoid space-y-1 border-b border-dashed border-slate-400 py-2 text-[11px]">
                  <div className="flex justify-between gap-2">
                    <span>Previous Balance</span>
                    <span className="shrink-0 text-right">{formatPHP(receipt.previousBalance)}</span>
                  </div>
                  <div className="receipt-total flex justify-between gap-2 text-sm font-bold">
                    <span>AMOUNT PAID</span>
                    <span className="shrink-0 text-right">{formatPHP(receipt.payment.amount)}</span>
                  </div>
                  <div className="flex justify-between gap-2 font-bold">
                    <span>Remaining Balance</span>
                    <span className="shrink-0 text-right">{formatPHP(receipt.payment.balance_after)}</span>
                  </div>
                </div>
              </>
            )}

            <div className="receipt-footer break-inside-avoid pt-2 text-center text-[11px]">
              <p className="break-words">{settings.receipt_footer || 'Salamat po! Come again!'}</p>
              <p className="receipt-note mt-1 text-[10px] text-slate-500">
                Offline POS • Non-Official Receipt
              </p>
            </div>
          </div>
        </div>

        <div className="receipt-no-print border-t border-slate-200 px-5 py-3.5">
          {directStatus && (
            <div className="mb-2.5 flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{directStatus}</span>
            </div>
          )}
          {directError && (
            <div className="mb-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {directError}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            {isAndroid && (
              <button
                type="button"
                onClick={handleThermerShare}
                className="flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-blue-700"
              >
                <Share2 className="h-4 w-4" />
                <span>Print via Thermer</span>
              </button>
            )}
            {canDirectSerial && (
              <button
                type="button"
                disabled={directPrinting}
                onClick={() => handleDirectSerialPrint(false)}
                className="flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-blue-700 disabled:opacity-60"
              >
                <Bluetooth className="h-4 w-4" />
                <span>
                  {directPrinting ? 'Printing...' : `Direct Thermal (${paperWidth})`}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700"
            >
              <Printer className="h-4 w-4" />
              <span>{canDirectSerial ? 'Browser Print' : `Print (${paperWidth})`}</span>
            </button>
          </div>
          {canDirectSerial && (
            <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                Recommended for POS58D: pick <strong>COM5</strong> once for crisp, gap-free thermal prints.
              </span>
              {hasSerialPort && (
                <button
                  type="button"
                  disabled={directPrinting}
                  onClick={() => handleDirectSerialPrint(true)}
                  className="shrink-0 font-semibold text-blue-600 hover:underline"
                >
                  Change Port
                </button>
              )}
            </div>
          )}
          {isAndroid && (
            <p className="mt-2 text-right text-[11px] text-slate-500">
              Tap <strong>Print via Thermer</strong> and choose <strong>Thermer</strong> from the Share menu to print on your 58mm Bluetooth printer.
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
