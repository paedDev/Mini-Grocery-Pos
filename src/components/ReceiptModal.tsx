import { useState } from 'react';
import { Printer, X } from 'lucide-react';
import type { ReceiptData, StoreSettings } from '../types';
import { formatDateTime, formatPHP, formatQty } from '../lib/format';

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

  if (!receipt) return null;

  const widthClass = paperWidth === '80mm' ? 'receipt-80mm max-w-[320px]' : 'receipt-58mm max-w-[240px]';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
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

        <div className="flex-1 overflow-y-auto bg-slate-100 p-5">
          <div
            id="thermal-receipt-print-area"
            className={`${widthClass} mx-auto rounded-lg border border-slate-200 bg-white p-4 font-mono text-xs text-slate-900 shadow-xs`}
          >
            {/* Store Header */}
            <div className="border-b border-dashed border-slate-400 pb-2 text-center">
              <div className="text-sm font-bold uppercase tracking-wide">
                {settings.store_name || 'SariPOS Mini Grocery'}
              </div>
              {settings.store_address && (
                <div className="mt-0.5 text-[11px]">{settings.store_address}</div>
              )}
              {settings.store_phone && (
                <div className="text-[11px]">Tel: {settings.store_phone}</div>
              )}
            </div>

            {receipt.kind === 'sale' && (
              <>
                <div className="border-b border-dashed border-slate-400 py-2 text-[11px]">
                  <div className="flex justify-between">
                    <span>Receipt #:</span>
                    <span className="font-bold">{receipt.sale.receipt_no}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Date:</span>
                    <span>{formatDateTime(receipt.sale.created_at)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Payment:</span>
                    <span className="uppercase">{receipt.sale.payment_method}</span>
                  </div>
                  {receipt.sale.customer_name && (
                    <div className="flex justify-between">
                      <span>Customer:</span>
                      <span>{receipt.sale.customer_name}</span>
                    </div>
                  )}
                  {receipt.sale.gcash_ref_no && (
                    <div className="flex justify-between">
                      <span>GCash Ref:</span>
                      <span>{receipt.sale.gcash_ref_no}</span>
                    </div>
                  )}
                  {receipt.sale.status === 'voided' && (
                    <div className="mt-1 text-center font-bold uppercase text-rose-600">
                      *** VOIDED ***
                    </div>
                  )}
                </div>

                <div className="border-b border-dashed border-slate-400 py-2">
                  {receipt.items.map((item) => (
                    <div key={item.id} className="mb-1.5">
                      <div className="font-semibold">{item.product_name}</div>
                      <div className="flex justify-between text-[11px]">
                        <span>
                          {formatQty(item.qty, item.unit)} x {formatPHP(item.unit_price)}
                        </span>
                        <span>{formatPHP(item.line_total)}</span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-1 border-b border-dashed border-slate-400 py-2 text-[11px]">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span>{formatPHP(receipt.sale.subtotal)}</span>
                  </div>
                  {receipt.sale.discount > 0 && (
                    <div className="flex justify-between">
                      <span>Discount</span>
                      <span>-{formatPHP(receipt.sale.discount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between pt-1 text-sm font-bold">
                    <span>TOTAL</span>
                    <span>{formatPHP(receipt.sale.total_amount)}</span>
                  </div>
                  {receipt.sale.cash_paid > 0 && (
                    <div className="flex justify-between">
                      <span>Cash Paid</span>
                      <span>{formatPHP(receipt.sale.amount_tendered || receipt.sale.cash_paid)}</span>
                    </div>
                  )}
                  {receipt.sale.gcash_paid > 0 && (
                    <div className="flex justify-between">
                      <span>GCash Paid</span>
                      <span>{formatPHP(receipt.sale.gcash_paid)}</span>
                    </div>
                  )}
                  {receipt.sale.utang_amount > 0 && (
                    <div className="flex justify-between font-bold">
                      <span>Charged to Utang</span>
                      <span>{formatPHP(receipt.sale.utang_amount)}</span>
                    </div>
                  )}
                  {receipt.sale.change_due > 0 && (
                    <div className="flex justify-between font-bold">
                      <span>CHANGE</span>
                      <span>{formatPHP(receipt.sale.change_due)}</span>
                    </div>
                  )}
                </div>
              </>
            )}

            {receipt.kind === 'gcash' && (
              <>
                <div className="border-b border-dashed border-slate-400 py-2 text-center font-bold uppercase">
                  GCash {receipt.transaction.type === 'cash_in' ? 'Cash In' : 'Cash Out'} Slip
                </div>
                <div className="space-y-1 border-b border-dashed border-slate-400 py-2 text-[11px]">
                  <div className="flex justify-between">
                    <span>Slip #:</span>
                    <span className="font-bold">{receipt.transaction.receipt_no}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Date:</span>
                    <span>{formatDateTime(receipt.transaction.created_at)}</span>
                  </div>
                  {receipt.transaction.customer_name && (
                    <div className="flex justify-between">
                      <span>Customer:</span>
                      <span>{receipt.transaction.customer_name}</span>
                    </div>
                  )}
                  {receipt.transaction.customer_mobile && (
                    <div className="flex justify-between">
                      <span>Mobile:</span>
                      <span>{receipt.transaction.customer_mobile}</span>
                    </div>
                  )}
                  {receipt.transaction.gcash_ref_no && (
                    <div className="flex justify-between">
                      <span>GCash Ref:</span>
                      <span>{receipt.transaction.gcash_ref_no}</span>
                    </div>
                  )}
                  {receipt.transaction.status === 'voided' && (
                    <div className="mt-1 text-center font-bold uppercase text-rose-600">
                      *** VOIDED ***
                    </div>
                  )}
                </div>

                <div className="space-y-1 border-b border-dashed border-slate-400 py-2 text-[11px]">
                  <div className="flex justify-between">
                    <span>Principal Amount</span>
                    <span>{formatPHP(receipt.transaction.amount)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Service Fee</span>
                    <span>{formatPHP(receipt.transaction.fee)}</span>
                  </div>
                  {receipt.transaction.type === 'cash_in' ? (
                    <div className="flex justify-between pt-1 text-sm font-bold">
                      <span>
                        {receipt.transaction.payment_method === 'utang'
                          ? 'CHARGED TO UTANG'
                          : 'CASH RECEIVED'}
                      </span>
                      <span>
                        {formatPHP(
                          receipt.transaction.amount + receipt.transaction.fee
                        )}
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-between">
                        <span>Fee Mode</span>
                        <span>
                          {receipt.transaction.fee_mode === 'included_in_gcash'
                            ? 'Included in GCash'
                            : 'Deducted / Cash'}
                        </span>
                      </div>
                      <div className="flex justify-between pt-1 text-sm font-bold">
                        <span>CASH PAYOUT</span>
                        <span>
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
                <div className="border-b border-dashed border-slate-400 py-2 text-center font-bold uppercase">
                  Utang Payment Receipt
                </div>
                <div className="space-y-1 border-b border-dashed border-slate-400 py-2 text-[11px]">
                  <div className="flex justify-between">
                    <span>Date:</span>
                    <span>{formatDateTime(receipt.payment.created_at)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Customer:</span>
                    <span className="font-bold">{receipt.customer.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Paid Via:</span>
                    <span className="uppercase">
                      {receipt.payment.payment_method || 'CASH'}
                    </span>
                  </div>
                </div>
                <div className="space-y-1 border-b border-dashed border-slate-400 py-2 text-[11px]">
                  <div className="flex justify-between">
                    <span>Previous Balance</span>
                    <span>{formatPHP(receipt.previousBalance)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold">
                    <span>AMOUNT PAID</span>
                    <span>{formatPHP(receipt.payment.amount)}</span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>Remaining Balance</span>
                    <span>{formatPHP(receipt.payment.balance_after)}</span>
                  </div>
                </div>
              </>
            )}

            <div className="pt-2 text-center text-[11px]">
              <p>{settings.receipt_footer || 'Salamat po! Come again!'}</p>
              <p className="mt-1 text-[10px] text-slate-500">
                Offline POS • Non-Official Receipt
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700"
          >
            <Printer className="h-4 w-4" />
            <span>Print ({paperWidth})</span>
          </button>
        </div>
      </div>
    </div>
  );
}
