import { Booking, CurrencyCode, Invoice, Voucher } from '../../types';

export type ReportId =
  | 'hub'
  | 'sales_invoices'
  | 'suppliers_vouchers'
  | 'statements'
  | 'bookings'
  | 'expenses_pnl'
  | 'aging'
  | 'payment_reconciliation';

export interface ReportMenuItem {
  id: Exclude<ReportId, 'hub'>;
  group: string;
  label: string;
}

export const REPORT_MENU_ITEMS: ReportMenuItem[] = [
  { id: 'sales_invoices', group: 'Sales & Invoices Reports', label: 'Sales & Advance Invoices' },
  { id: 'suppliers_vouchers', group: 'Supplier & Voucher Reports', label: 'Suppliers & Vouchers' },
  { id: 'statements', group: 'Customer & Supplier Statements (Ledgers)', label: 'Customer & Supplier Statements' },
  { id: 'bookings', group: 'Bookings & Operations Reports', label: 'Bookings & Date Management' },
  { id: 'expenses_pnl', group: 'Expenses & Trip Profitability Reports', label: 'Expenses & Trip Profitability' },
  { id: 'aging', group: 'Aging & Reconciliation Reports', label: 'Aging Analysis (AR / AP)' },
  { id: 'payment_reconciliation', group: 'Aging & Reconciliation Reports', label: 'Payments & Reconciliation' },
];

export interface ReportDrilldownHandlers {
  onOpenInvoice: (invoiceId: string) => void;
  onOpenVoucher: (voucherId: string) => void;
  onOpenBooking: (bookingId: string) => void;
  onOpenStatement: (contactId: string, currency?: CurrencyCode) => void;
  onOpenPortal?: (invoice: Invoice) => void;
}

export interface CurrencySummary {
  currency: CurrencyCode;
  billed: number;
  collected: number;
  balance: number;
  cost?: number;
  margin?: number;
  count: number;
}

export function groupCurrenciesPresent(items: Array<CurrencyCode | undefined>, fallback: CurrencyCode): CurrencyCode[] {
  const set = new Set<CurrencyCode>();
  for (const c of items) {
    if (c) set.add(c);
  }
  if (set.size === 0) set.add(fallback);
  return Array.from(set);
}

export function getBookingDate(b: Booking): string {
  const raw = b.createdAt as { toDate?: () => Date; seconds?: number } | string | undefined;
  if (raw && typeof raw === 'object' && typeof raw.toDate === 'function') {
    return raw.toDate().toISOString().slice(0, 10);
  }
  if (raw && typeof raw === 'object' && typeof raw.seconds === 'number') {
    return new Date(raw.seconds * 1000).toISOString().slice(0, 10);
  }
  if (typeof raw === 'string' && raw.length >= 10) {
    return raw.slice(0, 10);
  }
  return b.startDate || '';
}

export function getVoucherBookingDate(v: Voucher): string {
  return v.confirmationDate || v.dateRequiredIn || '';
}
