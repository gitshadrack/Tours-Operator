import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Download, FileSpreadsheet, Printer, RotateCcw } from 'lucide-react';
import {
  Booking,
  BookingStatus,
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
import { ReportDrilldownHandlers } from './reportTypes';

interface ExpensesProfitabilityReportProps {
  tenant: Tenant;
  bookings: Booking[];
  contacts: Contact[];
  invoices: Invoice[];
  vouchers: Voucher[];
  tripExpenses: TripExpense[];
  adjustments: LedgerAdjustment[];
  drilldown: ReportDrilldownHandlers;
}

type ExpenseReportTab = 'expenses' | 'pnl';
type ExpenseDateMode = 'expenseDate' | 'travelDate';

interface ExpenseLedgerLine {
  id: string;
  expenseDate: string;
  travelDate: string;
  reference: string;
  bookingId: string;
  bookingRef: string;
  branchCode: string;
  category: string;
  supplierId: string;
  supplierName: string;
  description: string;
  paymentMethodOrStatus: string;
  currency: CurrencyCode;
  amount: number;
  marginImpactPct: string;
  sourceType: 'expense' | 'voucher';
  sourceId: string;
}

export const ExpensesProfitabilityReport: React.FC<ExpensesProfitabilityReportProps> = ({
  tenant,
  bookings,
  contacts,
  invoices,
  vouchers,
  tripExpenses,
  adjustments,
  drilldown,
}) => {
  const [subTab, setSubTab] = useState<ExpenseReportTab>('expenses');
  const [dateMode, setDateMode] = useState<ExpenseDateMode>('expenseDate');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [supplierFilter, setSupplierFilter] = useState('ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [currencyFilter, setCurrencyFilter] = useState<'ALL' | CurrencyCode>('ALL');
  const [bookingSearch, setBookingSearch] = useState('');
  const [pnlClientFilter, setPnlClientFilter] = useState('ALL');
  const [pnlStatusFilter, setPnlStatusFilter] = useState<'ALL' | BookingStatus>('ALL');
  const [exportingPdf, setExportingPdf] = useState(false);

  const supplierOptions = useMemo(() => contacts.filter((c) => c.type === 'supplier'), [contacts]);
  const clientOptions = useMemo(() => contacts.filter((c) => c.type === 'client'), [contacts]);

  const bookingMap = useMemo(() => {
    const map = new Map<string, Booking>();
    for (const b of bookings) map.set(b.id, b);
    return map;
  }, [bookings]);

  const bookingRevenueByIdBase = useMemo(() => {
    const map = new Map<string, number>();
    for (const inv of invoices) {
      if (!inv.bookingId || inv.status === 'cancelled') continue;
      const fx = inv.fxRateToBase || getDefaultFxRate(inv.currency, tenant.currency);
      map.set(inv.bookingId, (map.get(inv.bookingId) || 0) + inv.totalDue * fx);
    }
    return map;
  }, [invoices, tenant.currency]);

  // Unified Expense Lines: direct TripExpenses + active Voucher supplier commitments
  const expenseLines = useMemo(() => {
    const lines: ExpenseLedgerLine[] = [];

    for (const exp of tripExpenses) {
      const bk = exp.bookingId ? bookingMap.get(exp.bookingId) : undefined;
      const revBase = exp.bookingId ? bookingRevenueByIdBase.get(exp.bookingId) || 0 : 0;
      const expBase = exp.amount * (exp.fxRateToBase || getDefaultFxRate(exp.currency, tenant.currency));
      const impact = revBase > 0 ? `-${((expBase / revBase) * 100).toFixed(1)}% rev` : 'Direct Cost';

      lines.push({
        id: `exp-${exp.id}`,
        expenseDate: exp.expenseDate,
        travelDate: bk?.startDate || exp.expenseDate,
        reference: exp.reference || '-',
        bookingId: exp.bookingId,
        bookingRef: exp.bookingRef || bk?.bookingRef || '-',
        branchCode: bk?.branchCode || 'ATS',
        category: exp.category,
        supplierId: exp.supplierId,
        supplierName: exp.supplierName || 'Direct Payee',
        description: exp.description,
        paymentMethodOrStatus: exp.paymentStatus === 'paid' ? 'Paid (Direct)' : 'Unpaid / Accrued',
        currency: exp.currency,
        amount: exp.amount,
        marginImpactPct: impact,
        sourceType: 'expense',
        sourceId: exp.id,
      });
    }

    for (const v of vouchers) {
      if (v.requestStatus === 'CANCELLED' || !(v.supplierCost && v.supplierCost > 0)) continue;
      const bk = v.bookingId ? bookingMap.get(v.bookingId) : undefined;
      const sup = supplierOptions.find((s) => s.id === v.supplierId);
      const cur: CurrencyCode = v.supplierCurrency || sup?.currency || tenant.currency;
      const fx = v.fxRateToBase || getDefaultFxRate(cur, tenant.currency);
      const revBase = v.bookingId ? bookingRevenueByIdBase.get(v.bookingId) || 0 : 0;
      const costBase = v.supplierCost * fx;
      const impact = revBase > 0 ? `-${((costBase / revBase) * 100).toFixed(1)}% rev` : 'Hotel Voucher';

      lines.push({
        id: `vch-${v.id}`,
        expenseDate: v.confirmationDate || v.dateRequiredIn || '-',
        travelDate: v.dateRequiredIn || bk?.startDate || '-',
        reference: `VCH-${v.voucherNo}`,
        bookingId: v.bookingId,
        bookingRef: bk?.bookingRef || v.ats || '-',
        branchCode: v.branchCode || v.unit || 'ATS',
        category: 'Accommodation / Vouchers',
        supplierId: v.supplierId,
        supplierName: sup?.name || v.toRecipient.split('\n')[0] || '-',
        description: `${v.favourOf} (${v.nights || 0}N · ${v.mealPlan})`,
        paymentMethodOrStatus:
          (v.supplierPaidAmount || 0) >= v.supplierCost
            ? 'Paid (Supplier Settled)'
            : (v.supplierPaidAmount || 0) > 0
              ? 'Partial Paid'
              : 'Payable',
        currency: cur,
        amount: v.supplierCost,
        marginImpactPct: impact,
        sourceType: 'voucher',
        sourceId: v.id,
      });
    }

    return lines
      .filter((ln) => {
        const d = dateMode === 'expenseDate' ? ln.expenseDate : ln.travelDate;
        if (dateFrom && (!d || d < dateFrom)) return false;
        if (dateTo && (!d || d > dateTo)) return false;
        if (categoryFilter !== 'ALL' && ln.category !== categoryFilter) return false;
        if (supplierFilter !== 'ALL' && ln.supplierId !== supplierFilter) return false;
        if (branchFilter !== 'ALL' && ln.branchCode !== branchFilter) return false;
        if (currencyFilter !== 'ALL' && ln.currency !== currencyFilter) return false;
        if (bookingSearch.trim()) {
          const q = bookingSearch.trim().toLowerCase();
          const hit =
            ln.bookingRef.toLowerCase().includes(q) ||
            ln.reference.toLowerCase().includes(q) ||
            ln.description.toLowerCase().includes(q) ||
            ln.supplierName.toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate));
  }, [tripExpenses, vouchers, bookingMap, bookingRevenueByIdBase, supplierOptions, tenant.currency, dateMode, dateFrom, dateTo, categoryFilter, supplierFilter, branchFilter, currencyFilter, bookingSearch]);

  const expenseTotalsByCurrency = useMemo(() => {
    const map = new Map<CurrencyCode, number>();
    for (const ln of expenseLines) {
      map.set(ln.currency, Number(((map.get(ln.currency) || 0) + ln.amount).toFixed(2)));
    }
    return Array.from(map.entries());
  }, [expenseLines]);

  // Booking Profit & Loss rows
  const pnlRows = useMemo(() => {
    return bookings
      .map((b) => {
        const bInvoices = invoices.filter((i) => i.bookingId === b.id && i.status !== 'cancelled');
        const bVouchers = vouchers.filter((v) => v.bookingId === b.id && v.requestStatus !== 'CANCELLED');
        const bExpenses = tripExpenses.filter((e) => e.bookingId === b.id);
        const bAdjs = adjustments.filter((a) => a.bookingId === b.id);

        let billedBase = 0;
        for (const inv of bInvoices) {
          billedBase += inv.totalDue * (inv.fxRateToBase || getDefaultFxRate(inv.currency, tenant.currency));
        }

        let costBase = 0;
        for (const v of bVouchers) {
          const cur = v.supplierCurrency || tenant.currency;
          costBase += (v.supplierCost || 0) * (v.fxRateToBase || getDefaultFxRate(cur, tenant.currency));
        }
        for (const e of bExpenses) {
          costBase += e.amount * (e.fxRateToBase || getDefaultFxRate(e.currency, tenant.currency));
        }

        let adjNetBase = 0;
        for (const a of bAdjs) {
          const val = a.amount * (a.fxRateToBase || getDefaultFxRate(a.currency, tenant.currency));
          if (a.adjustmentType === 'credit_note' || a.adjustmentType === 'refund') adjNetBase -= val;
          else if (a.adjustmentType === 'amendment_fee' || a.adjustmentType === 'cancellation_fee') adjNetBase += val;
        }
        adjNetBase -= b.refundAmount || 0;
        adjNetBase += b.cancellationFee || 0;

        const netProfit = Number((billedBase + adjNetBase - costBase).toFixed(2));
        const netRev = billedBase + adjNetBase;
        const marginPct = netRev > 0 ? Number(((netProfit / netRev) * 100).toFixed(1)) : 0;

        return {
          b,
          billedBase: Number(billedBase.toFixed(2)),
          costBase: Number(costBase.toFixed(2)),
          adjNetBase: Number(adjNetBase.toFixed(2)),
          netProfit,
          marginPct,
        };
      })
      .filter((r) => {
        if (dateFrom && r.b.endDate < dateFrom) return false;
        if (dateTo && r.b.startDate > dateTo) return false;
        if (branchFilter !== 'ALL' && (r.b.branchCode || 'ATS') !== branchFilter) return false;
        if (pnlClientFilter !== 'ALL' && r.b.clientId !== pnlClientFilter) return false;
        if (pnlStatusFilter !== 'ALL' && r.b.status !== pnlStatusFilter) return false;
        if (bookingSearch.trim()) {
          const q = bookingSearch.trim().toLowerCase();
          if (
            !r.b.bookingRef.toLowerCase().includes(q) &&
            !r.b.favourOf.toLowerCase().includes(q) &&
            !r.b.clientName.toLowerCase().includes(q)
          ) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => b.netProfit - a.netProfit);
  }, [bookings, invoices, vouchers, tripExpenses, adjustments, tenant.currency, dateFrom, dateTo, branchFilter, pnlClientFilter, pnlStatusFilter, bookingSearch]);

  const pnlTotals = useMemo(() => {
    const billed = pnlRows.reduce((s, r) => s + r.billedBase, 0);
    const cost = pnlRows.reduce((s, r) => s + r.costBase, 0);
    const adj = pnlRows.reduce((s, r) => s + r.adjNetBase, 0);
    const profit = pnlRows.reduce((s, r) => s + r.netProfit, 0);
    const netRev = billed + adj;
    const avgMargin = netRev > 0 ? Number(((profit / netRev) * 100).toFixed(1)) : 0;
    return { billed, cost, adj, profit, avgMargin };
  }, [pnlRows]);

  const resetFilters = () => {
    setDateFrom('');
    setDateTo('');
    setCategoryFilter('ALL');
    setSupplierFilter('ALL');
    setBranchFilter('ALL');
    setCurrencyFilter('ALL');
    setBookingSearch('');
    setPnlClientFilter('ALL');
    setPnlStatusFilter('ALL');
  };

  const handleExportCsv = () => {
    if (subTab === 'expenses') {
      const headers = [
        'Expense Date',
        'Reference No.',
        'Booking Ref.',
        'Category',
        'Supplier / Payee',
        'Description',
        'Payment Method / Status',
        'Currency',
        'Amount',
        'Margin Impact',
      ];
      const rows = expenseLines.map((ln) => [
        ln.expenseDate,
        ln.reference,
        ln.bookingRef,
        ln.category,
        ln.supplierName,
        ln.description,
        ln.paymentMethodOrStatus,
        ln.currency,
        ln.amount.toFixed(2),
        ln.marginImpactPct,
      ]);
      const summaryRows = expenseTotalsByCurrency.map(([cur, amt]) => [`Total Expenses (${cur})`, amt.toFixed(2)]);
      exportReportToCsv(`Trip_Expenses_Report_${new Date().toISOString().slice(0, 10)}.csv`, headers, rows, summaryRows);
    } else {
      const headers = [
        'Booking Ref.',
        'Client / Agent',
        'Lead Guest',
        `Client Billed (${tenant.currency})`,
        `Direct Costs & Vouchers (${tenant.currency})`,
        `Adjustments / Refunds (${tenant.currency})`,
        `Net Profit / Loss (${tenant.currency})`,
        'Margin %',
      ];
      const rows = pnlRows.map((r) => [
        r.b.bookingRef,
        r.b.clientName,
        r.b.favourOf,
        r.billedBase.toFixed(2),
        r.costBase.toFixed(2),
        r.adjNetBase.toFixed(2),
        r.netProfit.toFixed(2),
        `${r.marginPct}%`,
      ]);
      const summaryRows = [
        [
          'PORTFOLIO TOTAL',
          `${pnlRows.length} Bookings`,
          '',
          pnlTotals.billed.toFixed(2),
          pnlTotals.cost.toFixed(2),
          pnlTotals.adj.toFixed(2),
          pnlTotals.profit.toFixed(2),
          `${pnlTotals.avgMargin}%`,
        ],
      ];
      exportReportToCsv(`Booking_Profit_Loss_Report_${new Date().toISOString().slice(0, 10)}.csv`, headers, rows, summaryRows);
    }
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      if (subTab === 'expenses') {
        await exportReportTableToPdf({
          tenant,
          title: 'Expenses & Trip Costing Report',
          subtitle: 'Direct Safari Expenses & Supplier Voucher Commitments',
          filterSummary: `Dates: ${dateFrom || 'Start'} to ${dateTo || 'Now'} · Category: ${categoryFilter} · Currency: ${currencyFilter}`,
          summaryItems: expenseTotalsByCurrency.map(([cur, amt]) => ({
            label: `Total (${cur})`,
            value: formatMoney(amt, cur),
          })),
          columns: [
            { header: 'Date', widthWeight: 0.9 },
            { header: 'Ref No.', widthWeight: 0.9 },
            { header: 'Booking', widthWeight: 0.9 },
            { header: 'Category', widthWeight: 1.2 },
            { header: 'Supplier / Payee', widthWeight: 1.3 },
            { header: 'Description', widthWeight: 1.8 },
            { header: 'Status', widthWeight: 1.0 },
            { header: 'Cur', widthWeight: 0.5 },
            { header: 'Amount', widthWeight: 1.0, align: 'right' },
          ],
          rows: expenseLines.map((ln) => [
            ln.expenseDate,
            ln.reference,
            ln.bookingRef,
            ln.category,
            ln.supplierName,
            ln.description.slice(0, 48),
            ln.paymentMethodOrStatus,
            ln.currency,
            ln.amount.toFixed(2),
          ]),
          filename: `Trip_Expenses_Report_${new Date().toISOString().slice(0, 10)}.pdf`,
        });
      } else {
        await exportReportTableToPdf({
          tenant,
          title: 'Booking Profit & Loss (Cost vs. Revenue)',
          subtitle: `Normalized to Tenant Base Currency (${tenant.currency})`,
          filterSummary: `Unit: ${branchFilter} · Status: ${pnlStatusFilter}`,
          summaryItems: [
            { label: 'Client Billed', value: formatMoney(pnlTotals.billed, tenant.currency) },
            { label: 'Costs & Vouchers', value: formatMoney(pnlTotals.cost, tenant.currency) },
            { label: 'Net Profit', value: formatMoney(pnlTotals.profit, tenant.currency) },
            { label: 'Avg Margin', value: `${pnlTotals.avgMargin}%` },
          ],
          columns: [
            { header: 'Booking Ref', widthWeight: 1.0 },
            { header: 'Client', widthWeight: 1.4 },
            { header: 'Lead Guest', widthWeight: 1.4 },
            { header: 'Client Billed', widthWeight: 1.1, align: 'right' },
            { header: 'Costs & Vouchers', widthWeight: 1.1, align: 'right' },
            { header: 'Adjustments', widthWeight: 1.0, align: 'right' },
            { header: 'Net Profit/Loss', widthWeight: 1.1, align: 'right' },
            { header: 'Margin %', widthWeight: 0.8, align: 'right' },
          ],
          rows: pnlRows.map((r) => [
            r.b.bookingRef,
            r.b.clientName,
            r.b.favourOf,
            r.billedBase.toFixed(2),
            r.costBase.toFixed(2),
            r.adjNetBase.toFixed(2),
            r.netProfit.toFixed(2),
            `${r.marginPct}%`,
          ]),
          filename: `Booking_PnL_Report_${new Date().toISOString().slice(0, 10)}.pdf`,
        });
      }
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Sub-tab Switcher */}
      <div className="no-print bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-950 font-display">
              Expenses &amp; Trip Profitability Report
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Audit direct trip expenses, supplier accommodation commitments, and per-booking Profit &amp; Loss margins.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Report View"
              value={subTab}
              onChange={(e) => setSubTab(e.target.value as ExpenseReportTab)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md bg-white text-slate-900"
            >
              <option value="expenses">View: Trip Expenses Register</option>
              <option value="pnl">View: Booking Profit &amp; Loss (Cost vs. Revenue)</option>
            </select>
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

        {/* Filters */}
        {subTab === 'expenses' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Date Field</label>
              <select
                value={dateMode}
                onChange={(e) => setDateMode(e.target.value as ExpenseDateMode)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="expenseDate">Expense Date</option>
                <option value="travelDate">Travel Date</option>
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
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Category</label>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="ALL">All Categories</option>
                <option value="Accommodation / Vouchers">Accommodation / Vouchers</option>
                <option value="Accommodation">Accommodation (Direct)</option>
                <option value="Transport / Fuel">Transport / Fuel</option>
                <option value="Park Fees">Park Fees</option>
                <option value="Guide / Driver">Guide / Driver</option>
                <option value="Flights / Transfers">Flights / Transfers</option>
                <option value="Misc">Office / Overhead / Misc</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Supplier / Payee</label>
              <select
                value={supplierFilter}
                onChange={(e) => setSupplierFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="ALL">All Suppliers</option>
                {supplierOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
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
                value={bookingSearch}
                onChange={(e) => setBookingSearch(e.target.value)}
                placeholder="BK-1042, VCH-48675..."
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
              />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Travel From</label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Travel To</label>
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
                value={pnlClientFilter}
                onChange={(e) => setPnlClientFilter(e.target.value)}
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
                value={pnlStatusFilter}
                onChange={(e) => setPnlStatusFilter(e.target.value as 'ALL' | BookingStatus)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="ALL">All Statuses</option>
                <option value="Confirmed">Confirmed</option>
                <option value="Inquiry">Inquiry</option>
                <option value="Amended">Amended</option>
                <option value="Completed">Completed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Booking Ref / Guest</label>
              <input
                type="text"
                value={bookingSearch}
                onChange={(e) => setBookingSearch(e.target.value)}
                placeholder="BK-1042, Vance..."
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
              />
            </div>
          </div>
        )}
      </div>

      {/* Summary & Table per Active Sub-Tab */}
      {subTab === 'expenses' ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Cost Entries Logged</div>
              <div className="text-xl font-bold font-mono-nums text-slate-950 mt-1">{expenseLines.length}</div>
            </div>
            {expenseTotalsByCurrency.map(([cur, amt]) => (
              <div key={cur} className="bg-white border border-slate-200 rounded-lg p-4">
                <div className="text-xs text-slate-500">Total Trip Expenses ({cur})</div>
                <div className="text-xl font-bold font-mono-nums text-rose-700 mt-1">{formatMoney(amt, cur)}</div>
              </div>
            ))}
          </div>

          <div className="print-document bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                    <th className="text-left py-2.5 px-3">Expense Date</th>
                    <th className="text-left py-2.5 px-3">Reference No.</th>
                    <th className="text-left py-2.5 px-3">Booking Ref.</th>
                    <th className="text-left py-2.5 px-3">Category</th>
                    <th className="text-left py-2.5 px-3">Supplier / Payee</th>
                    <th className="text-left py-2.5 px-3">Description</th>
                    <th className="text-left py-2.5 px-3">Settlement</th>
                    <th className="text-left py-2.5 px-3">Cur</th>
                    <th className="text-right py-2.5 px-3">Amount</th>
                    <th className="text-right py-2.5 px-3">Margin Impact</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expenseLines.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-sm text-slate-500">
                        No trip expenses or priced vouchers match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    expenseLines.map((ln) => (
                      <tr key={ln.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono-nums text-slate-600 whitespace-nowrap">
                          {ln.expenseDate}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {ln.sourceType === 'voucher' ? (
                            <button
                              type="button"
                              onClick={() => drilldown.onOpenVoucher(ln.sourceId)}
                              className="inline-flex items-center gap-1 font-mono-nums font-semibold text-emerald-800 hover:underline"
                            >
                              {ln.reference}
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          ) : (
                            <span className="font-mono-nums text-slate-800">{ln.reference}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {ln.bookingId ? (
                            <button
                              type="button"
                              onClick={() => drilldown.onOpenBooking(ln.bookingId)}
                              className="font-mono-nums font-medium text-emerald-800 hover:underline"
                            >
                              {ln.bookingRef}
                            </button>
                          ) : (
                            <span className="font-mono-nums text-slate-400">{ln.bookingRef}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 font-medium whitespace-nowrap">{ln.category}</td>
                        <td className="py-2.5 px-3 text-slate-900">{ln.supplierName}</td>
                        <td className="py-2.5 px-3 text-slate-600 max-w-[220px] truncate" title={ln.description}>
                          {ln.description}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">{ln.paymentMethodOrStatus}</td>
                        <td className="py-2.5 px-3 font-mono-nums text-slate-700">{ln.currency}</td>
                        <td className="py-2.5 px-3 text-right font-mono-nums font-semibold text-slate-950 whitespace-nowrap">
                          {formatMoney(ln.amount, ln.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-nums text-rose-700 whitespace-nowrap">
                          {ln.marginImpactPct}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Total Client Billed ({tenant.currency} Eq.)</div>
              <div className="text-xl font-bold font-mono-nums text-slate-950 mt-1">
                {formatMoney(pnlTotals.billed, tenant.currency)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Direct Costs &amp; Vouchers ({tenant.currency} Eq.)</div>
              <div className="text-xl font-bold font-mono-nums text-slate-900 mt-1">
                {formatMoney(pnlTotals.cost, tenant.currency)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Adjustments / Refunds ({tenant.currency} Eq.)</div>
              <div className="text-xl font-bold font-mono-nums text-amber-800 mt-1">
                {formatMoney(pnlTotals.adj, tenant.currency)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Net Profit &amp; Margin ({tenant.currency} Eq.)</div>
              <div className="text-xl font-bold font-mono-nums text-emerald-800 mt-1">
                {formatMoney(pnlTotals.profit, tenant.currency)} ({pnlTotals.avgMargin}%)
              </div>
            </div>
          </div>

          <div className="print-document bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                    <th className="text-left py-2.5 px-3">Booking Ref.</th>
                    <th className="text-left py-2.5 px-3">Client / Agent</th>
                    <th className="text-left py-2.5 px-3">Lead Guest</th>
                    <th className="text-right py-2.5 px-3">Client Billed ({tenant.currency})</th>
                    <th className="text-right py-2.5 px-3">Costs &amp; Vouchers</th>
                    <th className="text-right py-2.5 px-3">Adjustments / Refunds</th>
                    <th className="text-right py-2.5 px-3">Net Profit / Loss</th>
                    <th className="text-right py-2.5 px-3">Margin %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pnlRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                        No booking P&amp;L records match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    pnlRows.map((r) => (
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
                        <td className="py-2.5 px-3 text-slate-900 font-medium">{r.b.clientName}</td>
                        <td className="py-2.5 px-3 text-slate-700">{r.b.favourOf}</td>
                        <td className="py-2.5 px-3 text-right font-mono-nums text-slate-900 whitespace-nowrap">
                          {formatMoney(r.billedBase, tenant.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-nums text-slate-700 whitespace-nowrap">
                          {formatMoney(r.costBase, tenant.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-nums text-amber-800 whitespace-nowrap">
                          {formatMoney(r.adjNetBase, tenant.currency)}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono-nums font-bold whitespace-nowrap ${
                            r.netProfit >= 0 ? 'text-emerald-800' : 'text-rose-700'
                          }`}
                        >
                          {formatMoney(r.netProfit, tenant.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-nums font-semibold text-slate-900 whitespace-nowrap">
                          {r.marginPct}%
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
