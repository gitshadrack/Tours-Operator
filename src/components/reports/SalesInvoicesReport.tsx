import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Download, FileSpreadsheet, Printer, RotateCcw } from 'lucide-react';
import {
  Booking,
  computeEffectiveStatus,
  Contact,
  CurrencyCode,
  formatMoney,
  Invoice,
  InvoiceStatus,
  Tenant,
} from '../../types';
import { exportReportTableToPdf, exportReportToCsv } from '../../utils/reportExports';
import { ReportDrilldownHandlers } from './reportTypes';

interface SalesInvoicesReportProps {
  tenant: Tenant;
  invoices: Invoice[];
  contacts: Contact[];
  bookings: Booking[];
  drilldown: ReportDrilldownHandlers;
}

export const SalesInvoicesReport: React.FC<SalesInvoicesReportProps> = ({
  tenant,
  invoices,
  contacts,
  bookings,
  drilldown,
}) => {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [clientFilter, setClientFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | InvoiceStatus>('ALL');
  const [currencyFilter, setCurrencyFilter] = useState<'ALL' | CurrencyCode>('ALL');
  const [bookingRefSearch, setBookingRefSearch] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);

  const clientOptions = useMemo(() => contacts.filter((c) => c.type === 'client'), [contacts]);

  const bookingMap = useMemo(() => {
    const map = new Map<string, Booking>();
    for (const b of bookings) map.set(b.id, b);
    return map;
  }, [bookings]);

  const rows = useMemo(() => {
    return invoices
      .map((inv) => {
        const effStatus = computeEffectiveStatus(inv);
        const linkedBooking = inv.bookingId ? bookingMap.get(inv.bookingId) : undefined;
        const subtotal = inv.lineItems.length > 0
          ? inv.lineItems.reduce((s, li) => s + (Number(li.amount) || 0), 0)
          : inv.totalDue;
        const tax = Math.max(0, Number((inv.totalDue - subtotal).toFixed(2)));
        const balanceDue = inv.status === 'cancelled' ? 0 : Math.max(0, Number((inv.totalDue - inv.paidAmount).toFixed(2)));
        return {
          inv,
          effStatus,
          bookingRef: linkedBooking?.bookingRef || '-',
          subtotal: Number(subtotal.toFixed(2)),
          tax,
          balanceDue,
        };
      })
      .filter(({ inv, effStatus, bookingRef }) => {
        if (dateFrom && inv.issueDate < dateFrom) return false;
        if (dateTo && inv.issueDate > dateTo) return false;
        if (branchFilter !== 'ALL' && (inv.branchCode || 'ATS') !== branchFilter) return false;
        if (clientFilter !== 'ALL') {
          const target = clientOptions.find((c) => c.id === clientFilter);
          const matchesId = inv.clientId === clientFilter;
          const matchesEmail = target?.email && inv.customerEmail.toLowerCase() === target.email.toLowerCase();
          if (!matchesId && !matchesEmail) return false;
        }
        if (statusFilter !== 'ALL' && effStatus !== statusFilter) return false;
        if (currencyFilter !== 'ALL' && inv.currency !== currencyFilter) return false;
        if (bookingRefSearch.trim()) {
          const q = bookingRefSearch.trim().toLowerCase();
          const hit =
            bookingRef.toLowerCase().includes(q) ||
            inv.invoiceNo.toLowerCase().includes(q) ||
            inv.lpoNo.toLowerCase().includes(q) ||
            inv.customerName.toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => b.inv.issueDate.localeCompare(a.inv.issueDate));
  }, [invoices, bookingMap, dateFrom, dateTo, branchFilter, clientFilter, clientOptions, statusFilter, currencyFilter, bookingRefSearch]);

  // Separate totals strictly per currency (excluding cancelled invoices from monetary sums)
  const totalsByCurrency = useMemo(() => {
    const map = new Map<CurrencyCode, { invoiced: number; collected: number; balance: number; count: number }>();
    for (const r of rows) {
      const cur = r.inv.currency || tenant.currency;
      const entry = map.get(cur) || { invoiced: 0, collected: 0, balance: 0, count: 0 };
      entry.count += 1;
      if (r.effStatus !== 'cancelled') {
        entry.invoiced = Number((entry.invoiced + r.inv.totalDue).toFixed(2));
        entry.collected = Number((entry.collected + r.inv.paidAmount).toFixed(2));
        entry.balance = Number((entry.balance + r.balanceDue).toFixed(2));
      }
      map.set(cur, entry);
    }
    return Array.from(map.entries());
  }, [rows, tenant.currency]);

  const resetFilters = () => {
    setDateFrom('');
    setDateTo('');
    setBranchFilter('ALL');
    setClientFilter('ALL');
    setStatusFilter('ALL');
    setCurrencyFilter('ALL');
    setBookingRefSearch('');
  };

  const statusLabel = (st: InvoiceStatus) => {
    if (st === 'pending') return 'Due';
    return st.charAt(0).toUpperCase() + st.slice(1);
  };

  const filterSummary = [
    dateFrom || dateTo ? `Dates: ${dateFrom || 'Start'} to ${dateTo || 'Now'}` : 'All Dates',
    `Unit: ${branchFilter}`,
    `Currency: ${currencyFilter}`,
    `Status: ${statusFilter === 'ALL' ? 'All' : statusLabel(statusFilter)}`,
  ].join(' · ');

  const handleExportCsv = () => {
    const headers = [
      'Invoice Date',
      'Invoice No.',
      'Type',
      'Unit',
      'LPO No.',
      'Booking Ref.',
      'Client / Agent',
      'Service Rendered Summary',
      'Currency',
      'Subtotal',
      'Tax',
      'Total Billed',
      'Amount Paid / Advance',
      'Balance Due',
      'Payment Status',
    ];
    const dataRows = rows.map((r) => [
      r.inv.issueDate,
      r.inv.invoiceNo,
      r.inv.invoiceType || 'Advance',
      r.inv.branchCode || 'ATS',
      r.inv.lpoNo || '-',
      r.bookingRef,
      r.inv.customerName,
      r.inv.serviceRenderedSummary,
      r.inv.currency,
      r.subtotal.toFixed(2),
      r.tax.toFixed(2),
      r.inv.totalDue.toFixed(2),
      r.inv.paidAmount.toFixed(2),
      r.balanceDue.toFixed(2),
      statusLabel(r.effStatus),
    ]);
    const summaryRows = totalsByCurrency.map(([cur, t]) => [
      `TOTAL (${cur})`,
      `${t.count} Invoices`,
      '',
      '',
      '',
      '',
      '',
      '',
      cur,
      '',
      '',
      t.invoiced.toFixed(2),
      t.collected.toFixed(2),
      t.balance.toFixed(2),
      '',
    ]);
    exportReportToCsv(`Sales_Advance_Invoices_Report_${new Date().toISOString().slice(0, 10)}.csv`, headers, dataRows, summaryRows);
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportReportTableToPdf({
        tenant,
        title: 'Sales & Advance Invoices Report',
        subtitle: 'Client Billing, Advance Receipts & Open Receivables by Currency',
        filterSummary,
        summaryItems: totalsByCurrency.map(([cur, t]) => ({
          label: `${cur} (${t.count})`,
          value: `Billed ${formatMoney(t.invoiced, cur)} / Paid ${formatMoney(t.collected, cur)} / Due ${formatMoney(t.balance, cur)}`,
        })),
        columns: [
          { header: 'Date', widthWeight: 0.9 },
          { header: 'Invoice No.', widthWeight: 1.0 },
          { header: 'LPO', widthWeight: 0.8 },
          { header: 'Booking', widthWeight: 0.9 },
          { header: 'Client / Agent', widthWeight: 1.6 },
          { header: 'Service Summary', widthWeight: 2.1 },
          { header: 'Cur', widthWeight: 0.5 },
          { header: 'Billed', widthWeight: 1.0, align: 'right' },
          { header: 'Paid', widthWeight: 1.0, align: 'right' },
          { header: 'Balance', widthWeight: 1.0, align: 'right' },
          { header: 'Status', widthWeight: 0.8 },
        ],
        rows: rows.map((r) => [
          r.inv.issueDate,
          r.inv.invoiceNo,
          r.inv.lpoNo || '-',
          r.bookingRef,
          r.inv.customerName,
          r.inv.serviceRenderedSummary.slice(0, 50),
          r.inv.currency,
          r.inv.totalDue.toFixed(2),
          r.inv.paidAmount.toFixed(2),
          r.balanceDue.toFixed(2),
          statusLabel(r.effStatus),
        ]),
        filename: `Sales_Invoices_Report_${new Date().toISOString().slice(0, 10)}.pdf`,
      });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filter Bar */}
      <div className="no-print bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-950 font-display">Sales &amp; Advance Invoices Report</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tenant-isolated invoice register with LPO numbers, advance receipts, and per-currency balances.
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
            <label className="block text-[11px] font-medium text-slate-600 mb-1">From Date</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">To Date</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Unit / Branch</label>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="ALL">All Units</option>
              {tenant.businessUnits.map((bu) => (
                <option key={bu.code} value={bu.code}>
                  {bu.code} — {bu.name}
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
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Invoice Status</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | InvoiceStatus)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="ALL">All Statuses</option>
              <option value="paid">Paid</option>
              <option value="partial">Partial</option>
              <option value="pending">Due</option>
              <option value="overdue">Overdue</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Currency</label>
            <select
              value={currencyFilter}
              onChange={(e) => setCurrencyFilter(e.target.value as 'ALL' | CurrencyCode)}
              className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md bg-white"
            >
              <option value="ALL">All Currencies</option>
              <option value="USD">USD</option>
              <option value="KES">KES</option>
              <option value="EUR">EUR</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Booking Ref / Search</label>
            <input
              type="text"
              value={bookingRefSearch}
              onChange={(e) => setBookingRefSearch(e.target.value)}
              placeholder="BK-1042, INV-2090..."
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
            />
          </div>
        </div>
      </div>

      {/* Per-Currency Summary Totals (never mixed!) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {totalsByCurrency.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-4 text-xs text-slate-500">
            No matching invoices for the active filters.
          </div>
        ) : (
          totalsByCurrency.map(([cur, t]) => (
            <div key={cur} className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-semibold text-slate-800">{cur} Summary</span>
                <span className="font-mono-nums">{t.count} invoices</span>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div>
                  <div className="text-[11px] text-slate-500">Total Invoiced</div>
                  <div className="text-sm font-bold font-mono-nums text-slate-950">
                    {formatMoney(t.invoiced, cur)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Total Collected</div>
                  <div className="text-sm font-bold font-mono-nums text-emerald-800">
                    {formatMoney(t.collected, cur)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Balance Due</div>
                  <div className="text-sm font-bold font-mono-nums text-rose-700">
                    {formatMoney(t.balance, cur)}
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Report Table */}
      <div className="print-document bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="hidden print:block px-5 py-4 border-b border-slate-200">
          <div className="text-lg font-bold text-slate-950">{tenant.name} — Sales &amp; Advance Invoices Report</div>
          <div className="text-xs text-slate-500">{filterSummary}</div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                <th className="text-left py-2.5 px-3">Date</th>
                <th className="text-left py-2.5 px-3">Invoice No.</th>
                <th className="text-left py-2.5 px-3">LPO No.</th>
                <th className="text-left py-2.5 px-3">Booking Ref.</th>
                <th className="text-left py-2.5 px-3">Client / Agent</th>
                <th className="text-left py-2.5 px-3">Service Rendered</th>
                <th className="text-left py-2.5 px-3">Cur</th>
                <th className="text-right py-2.5 px-3">Subtotal / Tax</th>
                <th className="text-right py-2.5 px-3">Total Billed</th>
                <th className="text-right py-2.5 px-3">Paid / Advance</th>
                <th className="text-right py-2.5 px-3">Balance Due</th>
                <th className="text-left py-2.5 px-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-10 text-center text-sm text-slate-500">
                    No invoices match the selected filters.
                  </td>
                </tr>
              ) : (
                rows.map(({ inv, effStatus, bookingRef, subtotal, tax, balanceDue }) => (
                  <tr key={inv.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono-nums text-slate-600 whitespace-nowrap">{inv.issueDate}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => drilldown.onOpenInvoice(inv.id)}
                        className="inline-flex items-center gap-1 font-mono-nums font-semibold text-emerald-800 hover:underline"
                      >
                        {inv.invoiceNo}
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                      <div className="text-[10px] text-slate-400">
                        {inv.invoiceType || 'Advance'} · {inv.branchCode || 'ATS'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono-nums text-slate-600 whitespace-nowrap">{inv.lpoNo || '-'}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {inv.bookingId && bookingRef !== '-' ? (
                        <button
                          type="button"
                          onClick={() => drilldown.onOpenBooking(inv.bookingId)}
                          className="font-mono-nums text-slate-700 hover:text-emerald-800 hover:underline"
                        >
                          {bookingRef}
                        </button>
                      ) : (
                        <span className="font-mono-nums text-slate-400">-</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-900 font-medium">
                      {inv.clientId ? (
                        <button
                          type="button"
                          onClick={() => drilldown.onOpenStatement(inv.clientId, inv.currency)}
                          className="text-left hover:text-emerald-800 hover:underline"
                        >
                          {inv.customerName}
                        </button>
                      ) : (
                        inv.customerName
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 max-w-[220px] truncate" title={inv.serviceRenderedSummary}>
                      {inv.serviceRenderedSummary || '-'}
                    </td>
                    <td className="py-2.5 px-3 font-mono-nums text-slate-700">{inv.currency}</td>
                    <td className="py-2.5 px-3 text-right font-mono-nums text-slate-600 whitespace-nowrap">
                      <div>{subtotal.toFixed(2)}</div>
                      <div className="text-[10px] text-slate-400">Tax {tax.toFixed(2)}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-nums font-semibold text-slate-900 whitespace-nowrap">
                      {formatMoney(inv.totalDue, inv.currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-nums text-emerald-800 whitespace-nowrap">
                      {formatMoney(inv.paidAmount, inv.currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-nums font-semibold text-slate-950 whitespace-nowrap">
                      {formatMoney(balanceDue, inv.currency)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          effStatus === 'paid'
                            ? 'text-emerald-800'
                            : effStatus === 'overdue'
                              ? 'text-rose-700'
                              : effStatus === 'cancelled'
                                ? 'text-slate-400 line-through'
                                : 'text-amber-700'
                        }`}
                      >
                        {statusLabel(effStatus)}
                      </span>
                    </td>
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
