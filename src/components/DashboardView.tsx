import React, { useMemo } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  Mail,
} from 'lucide-react';
import {
  Booking,
  computeEffectiveStatus,
  CurrencyCode,
  formatMoney,
  getDefaultFxRate,
  Invoice,
  LedgerAdjustment,
  Payment,
  Tenant,
  TripExpense,
  Voucher,
} from '../types';
import { exportInvoiceToPdf } from '../utils/pdfExport';
import { ReportId } from './reports/reportTypes';

interface DashboardViewProps {
  tenant: Tenant;
  invoices: Invoice[];
  vouchers: Voucher[];
  bookings: Booking[];
  payments: Payment[];
  tripExpenses?: TripExpense[];
  adjustments?: LedgerAdjustment[];
  onOpenInvoices: () => void;
  onOpenVouchers: () => void;
  onOpenBookings?: () => void;
  onOpenStatements?: () => void;
  onOpenReports?: (reportId?: ReportId) => void;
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
  onOpenInvoices,
  onOpenVouchers,
  onOpenBookings,
  onOpenStatements,
  onOpenReports,
  onOpenOverdue,
  onOpenPortalPreview,
}) => {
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
    const totals: Record<string, number> = {
      card: 0,
      mpesa: 0,
      bank_transfer: 0,
      cash: 0,
    };
    for (const p of payments) {
      const fx = p.fxRateToBase || getDefaultFxRate(p.currency || tenant.currency, tenant.currency);
      totals[p.method] = (totals[p.method] || 0) + p.amount * fx;
    }
    const maxVal = Math.max(1, ...Object.values(totals));
    return [
      { key: 'card', label: 'Card (Visa / MC)', amount: totals.card, pct: (totals.card / maxVal) * 100 },
      { key: 'mpesa', label: 'M-Pesa Mobile', amount: totals.mpesa, pct: (totals.mpesa / maxVal) * 100 },
      { key: 'bank_transfer', label: 'Bank EFT / Wire', amount: totals.bank_transfer, pct: (totals.bank_transfer / maxVal) * 100 },
      { key: 'cash', label: 'Direct Cash', amount: totals.cash, pct: (totals.cash / maxVal) * 100 },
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

  const recentInvoices = useMemo(() => invoices.slice(0, 6), [invoices]);

  const openCurrencyTags = Object.entries(stats.openByCurrency).filter(([, val]) => (val || 0) > 0);

  return (
    <div className="space-y-6">
      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between">
            <div className="text-xs font-medium text-slate-500">Portfolio Trip Margin ({tenant.currency})</div>
            {onOpenReports && (
              <button
                type="button"
                onClick={() => onOpenReports('expenses_pnl')}
                className="text-[11px] font-medium text-emerald-800 hover:underline"
              >
                Trip P&amp;L
              </button>
            )}
          </div>
          <div className="text-2xl font-bold font-mono-nums text-slate-950 mt-1.5">
            {formatMoney(stats.grossMarginBase, tenant.currency)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {stats.grossMarginPct}% gross margin · Costs {formatMoney(stats.totalCostsBase, tenant.currency)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Collected Revenue ({tenant.currency} Eq.)</div>
          <div className="text-2xl font-bold font-mono-nums text-emerald-800 mt-1.5">
            {formatMoney(stats.totalCollectedBase, tenant.currency)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {stats.collectionRate}% collected · {payments.length} settlements
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-slate-500">Open Receivables by Currency</div>
          <div className="text-2xl font-bold font-mono-nums text-slate-900 mt-1.5">
            {formatMoney(stats.outstandingBase, tenant.currency)}
          </div>
          <div className="text-[11px] font-mono-nums text-slate-500 mt-1 truncate">
            {openCurrencyTags.length > 0
              ? openCurrencyTags.map(([c, v]) => formatMoney(v || 0, c as CurrencyCode)).join(' · ')
              : `${stats.pendingCount} open · ${vouchers.length} vouchers`}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="text-xs font-medium text-rose-700">Overdue Alerts ({tenant.currency} Eq.)</div>
          <div className="text-2xl font-bold font-mono-nums text-rose-700 mt-1.5">
            {formatMoney(stats.overdueBalanceBase, tenant.currency)}
          </div>
          <div className="flex items-center justify-between mt-1">
            <span className="text-xs text-slate-500">{stats.overdueCount} overdue invoices</span>
            {stats.overdueCount > 0 && (
              <button
                type="button"
                onClick={onOpenOverdue}
                className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 hover:underline"
              >
                Remind
                <ArrowUpRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Operations Radar Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">Upcoming Arrivals &amp; Dispatch Queue</h3>
            {onOpenBookings && (
              <button
                type="button"
                onClick={onOpenBookings}
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:underline"
              >
                <CalendarDays className="w-3.5 h-3.5" />
                Bookings &amp; Dates
              </button>
            )}
          </div>
          {upcomingArrivals.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500">
              No upcoming departures scheduled. Open Bookings &amp; Dates to add a tour file.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {upcomingArrivals.map((b) => (
                <div key={b.id} className="py-2.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {b.favourOf}{' '}
                      <span className="font-mono-nums text-slate-500 font-normal">({b.bookingRef})</span>
                    </div>
                    <div className="text-slate-500">
                      {b.clientName} · {b.dispatch?.driverName ? `Driver: ${b.dispatch.driverName}` : 'Dispatch Unassigned'}
                    </div>
                  </div>
                  <div className="text-right font-mono-nums whitespace-nowrap">
                    <div className="font-medium text-emerald-800">IN {b.startDate}</div>
                    <div className="text-slate-400">OUT {b.endDate}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">Pending &amp; Waitlisted Supplier Vouchers</h3>
            <div className="flex items-center gap-3">
              {onOpenStatements && (
                <button
                  type="button"
                  onClick={onOpenStatements}
                  className="text-xs font-medium text-slate-600 hover:underline"
                >
                  Aged AR / AP
                </button>
              )}
              <button
                type="button"
                onClick={onOpenVouchers}
                className="text-xs font-medium text-emerald-800 hover:underline"
              >
                All Vouchers
              </button>
            </div>
          </div>
          {pendingConfirmations.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500">
              All supplier hotel vouchers are currently confirmed or settled.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {pendingConfirmations.map((v) => (
                <div key={v.id} className="py-2.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="font-semibold text-slate-900">
                      #{v.voucherNo} · {v.toRecipient.split('\n')[0]}
                    </div>
                    <div className="text-slate-500">
                      {v.favourOf} · Check-in {v.dateRequiredIn || '-'}
                    </div>
                  </div>
                  <div className="text-right whitespace-nowrap">
                    <div className="font-medium text-amber-700">{v.requestStatus}</div>
                    <div className="font-mono-nums text-[11px] text-slate-400">
                      {v.followUpDate ? `Follow-up ${v.followUpDate}` : 'Needs follow-up'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Payment Channels Breakdown */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">Settlement Channels ({tenant.currency} Eq.)</h3>
            <span className="text-xs font-mono-nums text-slate-500">{payments.length} txns</span>
          </div>
          <div className="space-y-4">
            {methodBreakdown.map((ch) => (
              <div key={ch.key} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">{ch.label}</span>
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
              </div>
            ))}
          </div>
        </div>

        {/* Recent Payments & Quick Links */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">Recent Customer Settlements</h3>
            <div className="flex items-center gap-3">
              {onOpenReports && (
                <button
                  type="button"
                  onClick={() => onOpenReports('payment_reconciliation')}
                  className="text-xs font-medium text-slate-600 hover:underline"
                >
                  Reconciliation Report
                </button>
              )}
              <button
                type="button"
                onClick={onOpenInvoices}
                className="text-xs font-medium text-emerald-800 hover:underline"
              >
                All Invoices
              </button>
              <button
                type="button"
                onClick={onOpenVouchers}
                className="text-xs font-medium text-slate-600 hover:underline"
              >
                All Vouchers
              </button>
            </div>
          </div>

          {payments.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              No online or offline payments recorded yet. Share a client portal link or record a payment on an invoice.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="text-slate-500 border-b border-slate-200">
                    <th className="text-left py-2">Receipt / Ref</th>
                    <th className="text-left py-2">Invoice</th>
                    <th className="text-left py-2">Client</th>
                    <th className="text-left py-2">Method</th>
                    <th className="text-right py-2">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.slice(0, 6).map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 font-mono-nums font-medium text-slate-900">
                        {p.receiptNo || p.reference}
                      </td>
                      <td className="py-2.5 font-mono-nums text-slate-600">{p.invoiceNo}</td>
                      <td className="py-2.5 text-slate-800">{p.customerName}</td>
                      <td className="py-2.5 uppercase text-slate-500">{p.method.replace('_', ' ')}</td>
                      <td className="py-2.5 text-right font-mono-nums font-semibold text-emerald-800">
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
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Active Invoice &amp; Payment Tracker</h3>
          <button
            type="button"
            onClick={onOpenOverdue}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-950"
          >
            <Mail className="w-3.5 h-3.5" />
            Overdue Automation Console
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50/70 border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="text-left py-2.5 px-4">Invoice</th>
                <th className="text-left py-2.5 px-4">Client</th>
                <th className="text-left py-2.5 px-4">Due Date</th>
                <th className="text-right py-2.5 px-4">Total</th>
                <th className="text-right py-2.5 px-4">Balance</th>
                <th className="text-left py-2.5 px-4">Status</th>
                <th className="text-right py-2.5 px-4">Quick Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {recentInvoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-sm text-slate-500">
                    No invoices issued yet. Head to Invoices to create your first Advance or Proforma Invoice.
                  </td>
                </tr>
              ) : (
                recentInvoices.map((inv) => {
                  const st = computeEffectiveStatus(inv);
                  const bal = Math.max(0, inv.totalDue - inv.paidAmount);
                  return (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono-nums font-medium text-slate-900">{inv.invoiceNo}</td>
                      <td className="py-2.5 px-4 text-slate-800">{inv.customerName}</td>
                      <td className="py-2.5 px-4 font-mono-nums text-xs text-slate-600">{inv.dueDate}</td>
                      <td className="py-2.5 px-4 text-right font-mono-nums text-slate-700">
                        {formatMoney(inv.totalDue, inv.currency)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-nums font-semibold text-slate-900">
                        {formatMoney(bal, inv.currency)}
                      </td>
                      <td className="py-2.5 px-4 text-xs">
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
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void exportInvoiceToPdf(inv)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                          >
                            <Download className="w-3.5 h-3.5" />
                            PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenPortalPreview(inv)}
                            className="text-xs font-medium text-emerald-800 hover:underline"
                          >
                            Client Portal
                          </button>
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
    </div>
  );
};
