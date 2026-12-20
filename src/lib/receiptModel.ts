import type { ReceiptData, StoreSettings } from '../types';
import { formatDateTime, formatQty } from './format';

export interface ReceiptLineItem {
  description: string;
  subline?: string;
  amount: number;
}

export interface ReceiptTotalRow {
  label: string;
  amount: number;
  emphasize?: boolean;
  prefix?: string;
}

export interface ReceiptDetailRow {
  label: string;
  value: string;
}

export interface StructuredReceipt {
  /** Displayed in the app/web UI only — never printed on paper. */
  appSlipNo: string;
  shopName: string;
  address: string;
  phone: string;
  title: string;
  isVoided: boolean;
  items: ReceiptLineItem[];
  totals: ReceiptTotalRow[];
  details: ReceiptDetailRow[];
  footerTitle: string;
  footerMessage: string;
  barcodeValue: string;
}

export function buildStructuredReceipt(
  receipt: ReceiptData,
  settings: StoreSettings,
  formatMoney: (amount: number) => string
): StructuredReceipt {
  const shopName = (settings.store_name || 'SariPOS Mini Grocery').toUpperCase();
  const address = settings.store_address || '';
  const phone = settings.store_phone || '';
  const footerMessage = settings.receipt_footer || 'Salamat po! Come again!';

  if (receipt.kind === 'sale') {
    const items: ReceiptLineItem[] = receipt.items.map((item) => ({
      description: item.product_name,
      subline: `${formatQty(item.qty, item.unit)} x ${formatMoney(item.unit_price)}`,
      amount: item.line_total,
    }));

    const totals: ReceiptTotalRow[] = [];
    if (receipt.sale.discount > 0) {
      totals.push({ label: 'Subtotal', amount: receipt.sale.subtotal });
      totals.push({ label: 'Discount', amount: receipt.sale.discount, prefix: '-' });
    }
    totals.push({ label: 'Total', amount: receipt.sale.total_amount, emphasize: true });
    if (receipt.sale.cash_paid > 0) {
      totals.push({
        label: 'Cash',
        amount: receipt.sale.amount_tendered || receipt.sale.cash_paid,
      });
    }
    if (receipt.sale.gcash_paid > 0) {
      totals.push({ label: 'GCash', amount: receipt.sale.gcash_paid });
    }
    if (receipt.sale.utang_amount > 0) {
      totals.push({ label: 'Utang', amount: receipt.sale.utang_amount });
    }
    if (receipt.sale.change_due > 0) {
      totals.push({ label: 'Change', amount: receipt.sale.change_due });
    }

    const details: ReceiptDetailRow[] = [
      { label: 'Date', value: formatDateTime(receipt.sale.created_at) },
      { label: 'Payment', value: receipt.sale.payment_method.toUpperCase() },
    ];
    if (receipt.sale.customer_name) {
      details.push({ label: 'Customer', value: receipt.sale.customer_name });
    }
    if (receipt.sale.gcash_ref_no) {
      details.push({ label: 'GCash Ref No.', value: receipt.sale.gcash_ref_no });
    }

    return {
      appSlipNo: receipt.sale.receipt_no,
      shopName,
      address,
      phone,
      title: 'CASH RECEIPT',
      isVoided: receipt.sale.status === 'voided',
      items,
      totals,
      details,
      footerTitle: 'THANK YOU!',
      footerMessage,
      barcodeValue: receipt.sale.receipt_no,
    };
  }

  if (receipt.kind === 'gcash') {
    const tx = receipt.transaction;
    let title = 'GCASH CASH IN';
    let billFooter = footerMessage;
    const items: ReceiptLineItem[] = [];
    const totals: ReceiptTotalRow[] = [];
    const details: ReceiptDetailRow[] = [];

    if (tx.type === 'eload') {
      title = 'E-LOAD RECEIPT';
      const label = [tx.service_provider, tx.promo_or_biller || 'Regular Load']
        .filter(Boolean)
        .join(' - ');
      items.push({ description: label || 'Mobile E-Load', amount: tx.amount });
      if (tx.fee > 0) {
        items.push({ description: 'Service Fee', amount: tx.fee });
      }
      const total = tx.amount + tx.fee;
      totals.push({ label: 'Total', amount: total, emphasize: true });
      totals.push({
        label: tx.payment_method === 'utang' ? 'Charged to Utang' : 'Cash',
        amount: total,
      });
      details.push({ label: 'Date', value: formatDateTime(tx.created_at) });
      if (tx.service_provider) {
        details.push({ label: 'Network', value: tx.service_provider });
      }
      if (tx.customer_mobile) {
        details.push({ label: 'Mobile #', value: tx.customer_mobile });
      }
      if (tx.customer_name) {
        details.push({ label: 'Customer', value: tx.customer_name });
      }
      if (tx.gcash_ref_no) {
        details.push({ label: 'GCash Ref No.', value: tx.gcash_ref_no });
      }
    } else if (tx.type === 'bills') {
      const biller = tx.promo_or_biller || 'ISECO';
      title = `${biller.toUpperCase()} - BILLS PAYMENT`;
      items.push({ description: 'Bill Amount', amount: tx.amount });
      if (tx.fee > 0) {
        items.push({ description: 'Fee', amount: tx.fee });
      }
      const total = tx.amount + tx.fee;
      totals.push({ label: 'Total', amount: total, emphasize: true });
      totals.push({
        label: tx.payment_method === 'utang' ? 'Charged to Utang' : 'Cash',
        amount: total,
      });
      if (tx.account_number) {
        details.push({ label: 'Account No.', value: tx.account_number });
      }
      if (tx.account_name) {
        details.push({ label: 'Account Name', value: tx.account_name });
      }
      if (tx.bill_email) {
        details.push({ label: 'Email', value: tx.bill_email });
      }
      details.push({ label: 'Date', value: formatDateTime(tx.created_at) });
      if (tx.gcash_ref_no) {
        details.push({ label: 'GCash Ref No.', value: tx.gcash_ref_no });
      }
      if (tx.ecpay_ref_no) {
        details.push({ label: 'ECPay Ref No.', value: tx.ecpay_ref_no });
      }
      if (tx.customer_mobile) {
        details.push({ label: 'Mobile #', value: tx.customer_mobile });
      }
      billFooter = 'Payment will be posted next business day.';
    } else if (tx.type === 'cash_in') {
      title = 'GCASH CASH IN';
      items.push({ description: 'Cash In Amount', amount: tx.amount });
      if (tx.fee > 0) {
        items.push({ description: 'Service Fee', amount: tx.fee });
      }
      const total = tx.amount + tx.fee;
      totals.push({ label: 'Total', amount: total, emphasize: true });
      totals.push({
        label: tx.payment_method === 'utang' ? 'Charged to Utang' : 'Cash',
        amount: total,
      });
      details.push({ label: 'Date', value: formatDateTime(tx.created_at) });
      if (tx.customer_name) {
        details.push({ label: 'Customer', value: tx.customer_name });
      }
      if (tx.customer_mobile) {
        details.push({ label: 'Mobile #', value: tx.customer_mobile });
      }
      if (tx.gcash_ref_no) {
        details.push({ label: 'GCash Ref No.', value: tx.gcash_ref_no });
      }
    } else {
      title = 'GCASH CASH OUT';
      items.push({ description: 'Cash Out Amount', amount: tx.amount });
      if (tx.fee > 0) {
        items.push({
          description:
            tx.fee_mode === 'included_in_gcash'
              ? 'Fee (In GCash)'
              : 'Fee (Deducted)',
          amount: tx.fee,
        });
      }
      totals.push({
        label: 'Cash Payout',
        amount: Math.abs(tx.cash_drawer_delta),
        emphasize: true,
      });
      details.push({ label: 'Date', value: formatDateTime(tx.created_at) });
      if (tx.customer_name) {
        details.push({ label: 'Customer', value: tx.customer_name });
      }
      if (tx.customer_mobile) {
        details.push({ label: 'Mobile #', value: tx.customer_mobile });
      }
      if (tx.gcash_ref_no) {
        details.push({ label: 'GCash Ref No.', value: tx.gcash_ref_no });
      }
    }

    return {
      appSlipNo: tx.receipt_no,
      shopName,
      address,
      phone,
      title,
      isVoided: tx.status === 'voided',
      items,
      totals,
      details,
      footerTitle: 'THANK YOU!',
      footerMessage: billFooter,
      barcodeValue: tx.gcash_ref_no || tx.receipt_no,
    };
  }

  // Utang payment
  const barcodeCode = `UT-${receipt.payment.id}`;
  return {
    appSlipNo: barcodeCode,
    shopName,
    address,
    phone,
    title: 'UTANG PAYMENT',
    isVoided: false,
    items: [
      { description: 'Previous Balance', amount: receipt.previousBalance },
      { description: 'Payment Received', amount: receipt.payment.amount },
    ],
    totals: [
      { label: 'Amount Paid', amount: receipt.payment.amount, emphasize: true },
      { label: 'Remaining Bal', amount: receipt.payment.balance_after },
    ],
    details: [
      { label: 'Date', value: formatDateTime(receipt.payment.created_at) },
      { label: 'Customer', value: receipt.customer.name },
      { label: 'Paid Via', value: (receipt.payment.payment_method || 'CASH').toUpperCase() },
    ],
    footerTitle: 'THANK YOU!',
    footerMessage,
    barcodeValue: barcodeCode,
  };
}
