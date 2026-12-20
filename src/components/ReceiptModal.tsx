import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bluetooth, CheckCircle2, Printer, Share2, X } from 'lucide-react';
import type { ReceiptData, StoreSettings } from '../types';
import { encodeCode128B } from '../lib/barcode';
import { formatPHP } from '../lib/format';
import { buildEscPosReceiptBytes, isAndroidDevice } from '../lib/escpos';
import { renderReceiptToPngFile } from '../lib/receiptImage';
import { buildStructuredReceipt } from '../lib/receiptModel';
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

function StarDivider({ wide }: { wide: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="my-2 overflow-hidden whitespace-nowrap text-center font-mono text-[11px] tracking-[0.2em] text-slate-700 select-none"
    >
      {wide ? '*'.repeat(24) : '*'.repeat(17)}
    </div>
  );
}

function ReceiptBarcodeSvg({ value }: { value: string }) {
  const { rects, totalModules } = useMemo(() => {
    const encoded = encodeCode128B(value);
    const bars: Array<{ x: number; w: number }> = [];
    let x = 0;
    for (let i = 0; i < encoded.widths.length; i++) {
      const w = encoded.widths[i];
      if (i % 2 === 0) bars.push({ x, w });
      x += w;
    }
    return { rects: bars, totalModules: encoded.totalModules };
  }, [value]);

  return (
    <svg
      viewBox={`0 0 ${totalModules} 36`}
      className="mx-auto mt-2.5 h-10 w-[88%] max-w-[220px]"
      preserveAspectRatio="none"
      role="img"
      aria-label={`Receipt barcode ${value}`}
    >
      {rects.map((r, idx) => (
        <rect key={idx} x={r.x} y={0} width={r.w} height={36} fill="#000000" />
      ))}
    </svg>
  );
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

  const doc = useMemo(() => {
    if (!receipt) return null;
    return buildStructuredReceipt(receipt, settings, formatPHP);
  }, [receipt, settings]);

  if (!receipt || !doc) return null;

  const is80 = paperWidth === '80mm';
  const widthClass = is80 ? 'receipt-80mm max-w-[320px]' : 'receipt-58mm max-w-[252px]';
  const isAndroid = isAndroidDevice();
  const canDirectSerial = isWebSerialSupported();
  const showFallbackBrowserPrint = !isAndroid && !canDirectSerial;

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
            <span>Print Slip</span>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-600">
              {doc.appSlipNo}
            </span>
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
              aria-label="Close print slip"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="receipt-modal-scroll flex-1 overflow-y-auto bg-slate-100 p-5">
          <div
            id="thermal-receipt-print-area"
            className={`${widthClass} mx-auto rounded-lg border border-slate-200 bg-white px-4 py-5 font-sans text-xs text-slate-900 shadow-xs`}
          >
            {/* Shop Header */}
            <div className="break-inside-avoid text-center">
              <div className="receipt-title text-base font-extrabold uppercase tracking-wider break-words">
                {doc.shopName}
              </div>
              {doc.address && (
                <div className="receipt-body mt-0.5 text-[11px] text-slate-700 break-words">
                  {doc.address}
                </div>
              )}
              {doc.phone && (
                <div className="receipt-body text-[11px] text-slate-700 break-words">
                  Tel. {doc.phone}
                </div>
              )}
            </div>

            <StarDivider wide={is80} />

            {/* Receipt Title */}
            <div className="receipt-section-title text-center text-sm font-bold tracking-[0.14em] uppercase">
              {doc.title}
            </div>
            {doc.isVoided && (
              <div className="receipt-section-title mt-0.5 text-center font-extrabold uppercase text-rose-600">
                *** VOIDED ***
              </div>
            )}

            <StarDivider wide={is80} />

            {/* Description / Price Columns */}
            <div className="receipt-body">
              <div className="mb-1.5 flex justify-between gap-2 text-[11px] font-bold">
                <span>Description</span>
                <span>Price</span>
              </div>
              <div className="space-y-1">
                {doc.items.map((item, idx) => (
                  <div key={idx} className="break-inside-avoid">
                    {item.subline ? (
                      <>
                        <div className="receipt-item-name font-semibold break-words">
                          {item.description}
                        </div>
                        <div className="flex justify-between gap-2 text-[11px] text-slate-700">
                          <span className="min-w-0 pl-1">{item.subline}</span>
                          <span className="shrink-0 text-right font-medium text-slate-900">
                            {formatPHP(item.amount)}
                          </span>
                        </div>
                      </>
                    ) : (
                      <div className="flex justify-between gap-2 text-[11px]">
                        <span className="min-w-0 break-words">{item.description}</span>
                        <span className="shrink-0 text-right font-medium">
                          {formatPHP(item.amount)}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <StarDivider wide={is80} />

            {/* Totals Block */}
            <div className="receipt-body break-inside-avoid space-y-1 text-[11px]">
              {doc.totals.map((row, idx) => (
                <div
                  key={idx}
                  className={
                    row.emphasize
                      ? 'receipt-total flex justify-between gap-2 text-sm font-extrabold'
                      : 'flex justify-between gap-2'
                  }
                >
                  <span>{row.label}</span>
                  <span className="shrink-0 text-right">
                    {row.prefix ?? ''}
                    {formatPHP(row.amount)}
                  </span>
                </div>
              ))}
            </div>

            {/* Reference / Payment Details */}
            {doc.details.length > 0 && (
              <>
                <StarDivider wide={is80} />
                <div className="receipt-body break-inside-avoid space-y-0.5 text-[11px] text-slate-800">
                  {doc.details.map((det, idx) => (
                    <div key={idx} className="flex justify-between gap-2">
                      <span className="shrink-0">{det.label}</span>
                      <span className="text-right break-all">{det.value}</span>
                    </div>
                  ))}
                </div>
              </>
            )}

            <StarDivider wide={is80} />

            {/* Thank You + Barcode */}
            <div className="receipt-footer break-inside-avoid text-center">
              <div className="text-sm font-extrabold tracking-widest uppercase">
                {doc.footerTitle}
              </div>
              {doc.footerMessage && (
                <p className="mt-0.5 text-[11px] text-slate-700 break-words">
                  {doc.footerMessage}
                </p>
              )}
              <ReceiptBarcodeSvg value={doc.barcodeValue} />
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
                className="flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700"
              >
                <Share2 className="h-4 w-4" />
                <span>Print via Thermer ({paperWidth})</span>
              </button>
            )}
            {canDirectSerial && (
              <button
                type="button"
                disabled={directPrinting}
                onClick={() => handleDirectSerialPrint(false)}
                className="flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-60"
              >
                <Bluetooth className="h-4 w-4" />
                <span>
                  {directPrinting ? 'Printing...' : `Direct Thermal (${paperWidth})`}
                </span>
              </button>
            )}
            {showFallbackBrowserPrint && (
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700"
              >
                <Printer className="h-4 w-4" />
                <span>Print ({paperWidth})</span>
              </button>
            )}
          </div>
          {canDirectSerial && (
            <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                Direct thermal via <strong>COM5</strong> (POS58D) — crisp &amp; gap-free.
              </span>
              {hasSerialPort && (
                <button
                  type="button"
                  disabled={directPrinting}
                  onClick={() => handleDirectSerialPrint(true)}
                  className="shrink-0 font-semibold text-emerald-700 hover:underline"
                >
                  Change Port
                </button>
              )}
            </div>
          )}
          {isAndroid && (
            <p className="mt-2 text-right text-[11px] text-slate-500">
              Tap <strong>Print via Thermer</strong> and pick <strong>Thermer</strong> from Share.
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
