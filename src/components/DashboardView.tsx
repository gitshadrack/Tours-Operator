import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  CreditCard,
  Download,
  FileSpreadsheet,
  FileText,
  Mail,
  Receipt,
  Users,
  X,
} from 'lucide-react';
import {
  Booking,
  computeEffectiveStatus,
  CurrencyCode,
  formatMoney,
  formatPaymentMethodLabel,
  formatPaymentTimestamp,
  getDefaultFxRate,
  getInvoicePaymentInstallments,
  Invoice,
  LedgerAdjustment,
  Payment,
  PaymentMethod,
  Tenant,
  TripExpense,
  Voucher,
} from '../types';
import { exportInvoiceToPdf } from '../utils/pdfExport';
import { ReportId } from './reports/reportTypes';

interface DashboardAccessFlags {
  contacts?: boolean;
  bookings?: boolean;
  lpos?: boolean;
  vouchers?: boolean;
  invoices?: boolean;
  reports?: boolean;
  overdue?: boolean;
  portal?: boolean;
}

interface DashboardViewProps {
  tenant: Tenant;
  invoices: Invoice[];
  vouchers: Voucher[];
  bookings: Booking[];
  payments: Payment[];
  tripExpenses?: TripExpense[];
  adjustments?: LedgerAdjustment[];
  canAccess?: DashboardAccessFlags;
  onOpenInvoices: () => void;
  onOpenInvoice?: (invoiceId: string) => void;
  onOpenVouchers: () => void;
  onOpenVoucher?: (voucherId: string) => void;
  onOpenBookings?: () => void;
  onOpenBooking?: (bookingId: string) => void;
  onOpenContacts?: () => void;
  onOpenLpos?: () => void;
  onOpenStatements?: () => void;
  onOpenReports?: (reportId?: ReportId, paymentMethod?: PaymentMethod) => void;
  onOpenOverdue: () => void;
  onOpenPortalPreview: (invoice: Invoice) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  tenant,
  invoices,
  vouchers,
  bookings,
  payments,
  tripExpenses = [],
  adjustments = [],
  canAccess,
  onOpenInvoices,
  onOpenInvoice,
  onOpenVouchers,
  onOpenVoucher,
  onOpenBookings,
  onOpenBooking,
  onOpenContacts,
  onOpenLpos,
  onOpenStatements,
  onOpenReports,
  onOpenOverdue,
  onOpenPortalPreview,
}) => {
  const [selectedPayment, setSelectedPayment] = useState<Payment | null>(null);

  const allow = {
    contacts: canAccess?.contacts !== false,
    bookings: canAccess?.bookings !== false,
    lpos: canAccess?.lpos !== false,
    vouchers: canAccess?.vouchers !== false,
    invoices: canAccess?.invoices !== false,
    reports: canAccess?.reports !== false,
    overdue: canAccess?.overdue !== false,
    portal: canAccess?.portal !== false,
  };

  const stats = useMemo(() => {
    let totalInvoicedBase = 0;
    let totalCollectedBase = 0;
    let overdueBalanceBase = 0;
    let overdueCount = 0;
    let pendingCount = 0;
    const openByCurrency: Partial<Record<CurrencyCode, number>> = {};

    for (const inv of invoices) {
      if (inv.status === 'cancelled') continue;
      const fx = inv.fxRateToBase || getDefaultFxRate(inv.currency, tenant.currency);
      totalInvoicedBase += inv.totalDue * fx;
      totalCollectedBase += inv.paidAmount * fx;

      const bal = Math.max(0, inv.totalDue - inv.paidAmount);
      if (bal > 0) {
        openByCurrency[inv.currency] = Number(((openByCurrency[inv.currency] || 0) + bal).toFixed(2));
      }

      const eff = computeEffectiveStatus(inv);
      if (eff === 'overdue') {
        overdueCount += 1;
        overdueBalanceBase += bal * fx;
      } else if (eff === 'pending' || eff === 'partial') {
        pendingCount += 1;
      }
    }

    const voucherCostsBase = vouchers
      .filter((v) => v.requestStatus !== 'CANCELLED' && (v.supplierCost || 0) > 0)
      .reduce((s, v) => {
        const fx = v.fxRateToBase || getDefaultFxRate(v.supplierCurrency || tenant.currency, tenant.currency);
        return s + (v.supplierCost || 0) * fx;
      }, 0);

    const directExpBase = tripExpenses.reduce(
      (s, e) => s + e.amount * (e.fxRateToBase || getDefaultFxRate(e.currency, tenant.currency)),
      0
    );

    let adjNetBase = 0;
    for (const a of adjustments) {
      const val = a.amount * (a.fxRateToBase || 1);
      if (a.adjustmentType === 'credit_note' || a.adjustmentType === 'refund') adjNetBase -= val;
      else if (a.adjustmentType === 'amendment_fee' || a.adjustmentType === 'cancellation_fee') adjNetBase += val;
    }

    const netRevenueBase = Math.max(0, totalInvoicedBase + adjNetBase);
    const totalCostsBase = voucherCostsBase + directExpBase;
    const grossMarginBase = netRevenueBase - totalCostsBase;
    const grossMarginPct = netRevenueBase > 0 ? Math.round((grossMarginBase / netRevenueBase) * 100) : 0;

    const outstandingBase = Math.max(0, totalInvoicedBase - totalCollectedBase);
    const collectionRate = totalInvoicedBase > 0 ? Math.round((totalCollectedBase / totalInvoicedBase) * 100) : 0;

    return {
      totalInvoicedBase,
      totalCollectedBase,
      outstandingBase,
      overdueBalanceBase,
      overdueCount,
      pendingCount,
      collectionRate,
      grossMarginBase,
      grossMarginPct,
      totalCostsBase,
      openByCurrency,
    };
  }, [invoices, vouchers, tripExpenses, adjustments, tenant.currency]);

  const methodBreakdown = useMemo(() => {
    const totals: Record<PaymentMethod, number> = {
      card: 0,
      mpesa: 0,
      bank_transfer: 0,
      cash: 0,
    };
    const counts: Record<PaymentMethod, number> = {
      card: 0,
      mpesa: 0,
      bank_transfer: 0,
      cash: 0,
    };
    for (const p of payments) {
      const fx = p.fxRateToBase || getDefaultFxRate(p.currency || tenant.currency, tenant.currency);
      totals[p.method] = (totals[p.method] || 0) + p.amount * fx;
      counts[p.method] = (counts[p.method] || 0) + 1;
    }
    const maxVal = Math.max(1, ...Object.values(totals));
    return [
      { key: 'card' as PaymentMethod, label: 'Card (Visa / MC)', amount: totals.card, count: counts.card, pct: (totals.card / maxVal) * 100 },
      { key: 'mpesa' as PaymentMethod, label: 'M-Pesa Mobile', amount: totals.mpesa, count: counts.mpesa, pct: (totals.mpesa / maxVal) * 100 },
      { key: 'bank_transfer' as PaymentMethod, label: 'Bank EFT / Wire', amount: totals.bank_transfer, count: counts.bank_transfer, pct: (totals.bank_transfer / maxVal) * 100 },
      { key: 'cash' as PaymentMethod, label: 'Direct Cash', amount: totals.cash, count: counts.cash, pct: (totals.cash / maxVal) * 100 },
    ];
  }, [payments, tenant.currency]);

  const upcomingArrivals = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return bookings
      .filter((b) => b.status !== 'Cancelled' && b.startDate >= today)
      .sort((a, b) => a.startDate.localeCompare(b.startDate))
      .slice(0, 4);
  }, [bookings]);

  const pendingConfirmations = useMemo(
    () =>
      vouchers
        .filter((v) => v.requestStatus === 'PENDING' || v.requestStatus === 'WAITLISTED')
        .slice(0, 4),
    [vouchers]
  );

  const recentPayments = useMemo(() => {
    return [...payments]
      .sort((a, b) => {
        const ta = a.paidAt || `${a.paymentDate || ''}T${a.paymentTime || '00:00'}`;
        const tb = b.paidAt || `${b.paymentDate || ''}T${b.paymentTime || '00:00'}`;
        return tb.localeCompare(ta);
      })
      .slice(0, 6);
  }, [payments]);

  const invoicePaymentCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of payments) {
      map.set(p.invoiceId, (map.get(p.invoiceId) || 0) + 1);
    }
    return map;
  }, [payments]);

  const invoiceById = useMemo(() => {
    const map = new Map<string, Invoice>();
    for (const inv of invoices) map.set(inv.id, inv);
    return map;
  }, [invoices]);

  const firstOpenInvoice = useMemo(
    () =>
      invoices.find((inv) => {
        const st = computeEffectiveStatus(inv);
        return st !== 'paid' && st !== 'cancelled' && inv.totalDue - inv.paidAmount > 0.009;
      }) || invoices[0],
    [invoices]
  );

  const recentInvoices = useMemo(() => invoices.slice(0, 6), [invoices]);
  const openCurrencyTags = Object.entries(stats.openByCurrency).filter(([, val]) => (val || 0) > 0);

  const selectedPaymentInvoice = selectedPayment ? invoiceById.get(selectedPayment.invoiceId) : undefined;
  const selectedPaymentInstallments = useMemo(() => {
    if (!selectedPaymentInvoice) return [];
    return getInvoicePaymentInstallments(selectedPaymentInvoice, payments);
  }, [selectedPaymentInvoice, payments]);

  return (
    <div className="space-y-6">
      {/* Quick Action Bar */}
      <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs font-medium text-slate-600">Quick Operations</div>
        <div className="flex flex-wrap items-center gap-2">
          {allow.invoices && (
            <button
              type="button"
              onClick={() => {
                if (firstOpenInvoice && onOpenInvoice) {
                  onOpenInvoice(firstOpenInvoice.id);
                } else {
                  onOpenInvoices();
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-800 text-white rounded-md hover:bg-emerald-900 whitespace-nowrap shrink-0"
            >
              <CreditCard className="w-3.5 h-3.5" />
              Record Payment Bit
            </button>
          )}
          {allow.bookings && onOpenBookings && (
            <button
              type="button"
              onClick={onOpenBookings}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 hover:border-slate-300 whitespace-nowrap shrink-0"
            >
              <CalendarDays className="w-3.5 h-3.5 text-slate-500" />
              Bookings ({bookings.length})
            </button>
          )}
          {allow.lpos && onOpenLpos && (
            <button
              type="button"
              onClick={onOpenLpos}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 hover:border-slate-300 whitespace-nowrap shrink-0"
            >
              <ClipboardList className="w-3.5 h-3.5 text-slate-500" />
              LPOs
            </button>
          )}
          {allow.vouchers && (
            <button
              type="button"
              onClick={onOpenVouchers}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 hover:border-slate-300 whitespace-nowrap shrink-0"
            >
              <FileText className="w-3.5 h-3.5 text-slate-500" />
              Vouchers ({vouchers.length})
            </button>
          )}
          {allow.invoices && (
            <button
              type="button"
              onClick={onOpenInvoices}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 hover:border-slate-300 whitespace-nowrap shrink-0"
            >
              <Receipt className="w-3.5 h-3.5 text-slate-500" />
              Invoices ({invoices.length})
            </button>
          )}
          {allow.contacts && onOpenContacts && (
            <button
              type="button"
              onClick={onOpenContacts}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 hover:border-slate-300 whitespace-nowrap shrink-0"
            >
              <Users className="w-3.5 h-3.5 text-slate-500" />
              Contacts
            </button>
          )}
          {allow.reports && onOpenReports && (
            <button
              type="button"
              onClick={() => onOpenReports('hub')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 hover:border-slate-300 whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-slate-500" />
              Reports &amp; Ledgers
            </button>
          )}
        </div>
      </div>

      {/* 4-Column Interactive KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => {
            if (allow.reports && onOpenReports) onOpenReports('expenses_pnl');
            else if (allow.bookings && onOpenBookings) onOpenBookings();
          }}
          className="text-left bg-white border border-slate-200 hover:border-emerald-700 rounded-lg p-5 transition-colors group"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-medium text-slate-500">Portfolio Trip Margin ({tenant.currency})</div>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-800 shrink-0" />
          </div>
          <div className="text-2xl font-bold font-mono-nums text-slate-950 mt-1.5">
            {formatMoney(stats.grossMarginBase, tenant.currency)}
          </div>
          <div className="text-xs text-slate-500 mt-1 flex items-center justify-between gap-2">
            <span className="truncate">
              {stats.grossMarginPct}% gross margin · Costs {formatMoney(stats.totalCostsBase, tenant.currency)}
            </span>
          </div>
          <div className="text-[11px] font-medium text-emerald-800 mt-2.5 group-hover:underline">
            {allow.reports && onOpenReports ? 'Open Trip P&L Report' : 'Open Bookings'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            if (allow.reports && onOpenReports) onOpenReports('payment_reconciliation');
            else if (allow.invoices) onOpenInvoices();
          }}
          className="text-left bg-white border border-slate-200 hover:border-emerald-700 rounded-lg p-5 transition-colors group"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-medium text-slate-500">Collected Revenue ({tenant.currency} Eq.)</div>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-800 shrink-0" />
          </div>
          <div className="text-2xl font-bold font-mono-nums text-emerald-800 mt-1.5">
            {formatMoney(stats.totalCollectedBase, tenant.currency)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {stats.collectionRate}% collected · {payments.length} payment bits
          </div>
          <div className="text-[11px] font-medium text-emerald-800 mt-2.5 group-hover:underline">
            {allow.reports && onOpenReports ? 'Audit Settlements & Timestamps' : 'View Invoices'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            if (allow.reports && onOpenReports) onOpenReports('aging');
            else if (allow.invoices) onOpenInvoices();
          }}
          className="text-left bg-white border border-slate-200 hover:border-emerald-700 rounded-lg p-5 transition-colors group"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-medium text-slate-500">Open Receivables by Currency</div>
            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-800 shrink-0" />
          </div>
          <div className="text-2xl font-bold font-mono-nums text-slate-900 mt-1.5">
            {formatMoney(stats.outstandingBase, tenant.currency)}
          </div>
          <div className="text-[11px] font-mono-nums text-slate-500 mt-1 truncate">
            {openCurrencyTags.length > 0
              ? openCurrencyTags.map(([c, v]) => formatMoney(v || 0, c as CurrencyCode)).join(' · ')
              : `${stats.pendingCount} open · ${vouchers.length} vouchers`}
          </div>
          <div className="text-[11px] font-medium text-emerald-800 mt-2.5 group-hover:underline">
            {allow.reports && onOpenReports ? 'View Aging Analysis' : 'Manage Open Invoices'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            if (allow.overdue) onOpenOverdue();
            else if (allow.invoices) onOpenInvoices();
          }}
          className="text-left bg-white border border-slate-200 hover:border-rose-600 rounded-lg p-5 transition-colors group"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-medium text-rose-700">Overdue Alerts ({tenant.currency} Eq.)</div>
            <ArrowUpRight className="w-3.5 h-3.5 text-rose-400 group-hover:text-rose-700 shrink-0" />
          </div>
          <div className="text-2xl font-bold font-mono-nums text-rose-700 mt-1.5">
            {formatMoney(stats.overdueBalanceBase, tenant.currency)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {stats.overdueCount} overdue invoices
          </div>
          <div className="text-[11px] font-medium text-rose-700 mt-2.5 group-hover:underline">
            {stats.overdueCount > 0 ? 'Send Reminders Now' : 'Open Overdue Console'}
          </div>
        </button>
      </div>

      {/* Operations Radar Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">Upcoming Arrivals &amp; Dispatch Queue</h3>
            {allow.bookings && onOpenBookings && (
              <button
                type="button"
                onClick={onOpenBookings}
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:underline whitespace-nowrap shrink-0"
              >
                <CalendarDays className="w-3.5 h-3.5" />
                Bookings &amp; Dates
              </button>
            )}
          </div>
          {upcomingArrivals.length === 0 ? (
            <div className="py-6 text-center space-y-2">
              <div className="text-xs text-slate-500">
                No upcoming departures scheduled yet.
              </div>
              {allow.bookings && onOpenBookings && (
                <button
                  type="button"
                  onClick={onOpenBookings}
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:underline"
                >
                  Open Bookings &amp; Dates
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {upcomingArrivals.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    if (onOpenBooking) onOpenBooking(b.id);
                    else onOpenBookings?.();
                  }}
                  className="w-full text-left py-2.5 px-2 -mx-2 rounded-md hover:bg-slate-50 flex items-center justify-between gap-4 transition-colors group"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 group-hover:text-emerald-800 truncate">
                      {b.favourOf}{' '}
                      <span className="font-mono-nums text-slate-500 font-normal">({b.bookingRef})</span>
                    </div>
                    <div className="text-slate-500 truncate">
                      {b.clientName} · {b.dispatch?.driverName ? `Driver: ${b.dispatch.driverName}` : 'Dispatch Unassigned'}
                    </div>
                  </div>
                  <div className="text-right font-mono-nums whitespace-nowrap shrink-0">
                    <div className="font-medium text-emerald-800">IN {b.startDate}</div>
                    <div className="text-slate-400">OUT {b.endDate}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Pending &amp; Waitlisted Supplier Vouchers</h3>
            <div className="flex items-center gap-3 shrink-0">
              {allow.reports && onOpenStatements && (
                <button
                  type="button"
                  onClick={onOpenStatements}
                  className="text-xs font-medium text-slate-600 hover:underline whitespace-nowrap"
                >
                  Aged AR / AP
                </button>
              )}
              {allow.vouchers && (
                <button
                  type="button"
                  onClick={onOpenVouchers}
                  className="text-xs font-medium text-emerald-800 hover:underline whitespace-nowrap"
                >
                  All Vouchers
                </button>
              )}
            </div>
          </div>
          {pendingConfirmations.length === 0 ? (
            <div className="py-6 text-center space-y-2">
              <div className="text-xs text-slate-500">
                All supplier hotel vouchers are currently confirmed or settled.
              </div>
              {allow.vouchers && (
                <button
                  type="button"
                  onClick={onOpenVouchers}
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:underline"
                >
                  Manage Hotel Vouchers
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {pendingConfirmations.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    if (onOpenVoucher) onOpenVoucher(v.id);
                    else onOpenVouchers();
                  }}
                  className="w-full text-left py-2.5 px-2 -mx-2 rounded-md hover:bg-slate-50 flex items-center justify-between gap-4 transition-colors group"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 group-hover:text-emerald-800 truncate">
                      #{v.voucherNo} · {v.toRecipient.split('\n')[0]}
                    </div>
                    <div className="text-slate-500 truncate">
                      {v.favourOf} · Check-in {v.dateRequiredIn || '-'}
                    </div>
                  </div>
                  <div className="text-right whitespace-nowrap shrink-0">
                    <div className="font-medium text-amber-700">{v.requestStatus}</div>
                    <div className="font-mono-nums text-[11px] text-slate-400">
                      {v.followUpDate ? `Follow-up ${v.followUpDate}` : 'Needs follow-up'}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Payment Channels Breakdown */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Settlement Channels ({tenant.currency} Eq.)</h3>
            {allow.reports && onOpenReports ? (
              <button
                type="button"
                onClick={() => onOpenReports('payment_reconciliation')}
                className="text-xs font-mono-nums font-medium text-emerald-800 hover:underline whitespace-nowrap shrink-0"
              >
                {payments.length} txns · Audit
              </button>
            ) : (
              <span className="text-xs font-mono-nums text-slate-500">{payments.length} txns</span>
            )}
          </div>
          <div className="space-y-3">
            {methodBreakdown.map((ch) => (
              <button
                key={ch.key}
                type="button"
                onClick={() => {
                  if (allow.reports && onOpenReports) {
                    onOpenReports('payment_reconciliation', ch.key);
                  } else if (allow.invoices) {
                    onOpenInvoices();
                  }
                }}
                className="w-full text-left space-y-1.5 p-2 -mx-2 rounded-md hover:bg-slate-50 transition-colors group"
              >
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="font-medium text-slate-700 group-hover:text-emerald-800">
                    {ch.label}{' '}
                    <span className="font-mono-nums text-[11px] text-slate-400">({ch.count})</span>
                  </span>
                  <span className="font-mono-nums font-semibold text-slate-900">
                    {formatMoney(ch.amount, tenant.currency)}
                  </span>
                </div>
                <div className="h-2 bg-slate-100 rounded-xs overflow-hidden">
                  <div
                    className="h-full bg-emerald-800 transition-all"
                    style={{ width: `${Math.max(ch.amount > 0 ? 6 : 0, ch.pct)}%` }}
                  />
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Recent Payments & Quick Links */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between pb-3 border-b border-slate-200 gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Recent Customer Settlements (Bits)</h3>
              <p className="text-[11px] text-slate-500">Click any settlement row to inspect receipt timestamp &amp; installment history.</p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {allow.reports && onOpenReports && (
                <button
                  type="button"
                  onClick={() => onOpenReports('payment_reconciliation')}
                  className="text-xs font-medium text-slate-600 hover:underline whitespace-nowrap"
                >
                  Reconciliation Report
                </button>
              )}
              {allow.invoices && (
                <button
                  type="button"
                  onClick={onOpenInvoices}
                  className="text-xs font-medium text-emerald-800 hover:underline whitespace-nowrap"
                >
                  All Invoices
                </button>
              )}
              {allow.vouchers && (
                <button
                  type="button"
                  onClick={onOpenVouchers}
                  className="text-xs font-medium text-slate-600 hover:underline whitespace-nowrap"
                >
                  All Vouchers
                </button>
              )}
            </div>
          </div>

          {recentPayments.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <div className="text-sm text-slate-500">
                No online or offline payments recorded yet. Record a payment bit on any invoice to track timestamps.
              </div>
              {allow.invoices && (
                <button
                  type="button"
                  onClick={() => {
                    if (firstOpenInvoice && onOpenInvoice) onOpenInvoice(firstOpenInvoice.id);
                    else onOpenInvoices();
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:underline"
                >
                  Record First Payment
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="text-slate-500 border-b border-slate-200">
                    <th className="text-left py-2 pr-3">Date &amp; Time</th>
                    <th className="text-left py-2 pr-3">Receipt / Ref</th>
                    <th className="text-left py-2 pr-3">Invoice</th>
                    <th className="text-left py-2 pr-3">Client</th>
                    <th className="text-left py-2 pr-3">Method &amp; Notes</th>
                    <th className="text-right py-2">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentPayments.map((p) => (
                    <tr
                      key={p.id}
                      onClick={() => setSelectedPayment(p)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 pr-3 font-mono-nums text-slate-700 whitespace-nowrap">
                        {formatPaymentTimestamp(p).label}
                      </td>
                      <td className="py-2.5 pr-3 font-mono-nums font-medium text-slate-900">
                        <div>{p.receiptNo || p.reference}</div>
                        {p.receiptNo && p.reference && p.reference !== p.receiptNo && (
                          <div className="text-[11px] font-normal text-slate-400">Ref: {p.reference}</div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 font-mono-nums text-emerald-800 font-medium whitespace-nowrap">
                        {p.invoiceNo}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-800">{p.customerName}</td>
                      <td className="py-2.5 pr-3 text-slate-600">
                        <div className="font-medium text-slate-700">{formatPaymentMethodLabel(p.method)}</div>
                        {p.notes && <div className="text-[11px] text-slate-400 truncate max-w-[160px]">{p.notes}</div>}
                      </td>
                      <td className="py-2.5 text-right font-mono-nums font-semibold text-emerald-800 whitespace-nowrap">
                        {formatMoney(p.amount, p.currency || tenant.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Invoice Ledger Overview */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900">Active Invoice &amp; Payment Tracker</h3>
          <div className="flex items-center gap-4">
            {allow.invoices && (
              <button
                type="button"
                onClick={onOpenInvoices}
                className="text-xs font-medium text-emerald-800 hover:underline whitespace-nowrap"
              >
                All Invoices
              </button>
            )}
            {allow.overdue && (
              <button
                type="button"
                onClick={onOpenOverdue}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-950 whitespace-nowrap"
              >
                <Mail className="w-3.5 h-3.5" />
                Overdue Automation Console
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50/70 border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="text-left py-2.5 px-4">Invoice</th>
                <th className="text-left py-2.5 px-4">Client</th>
                <th className="text-left py-2.5 px-4">Due Date</th>
                <th className="text-right py-2.5 px-4">Total</th>
                <th className="text-right py-2.5 px-4">Paid</th>
                <th className="text-right py-2.5 px-4">Balance</th>
                <th className="text-left py-2.5 px-4">Status</th>
                <th className="text-right py-2.5 px-4">Quick Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentInvoices.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-sm text-slate-500">
                    No invoices issued yet.{' '}
                    {allow.invoices && (
                      <button
                        type="button"
                        onClick={onOpenInvoices}
                        className="font-medium text-emerald-800 hover:underline"
                      >
                        Head to Invoices to create your first Advance or Proforma Invoice.
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                recentInvoices.map((inv) => {
                  const st = computeEffectiveStatus(inv);
                  const bal = Math.max(0, inv.totalDue - inv.paidAmount);
                  const bitCount = invoicePaymentCountMap.get(inv.id) || 0;
                  return (
                    <tr
                      key={inv.id}
                      onClick={() => {
                        if (onOpenInvoice) onOpenInvoice(inv.id);
                        else if (allow.invoices) onOpenInvoices();
                      }}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono-nums font-medium text-slate-900 whitespace-nowrap">
                        {inv.invoiceNo}
                      </td>
                      <td className="py-2.5 px-4 text-slate-800">{inv.customerName}</td>
                      <td className="py-2.5 px-4 font-mono-nums text-xs text-slate-600 whitespace-nowrap">
                        {inv.dueDate}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-nums text-slate-700 whitespace-nowrap">
                        {formatMoney(inv.totalDue, inv.currency)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-nums text-emerald-800 whitespace-nowrap">
                        <div>{formatMoney(inv.paidAmount, inv.currency)}</div>
                        {bitCount > 0 && (
                          <div className="text-[11px] text-slate-400">
                            {bitCount} {bitCount === 1 ? 'bit' : 'bits'}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatMoney(bal, inv.currency)}
                      </td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        {st === 'paid' ? (
                          <span className="inline-flex items-center gap-1.5 font-medium text-emerald-800">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            Paid
                          </span>
                        ) : st === 'overdue' ? (
                          <span className="inline-flex items-center gap-1.5 font-medium text-rose-700">
                            <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                            Overdue
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                            <Clock className="w-3.5 h-3.5 text-amber-600" />
                            {st === 'partial' ? 'Partial' : 'Pending'}
                          </span>
                        )}
                      </td>
                      <td
                        className="py-2.5 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-3">
                          {allow.invoices && (
                            <button
                              type="button"
                              onClick={() => {
                                if (onOpenInvoice) onOpenInvoice(inv.id);
                                else onOpenInvoices();
                              }}
                              className="text-xs font-medium text-slate-700 hover:text-emerald-800 hover:underline"
                            >
                              {bal > 0 ? 'Pay / Bits' : 'Inspect'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void exportInvoiceToPdf(inv, payments, tenant.logoUrl)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                          >
                            <Download className="w-3.5 h-3.5" />
                            PDF
                          </button>
                          {allow.portal && (
                            <button
                              type="button"
                              onClick={() => onOpenPortalPreview(inv)}
                              className="text-xs font-medium text-emerald-800 hover:underline"
                            >
                              Client Portal
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Payment Bit Receipt & Installment Timeline Modal */}
      {selectedPayment && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          onClick={() => setSelectedPayment(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-lg max-w-2xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <div className="text-xs font-medium text-slate-500">Payment Installment Receipt</div>
                <h3 className="text-base font-bold text-slate-950 font-mono-nums mt-0.5">
                  {selectedPayment.receiptNo || selectedPayment.reference} ·{' '}
                  {formatMoney(selectedPayment.amount, selectedPayment.currency || tenant.currency)}
                </h3>
                <div className="text-xs text-slate-600 mt-1">
                  {selectedPayment.customerName} · Invoice{' '}
                  <span className="font-mono-nums font-medium">{selectedPayment.invoiceNo}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPayment(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded"
                aria-label="Close payment details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <div className="text-slate-500">Date &amp; Time Paid</div>
                <div className="font-mono-nums font-semibold text-slate-900 mt-0.5">
                  {formatPaymentTimestamp(selectedPayment).label}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Payment Method</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {formatPaymentMethodLabel(selectedPayment.method)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Transaction Reference</div>
                <div className="font-mono-nums font-semibold text-slate-900 mt-0.5">
                  {selectedPayment.reference || '-'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Recorded By</div>
                <div className="font-medium text-slate-900 mt-0.5">
                  {selectedPayment.recordedByName || 'Accounts Team'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Reconciliation</div>
                <div className="font-medium text-slate-900 mt-0.5">
                  {selectedPayment.reconciled ? 'Reconciled' : 'Pending Audit'}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Base Equivalent ({tenant.currency})</div>
                <div className="font-mono-nums font-semibold text-slate-900 mt-0.5">
                  {formatMoney(
                    selectedPayment.amount *
                      (selectedPayment.fxRateToBase ||
                        getDefaultFxRate(selectedPayment.currency || tenant.currency, tenant.currency)),
                    tenant.currency
                  )}
                </div>
              </div>
            </div>

            {selectedPayment.notes && (
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-xs text-slate-700">
                <span className="font-semibold text-slate-900">Installment Notes: </span>
                {selectedPayment.notes}
              </div>
            )}

            {selectedPaymentInvoice && selectedPaymentInstallments.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-800">
                  All Bits Recorded on {selectedPaymentInvoice.invoiceNo} ({selectedPaymentInstallments.length})
                </div>
                <div className="border border-slate-200 rounded-md overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                        <th className="text-left py-2 px-3">#</th>
                        <th className="text-left py-2 px-3">Date &amp; Time</th>
                        <th className="text-left py-2 px-3">Receipt / Method</th>
                        <th className="text-right py-2 px-3">Amount</th>
                        <th className="text-right py-2 px-3">Balance After</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedPaymentInstallments.map((row) => (
                        <tr
                          key={row.payment.id}
                          className={row.payment.id === selectedPayment.id ? 'bg-emerald-50/50' : ''}
                        >
                          <td className="py-2 px-3 font-mono-nums text-slate-500">{row.installmentNumber}</td>
                          <td className="py-2 px-3 font-mono-nums text-slate-700 whitespace-nowrap">
                            {row.timestampLabel}
                          </td>
                          <td className="py-2 px-3">
                            <span className="font-mono-nums font-medium text-slate-900">
                              {row.payment.receiptNo || row.payment.reference}
                            </span>{' '}
                            <span className="text-slate-500">
                              · {formatPaymentMethodLabel(row.payment.method)}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right font-mono-nums font-semibold text-emerald-800 whitespace-nowrap">
                            {formatMoney(row.allocatedAmount, selectedPaymentInvoice.currency)}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-nums text-slate-900 whitespace-nowrap">
                            {formatMoney(row.remainingAfter, selectedPaymentInvoice.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
              {selectedPaymentInvoice && (
                <button
                  type="button"
                  onClick={() => void exportInvoiceToPdf(selectedPaymentInvoice, payments, tenant.logoUrl)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Invoice PDF with Bits
                </button>
              )}
              {allow.invoices && (
                <button
                  type="button"
                  onClick={() => {
                    const invId = selectedPayment.invoiceId;
                    setSelectedPayment(null);
                    if (onOpenInvoice) onOpenInvoice(invId);
                    else onOpenInvoices();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-emerald-800 text-white rounded-md hover:bg-emerald-900"
                >
                  Open Invoice &amp; Record Next Bit
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
