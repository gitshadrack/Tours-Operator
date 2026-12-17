import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Download, FileSpreadsheet, Printer, RotateCcw } from 'lucide-react';
import {
  Booking,
  BookingStatus,
  calculateNights,
  Contact,
  CurrencyCode,
  formatMoney,
  getDefaultFxRate,
  Invoice,
  LedgerAdjustment,
  Tenant,
  TripExpense,
  Voucher,
} from '../../types';
import { exportReportTableToPdf, exportReportToCsv } from '../../utils/reportExports';
import { getBookingDate, ReportDrilldownHandlers } from './reportTypes';

interface BookingsReportProps {
  tenant: Tenant;
  bookings: Booking[];
  contacts: Contact[];
  invoices: Invoice[];
  vouchers: Voucher[];
  tripExpenses: TripExpense[];
  adjustments: LedgerAdjustment[];
  drilldown: ReportDrilldownHandlers;
}

type BookingDateField = 'travelWindow' | 'checkIn' | 'checkOut';
type BookingOpStatusFilter = 'ALL' | 'fully_paid' | 'balance_open' | 'vouchers_confirmed' | 'vouchers_pending';

export const BookingsReport: React.FC<BookingsReportProps> = ({
  tenant,
  bookings,
  contacts,
  invoices,
  vouchers,
  tripExpenses,
  adjustments,
  drilldown,
}) => {
  const [dateField, setDateField] = useState<BookingDateField>('travelWindow');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [clientFilter, setClientFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | BookingStatus>('ALL');
  const [opFilter, setOpFilter] = useState<BookingOpStatusFilter>('ALL');
  const [exportingPdf, setExportingPdf] = useState(false);

  const clientOptions = useMemo(() => contacts.filter((c) => c.type === 'client'), [contacts]);

  const rows = useMemo(() => {
    return bookings
      .map((b) => {
        const bookingDate = getBookingDate(b);
        const nights = calculateNights(b.startDate, b.endDate);
        const bInvoices = invoices.filter((i) => i.bookingId === b.id && i.status !== 'cancelled');
        const bVouchers = vouchers.filter((v) => v.bookingId === b.id);
        const activeVouchers = bVouchers.filter((v) => v.requestStatus !== 'CANCELLED');
        const bExpenses = tripExpenses.filter((e) => e.bookingId === b.id);
        const bAdjs = adjustments.filter((a) => a.bookingId === b.id);

        // Determine primary currency from invoices or client contact or tenant default
        const client = contacts.find((c) => c.id === b.clientId);
        const primaryCur: CurrencyCode =
          bInvoices[0]?.currency || client?.currency || tenant.currency;

        // Also compute amounts in tenant base currency for row margin and per-currency sums cleanly
        const billedByCur: Partial<Record<CurrencyCode, number>> = {};
        const costByCur: Partial<Record<CurrencyCode, number>> = {};

        let billedBase = 0;
        let paidBase = 0;
        for (const inv of bInvoices) {
          const fx = inv.fxRateToBase || getDefaultFxRate(inv.currency, tenant.currency);
          billedBase += inv.totalDue * fx;
          paidBase += inv.paidAmount * fx;
          billedByCur[inv.currency] = Number(((billedByCur[inv.currency] || 0) + inv.totalDue).toFixed(2));
        }

        for (const a of bAdjs) {
          const fx = a.fxRateToBase || getDefaultFxRate(a.currency, tenant.currency);
          if (a.adjustmentType === 'credit_note' || a.adjustmentType === 'refund') {
            billedBase -= a.amount * fx;
            billedByCur[a.currency] = Number(((billedByCur[a.currency] || 0) - a.amount).toFixed(2));
          } else if (a.adjustmentType === 'amendment_fee' || a.adjustmentType === 'cancellation_fee') {
            billedBase += a.amount * fx;
            billedByCur[a.currency] = Number(((billedByCur[a.currency] || 0) + a.amount).toFixed(2));
          }
        }

        let costBase = 0;
        for (const v of activeVouchers) {
          const vCur = v.supplierCurrency || tenant.currency;
          const fx = v.fxRateToBase || getDefaultFxRate(vCur, tenant.currency);
          const amt = v.supplierCost || 0;
          costBase += amt * fx;
          if (amt > 0) {
            costByCur[vCur] = Number(((costByCur[vCur] || 0) + amt).toFixed(2));
          }
        }
        for (const e of bExpenses) {
          const fx = e.fxRateToBase || getDefaultFxRate(e.currency, tenant.currency);
          costBase += e.amount * fx;
          costByCur[e.currency] = Number(((costByCur[e.currency] || 0) + e.amount).toFixed(2));
        }

        const marginBase = Number((billedBase - costBase).toFixed(2));
        const allVouchersConfirmed =
          activeVouchers.length > 0 && activeVouchers.every((v) => v.requestStatus === 'CONFIRMED');
        const hasPendingVouchers = activeVouchers.some(
          (v) => v.requestStatus === 'PENDING' || v.requestStatus === 'WAITLISTED'
        );
        const fullyPaid = bInvoices.length > 0 && billedBase > 0 && paidBase >= billedBase - 0.01;
        const balanceOpen = billedBase - paidBase > 0.01;

        return {
          b,
          bookingDate,
          nights,
          invCount: bInvoices.length,
          vchCount: bVouchers.length,
          primaryCur,
          billedByCur,
          costByCur,
          billedBase: Number(billedBase.toFixed(2)),
          costBase: Number(costBase.toFixed(2)),
          marginBase,
          allVouchersConfirmed,
          hasPendingVouchers,
          fullyPaid,
          balanceOpen,
        };
      })
      .filter((row) => {
        if (dateField === 'checkIn') {
          if (dateFrom && row.b.startDate < dateFrom) return false;
          if (dateTo && row.b.startDate > dateTo) return false;
        } else if (dateField === 'checkOut') {
          if (dateFrom && row.b.endDate < dateFrom) return false;
          if (dateTo && row.b.endDate > dateTo) return false;
        } else {
          if (dateFrom && row.b.endDate < dateFrom) return false;
          if (dateTo && row.b.startDate > dateTo) return false;
        }
        if (branchFilter !== 'ALL' && (row.b.branchCode || 'ATS') !== branchFilter) return false;
        if (clientFilter !== 'ALL' && row.b.clientId !== clientFilter) return false;
        if (statusFilter !== 'ALL' && row.b.status !== statusFilter) return false;
        if (opFilter === 'fully_paid' && !row.fullyPaid) return false;
        if (opFilter === 'balance_open' && !row.balanceOpen) return false;
        if (opFilter === 'vouchers_confirmed' && !row.allVouchersConfirmed) return false;
        if (opFilter === 'vouchers_pending' && !row.hasPendingVouchers) return false;
        return true;
      })
      .sort((a, b) => a.b.startDate.localeCompare(b.b.startDate));
  }, [bookings, invoices, vouchers, tripExpenses, adjustments, contacts, tenant.currency, dateField, dateFrom, dateTo, branchFilter, clientFilter, statusFilter, opFilter]);

  const summary = useMemo(() => {
    let totalPax = 0;
    const perCurrency = new Map<CurrencyCode, { billed: number; cost: number; margin: number }>();

    const ensure = (c: CurrencyCode) => {
      if (!perCurrency.has(c)) perCurrency.set(c, { billed: 0, cost: 0, margin: 0 });
      return perCurrency.get(c)!;
    };

    for (const r of rows) {
      totalPax += (r.b.adults || 0) + (r.b.children || 0);
      for (const [c, amt] of Object.entries(r.billedByCur) as Array<[CurrencyCode, number]>) {
        ensure(c).billed = Number((ensure(c).billed + amt).toFixed(2));
      }
      for (const [c, amt] of Object.entries(r.costByCur) as Array<[CurrencyCode, number]>) {
        ensure(c).cost = Number((ensure(c).cost + amt).toFixed(2));
      }
    }

    for (const [, val] of perCurrency.entries()) {
      val.margin = Number((val.billed - val.cost).toFixed(2));
    }

    return {
      totalBookings: rows.length,
      totalPax,
      perCurrency: Array.from(perCurrency.entries()),
    };
  }, [rows]);

  const resetFilters = () => {
    setDateField('travelWindow');
    setDateFrom('');
    setDateTo('');
    setBranchFilter('ALL');
    setClientFilter('ALL');
    setStatusFilter('ALL');
    setOpFilter('ALL');
  };

  const formatCurMap = (map: Partial<Record<CurrencyCode, number>>) => {
    const entries = (Object.entries(map) as Array<[CurrencyCode, number]>).filter(([, v]) => Math.abs(v) > 0.005);
    if (entries.length === 0) return '-';
    return entries.map(([c, v]) => formatMoney(v, c)).join(' + ');
  };

  const handleExportCsv = () => {
    const headers = [
      'Booking Ref.',
      'Booking Date',
      'Client / Agent',
      'Lead Guest (In Favour Of)',
      'Adults',
      'Children',
      'Travel Start',
      'Travel End',
      'Nights',
      'Invoices Count',
      'Vouchers Count',
      'Billed Amount',
      'Supplier / Trip Cost',
      `Gross Margin (${tenant.currency} Eq.)`,
      'Booking Status',
    ];
    const dataRows = rows.map((r) => [
      r.b.bookingRef,
      r.bookingDate,
      r.b.clientName,
      r.b.favourOf,
      r.b.adults,
      r.b.children,
      r.b.startDate,
      r.b.endDate,
      r.nights,
      r.invCount,
      r.vchCount,
      formatCurMap(r.billedByCur),
      formatCurMap(r.costByCur),
      r.marginBase.toFixed(2),
      r.b.status,
    ]);
    const summaryRows = [
      ['Total Bookings', summary.totalBookings, 'Total Pax', summary.totalPax],
      ...summary.perCurrency.map(([cur, v]) => [
        `Currency Total (${cur})`,
        `Billed: ${v.billed.toFixed(2)}`,
        `Cost: ${v.cost.toFixed(2)}`,
        `Margin: ${v.margin.toFixed(2)}`,
      ]),
    ];
    exportReportToCsv(`Bookings_Operations_Report_${new Date().toISOString().slice(0, 10)}.csv`, headers, dataRows, summaryRows);
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportReportTableToPdf({
        tenant,
        title: 'Bookings & Date Management Report',
        subtitle: 'Safari Files, Pax Counts, Travel Windows, Linked Docs & Gross Margin',
        filterSummary: `${dateField} · ${dateFrom || 'Start'} to ${dateTo || 'Now'} · Unit ${branchFilter} · Status ${statusFilter}`,
        summaryItems: [
          { label: 'Bookings', value: String(summary.totalBookings) },
          { label: 'Total Pax', value: String(summary.totalPax) },
          ...summary.perCurrency.map(([cur, v]) => ({
            label: cur,
            value: `Billed ${formatMoney(v.billed, cur)} / Cost ${formatMoney(v.cost, cur)} / Margin ${formatMoney(v.margin, cur)}`,
          })),
        ],
        columns: [
          { header: 'Booking Ref', widthWeight: 1.0 },
          { header: 'Client / Agent', widthWeight: 1.4 },
          { header: 'Lead Guest', widthWeight: 1.3 },
          { header: 'Pax', widthWeight: 0.6 },
          { header: 'Travel Dates', widthWeight: 1.4 },
          { header: 'Docs', widthWeight: 0.7 },
          { header: 'Billed', widthWeight: 1.1, align: 'right' },
          { header: 'Cost', widthWeight: 1.1, align: 'right' },
          { header: `Margin (${tenant.currency})`, widthWeight: 1.0, align: 'right' },
          { header: 'Status', widthWeight: 0.8 },
        ],
        rows: rows.map((r) => [
          r.b.bookingRef,
          r.b.clientName,
          r.b.favourOf,
          `${r.b.adults}A/${r.b.children}C`,
          `${r.b.startDate} -> ${r.b.endDate} (${r.nights}N)`,
          `${r.invCount}I / ${r.vchCount}V`,
          formatCurMap(r.billedByCur),
          formatCurMap(r.costByCur),
          r.marginBase.toFixed(2),
          r.b.status,
        ]),
        filename: `Bookings_Operations_Report_${new Date().toISOString().slice(0, 10)}.pdf`,
      });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filters */}
      <div className="no-print bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-950 font-display">Bookings &amp; Date Management Report</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Track active tour files, check-in/out windows, pax volume, linked documents, and trip margins.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 text-slate-600 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => void handleExportPdf()}
              disabled={exportingPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              {exportingPdf ? 'Exporting...' : 'Export PDF'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Date Filter Mode</label>
            <select
              value={dateField}
              onChange={(e) => setDateField(e.target.value as BookingDateField)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="travelWindow">Travel Start/End</option>
              <option value="checkIn">Check-In Date</option>
              <option value="checkOut">Check-Out Date</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">From</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">To</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Unit</label>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="ALL">All Units</option>
              {tenant.businessUnits.map((bu) => (
                <option key={bu.code} value={bu.code}>
                  {bu.code}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Client / Agent</label>
            <select
              value={clientFilter}
              onChange={(e) => setClientFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="ALL">All Clients</option>
              {clientOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Booking Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | BookingStatus)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="ALL">All Statuses</option>
              <option value="Inquiry">Inquiry</option>
              <option value="Confirmed">Confirmed</option>
              <option value="Amended">Amended</option>
              <option value="Cancelled">Cancelled</option>
              <option value="Completed">Completed</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Payment / Confirmation</label>
            <select
              value={opFilter}
              onChange={(e) => setOpFilter(e.target.value as BookingOpStatusFilter)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="ALL">All Files</option>
              <option value="fully_paid">Fully Paid</option>
              <option value="balance_open">Balance Open</option>
              <option value="vouchers_confirmed">Vouchers Confirmed</option>
              <option value="vouchers_pending">Pending Vouchers</option>
            </select>
          </div>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Total Bookings &amp; Pax</div>
          <div className="text-xl font-bold font-mono-nums text-slate-950 mt-1">
            {summary.totalBookings} Bookings · {summary.totalPax} Pax
          </div>
        </div>
        {summary.perCurrency.map(([cur, v]) => (
          <div key={cur} className="bg-white border border-slate-200 rounded-lg p-4 space-y-1">
            <div className="text-xs font-semibold text-slate-700">{cur} Operations Total</div>
            <div className="text-xs font-mono-nums text-slate-600">
              Billed {formatMoney(v.billed, cur)} · Cost {formatMoney(v.cost, cur)}
            </div>
            <div className="text-sm font-bold font-mono-nums text-emerald-800">
              Margin {formatMoney(v.margin, cur)}
            </div>
          </div>
        ))}
      </div>

      {/* Data Table */}
      <div className="print-document bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                <th className="text-left py-2.5 px-3">Booking Ref.</th>
                <th className="text-left py-2.5 px-3">Booked Date</th>
                <th className="text-left py-2.5 px-3">Client / Agent</th>
                <th className="text-left py-2.5 px-3">Lead Guest (Favour Of)</th>
                <th className="text-left py-2.5 px-3">Pax</th>
                <th className="text-left py-2.5 px-3">Travel Dates / Nts</th>
                <th className="text-left py-2.5 px-3">Linked Docs</th>
                <th className="text-right py-2.5 px-3">Billed</th>
                <th className="text-right py-2.5 px-3">Supplier / Trip Cost</th>
                <th className="text-right py-2.5 px-3">Gross Margin ({tenant.currency})</th>
                <th className="text-left py-2.5 px-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-sm text-slate-500">
                    No bookings match the selected filters.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.b.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => drilldown.onOpenBooking(r.b.id)}
                        className="inline-flex items-center gap-1 font-mono-nums font-semibold text-emerald-800 hover:underline"
                      >
                        {r.b.bookingRef}
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </td>
                    <td className="py-2.5 px-3 font-mono-nums text-slate-600 whitespace-nowrap">{r.bookingDate || '-'}</td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">
                      {r.b.clientId ? (
                        <button
                          type="button"
                          onClick={() => drilldown.onOpenStatement(r.b.clientId, r.primaryCur)}
                          className="text-left hover:text-emerald-800 hover:underline"
                        >
                          {r.b.clientName}
                        </button>
                      ) : (
                        r.b.clientName
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">{r.b.favourOf}</td>
                    <td className="py-2.5 px-3 font-mono-nums text-slate-700 whitespace-nowrap">
                      {r.b.adults}A / {r.b.children}C
                    </td>
                    <td className="py-2.5 px-3 font-mono-nums text-slate-600 whitespace-nowrap">
                      {r.b.startDate} to {r.b.endDate} ({r.nights}N)
                    </td>
                    <td className="py-2.5 px-3 font-mono-nums text-slate-600 whitespace-nowrap">
                      {r.invCount} Inv · {r.vchCount} Vch
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-nums text-slate-900 whitespace-nowrap">
                      {formatCurMap(r.billedByCur)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-nums text-slate-700 whitespace-nowrap">
                      {formatCurMap(r.costByCur)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono-nums font-semibold whitespace-nowrap ${
                        r.marginBase >= 0 ? 'text-emerald-800' : 'text-rose-700'
                      }`}
                    >
                      {formatMoney(r.marginBase, tenant.currency)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-medium text-slate-800">{r.b.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
