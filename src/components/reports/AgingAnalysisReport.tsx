import React, { useMemo, useState } from 'react';
import { ArrowUpRight, ChevronDown, ChevronRight, Download, FileSpreadsheet, Printer, RotateCcw } from 'lucide-react';
import {
  computeDaysPastDue,
  Contact,
  ContactType,
  CurrencyCode,
  formatMoney,
  Invoice,
  Tenant,
  TripExpense,
  Voucher,
} from '../../types';
import { exportReportTableToPdf, exportReportToCsv } from '../../utils/reportExports';
import { ReportDrilldownHandlers } from './reportTypes';

interface AgingAnalysisReportProps {
  tenant: Tenant;
  contacts: Contact[];
  invoices: Invoice[];
  vouchers: Voucher[];
  tripExpenses: TripExpense[];
  drilldown: ReportDrilldownHandlers;
}

interface DetailedAgingRow {
  key: string;
  contactId: string;
  contactName: string;
  currency: CurrencyCode;
  notDue: number;
  days0To30: number;
  days31To60: number;
  days61To90: number;
  days90Plus: number;
  total: number;
  openDocs: Array<{
    id: string;
    docType: 'invoice' | 'voucher' | 'expense';
    ref: string;
    dueDate: string;
    daysPastDue: number;
    openAmount: number;
  }>;
}

export const AgingAnalysisReport: React.FC<AgingAnalysisReportProps> = ({
  tenant,
  contacts,
  invoices,
  vouchers,
  tripExpenses,
  drilldown,
}) => {
  const [contactType, setContactType] = useState<ContactType>('client');
  const [asOfDate, setAsOfDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [currencyFilter, setCurrencyFilter] = useState<'ALL' | CurrencyCode>('ALL');
  const [contactFilter, setContactFilter] = useState('ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  const contactOptions = useMemo(
    () => contacts.filter((c) => c.type === contactType),
    [contacts, contactType]
  );

  const agingRows = useMemo(() => {
    const map = new Map<string, DetailedAgingRow>();

    const addBucket = (
      contactId: string,
      contactName: string,
      currency: CurrencyCode,
      dueDate: string,
      amt: number,
      docMeta: { id: string; docType: 'invoice' | 'voucher' | 'expense'; ref: string }
    ) => {
      if (amt <= 0.005) return;
      if (currencyFilter !== 'ALL' && currency !== currencyFilter) return;
      if (contactFilter !== 'ALL' && contactId !== contactFilter) return;

      const days = dueDate ? computeDaysPastDue(dueDate, asOfDate) : 0;
      const key = `${contactId}_${currency}`;
      const existing: DetailedAgingRow = map.get(key) || {
        key,
        contactId,
        contactName,
        currency,
        notDue: 0,
        days0To30: 0,
        days31To60: 0,
        days61To90: 0,
        days90Plus: 0,
        total: 0,
        openDocs: [],
      };

      if (!dueDate || dueDate >= asOfDate || days <= 0) {
        existing.notDue = Number((existing.notDue + amt).toFixed(2));
      } else if (days <= 30) {
        existing.days0To30 = Number((existing.days0To30 + amt).toFixed(2));
      } else if (days <= 60) {
        existing.days31To60 = Number((existing.days31To60 + amt).toFixed(2));
      } else if (days <= 90) {
        existing.days61To90 = Number((existing.days61To90 + amt).toFixed(2));
      } else {
        existing.days90Plus = Number((existing.days90Plus + amt).toFixed(2));
      }
      existing.total = Number((existing.total + amt).toFixed(2));
      existing.openDocs.push({
        ...docMeta,
        dueDate: dueDate || '-',
        daysPastDue: days,
        openAmount: amt,
      });
      map.set(key, existing);
    };

    if (contactType === 'client') {
      for (const inv of invoices) {
        if (inv.status === 'cancelled') continue;
        if (branchFilter !== 'ALL' && (inv.branchCode || 'ATS') !== branchFilter) continue;
        if (asOfDate && inv.issueDate > asOfDate) continue;
        const bal = Math.max(0, Number((inv.totalDue - inv.paidAmount).toFixed(2)));
        if (bal <= 0) continue;
        const matchedContact = contacts.find(
          (c) =>
            c.id === inv.clientId ||
            (c.email && inv.customerEmail && c.email.toLowerCase() === inv.customerEmail.toLowerCase())
        );
        const cId = matchedContact?.id || inv.clientId || inv.customerEmail;
        addBucket(cId, inv.customerName, inv.currency, inv.dueDate || inv.issueDate, bal, {
          id: inv.id,
          docType: 'invoice',
          ref: inv.invoiceNo,
        });
      }
    } else {
      for (const v of vouchers) {
        if (v.requestStatus === 'CANCELLED' || !v.supplierCost) continue;
        if (branchFilter !== 'ALL' && (v.branchCode || v.unit || 'ATS') !== branchFilter) continue;
        const bal = Math.max(0, Number((v.supplierCost - (v.supplierPaidAmount || 0)).toFixed(2)));
        if (bal <= 0) continue;
        const sup = contacts.find((c) => c.id === v.supplierId);
        const termsDays = sup?.supplierRates?.paymentTermsDays ?? 14;
        const baseDate = v.dateRequiredOut || v.dateRequiredIn || v.confirmationDate;
        const dueDate = baseDate
          ? new Date(new Date(baseDate).getTime() + termsDays * 86400000).toISOString().slice(0, 10)
          : '';
        addBucket(
          v.supplierId || v.toRecipient,
          sup?.name || v.toRecipient.split('\n')[0],
          v.supplierCurrency || sup?.currency || tenant.currency,
          dueDate,
          bal,
          { id: v.id, docType: 'voucher', ref: `VCH-${v.voucherNo}` }
        );
      }

      for (const exp of tripExpenses) {
        if (exp.paymentStatus === 'paid' || exp.amount <= 0) continue;
        if (asOfDate && exp.expenseDate > asOfDate) continue;
        addBucket(
          exp.supplierId || 'direct',
          exp.supplierName || 'Direct Trip Vendors',
          exp.currency,
          exp.expenseDate,
          exp.amount,
          { id: exp.bookingId || exp.id, docType: 'expense', ref: exp.reference || exp.bookingRef || 'EXP' }
        );
      }
    }

    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [contactType, asOfDate, currencyFilter, contactFilter, branchFilter, invoices, vouchers, tripExpenses, contacts, tenant.currency]);

  // Bucket totals grouped strictly by currency
  const totalsByCurrency = useMemo(() => {
    const map = new Map<
      CurrencyCode,
      { notDue: number; d0_30: number; d31_60: number; d61_90: number; d90Plus: number; total: number }
    >();
    for (const r of agingRows) {
      const e = map.get(r.currency) || {
        notDue: 0,
        d0_30: 0,
        d31_60: 0,
        d61_90: 0,
        d90Plus: 0,
        total: 0,
      };
      e.notDue = Number((e.notDue + r.notDue).toFixed(2));
      e.d0_30 = Number((e.d0_30 + r.days0To30).toFixed(2));
      e.d31_60 = Number((e.d31_60 + r.days31To60).toFixed(2));
      e.d61_90 = Number((e.d61_90 + r.days61To90).toFixed(2));
      e.d90Plus = Number((e.d90Plus + r.days90Plus).toFixed(2));
      e.total = Number((e.total + r.total).toFixed(2));
      map.set(r.currency, e);
    }
    return Array.from(map.entries());
  }, [agingRows]);

  const resetFilters = () => {
    setAsOfDate(new Date().toISOString().slice(0, 10));
    setCurrencyFilter('ALL');
    setContactFilter('ALL');
    setBranchFilter('ALL');
  };

  const handleExportCsv = () => {
    const headers = [
      contactType === 'client' ? 'Customer / Agent' : 'Supplier',
      'Currency',
      'Total Open Balance',
      'Current / Not Due',
      '0-30 Days',
      '31-60 Days',
      '61-90 Days',
      '90+ Days',
    ];
    const rows = agingRows.map((r) => [
      r.contactName,
      r.currency,
      r.total.toFixed(2),
      r.notDue.toFixed(2),
      r.days0To30.toFixed(2),
      r.days31To60.toFixed(2),
      r.days61To90.toFixed(2),
      r.days90Plus.toFixed(2),
    ]);
    const summaryRows = totalsByCurrency.map(([cur, t]) => [
      `TOTAL (${cur})`,
      cur,
      t.total.toFixed(2),
      t.notDue.toFixed(2),
      t.d0_30.toFixed(2),
      t.d31_60.toFixed(2),
      t.d61_90.toFixed(2),
      t.d90Plus.toFixed(2),
    ]);
    exportReportToCsv(
      `Aging_Analysis_${contactType === 'client' ? 'Receivables' : 'Payables'}_${asOfDate}.csv`,
      headers,
      rows,
      summaryRows
    );
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportReportTableToPdf({
        tenant,
        title:
          contactType === 'client'
            ? 'Customer Aging Analysis (Receivables)'
            : 'Supplier Aging Analysis (Payables)',
        subtitle: 'Open Balances Bucketed by Days Past Due per Currency',
        filterSummary: `As-Of Date: ${asOfDate} · Currency: ${currencyFilter} · Unit: ${branchFilter}`,
        summaryItems: totalsByCurrency.map(([cur, t]) => ({
          label: `${cur} Open`,
          value: `${formatMoney(t.total, cur)} (90+d: ${formatMoney(t.d90Plus, cur)})`,
        })),
        columns: [
          { header: contactType === 'client' ? 'Customer' : 'Supplier', widthWeight: 1.8 },
          { header: 'Cur', widthWeight: 0.5 },
          { header: 'Total Open', widthWeight: 1.1, align: 'right' },
          { header: 'Current', widthWeight: 1.0, align: 'right' },
          { header: '0-30d', widthWeight: 1.0, align: 'right' },
          { header: '31-60d', widthWeight: 1.0, align: 'right' },
          { header: '61-90d', widthWeight: 1.0, align: 'right' },
          { header: '90+d', widthWeight: 1.0, align: 'right' },
        ],
        rows: agingRows.map((r) => [
          r.contactName,
          r.currency,
          r.total.toFixed(2),
          r.notDue.toFixed(2),
          r.days0To30.toFixed(2),
          r.days31To60.toFixed(2),
          r.days61To90.toFixed(2),
          r.days90Plus.toFixed(2),
        ]),
        filename: `Aging_Analysis_${contactType}_${asOfDate}.pdf`,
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
            <h2 className="text-base font-bold text-slate-950 font-display">
              Customer &amp; Supplier Aging Analysis Report
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Open receivables &amp; payables bucketed by overdue age (Current, 0–30, 31–60, 61–90, 90+ days) per currency.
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

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Contact Type</label>
            <div className="flex gap-1 p-0.5 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => {
                  setContactType('client');
                  setContactFilter('ALL');
                }}
                className={`flex-1 py-1.5 text-xs font-medium rounded ${
                  contactType === 'client' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                Customers (AR)
              </button>
              <button
                type="button"
                onClick={() => {
                  setContactType('supplier');
                  setContactFilter('ALL');
                }}
                className={`flex-1 py-1.5 text-xs font-medium rounded ${
                  contactType === 'supplier' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                Suppliers (AP)
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">As-Of Date</label>
            <input
              type="date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
            />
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
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {contactType === 'client' ? 'Customer' : 'Supplier'}
            </label>
            <select
              value={contactFilter}
              onChange={(e) => setContactFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="ALL">All Contacts</option>
              {contactOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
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
        </div>
      </div>

      {/* Per-Currency Aging Bucket Summaries */}
      {totalsByCurrency.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {totalsByCurrency.map(([cur, t]) => (
            <div key={cur} className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  {cur} Total Open {contactType === 'client' ? 'Receivables' : 'Payables'}
                </span>
                <span className="text-base font-bold font-mono-nums text-slate-950">
                  {formatMoney(t.total, cur)}
                </span>
              </div>
              <div className="grid grid-cols-5 gap-2 pt-1 text-[11px] font-mono-nums">
                <div>
                  <div className="text-slate-400">Current</div>
                  <div className="font-semibold text-slate-700">{formatMoney(t.notDue, cur)}</div>
                </div>
                <div>
                  <div className="text-slate-400">0–30d</div>
                  <div className="font-semibold text-slate-800">{formatMoney(t.d0_30, cur)}</div>
                </div>
                <div>
                  <div className="text-slate-400">31–60d</div>
                  <div className="font-semibold text-amber-700">{formatMoney(t.d31_60, cur)}</div>
                </div>
                <div>
                  <div className="text-slate-400">61–90d</div>
                  <div className="font-semibold text-amber-800">{formatMoney(t.d61_90, cur)}</div>
                </div>
                <div>
                  <div className="text-slate-400">90+d</div>
                  <div className="font-semibold text-rose-700">{formatMoney(t.d90Plus, cur)}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Aging Table with Expandable Open Docs + Statement Drill-down */}
      <div className="print-document bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                <th className="text-left py-2.5 px-3">Contact Name</th>
                <th className="text-left py-2.5 px-3">Cur</th>
                <th className="text-right py-2.5 px-3">Total Open Balance</th>
                <th className="text-right py-2.5 px-3">Current / Not Due</th>
                <th className="text-right py-2.5 px-3">0–30 Days</th>
                <th className="text-right py-2.5 px-3">31–60 Days</th>
                <th className="text-right py-2.5 px-3">61–90 Days</th>
                <th className="text-right py-2.5 px-3">90+ Days</th>
                <th className="text-right py-2.5 px-3 no-print">Drill-Down</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {agingRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-sm text-slate-500">
                    No open {contactType === 'client' ? 'receivable' : 'payable'} balances found as of {asOfDate}.
                  </td>
                </tr>
              ) : (
                agingRows.map((r) => {
                  const isOpen = expandedKey === r.key;
                  const knownContact = contacts.some((c) => c.id === r.contactId);
                  return (
                    <React.Fragment key={r.key}>
                      <tr className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-medium text-slate-900">
                          <button
                            type="button"
                            onClick={() => setExpandedKey(isOpen ? null : r.key)}
                            className="inline-flex items-center gap-1.5 text-left hover:text-emerald-800"
                          >
                            {isOpen ? (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                            )}
                            <span>{r.contactName}</span>
                            <span className="text-[11px] text-slate-400 font-normal">
                              ({r.openDocs.length} open)
                            </span>
                          </button>
                        </td>
                        <td className="py-2.5 px-3 font-mono-nums text-slate-700">{r.currency}</td>
                        <td className="py-2.5 px-3 text-right font-mono-nums font-bold text-slate-950 whitespace-nowrap">
                          {formatMoney(r.total, r.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-nums text-slate-600 whitespace-nowrap">
                          {formatMoney(r.notDue, r.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-nums text-slate-800 whitespace-nowrap">
                          {formatMoney(r.days0To30, r.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-nums text-amber-700 whitespace-nowrap">
                          {formatMoney(r.days31To60, r.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-nums text-amber-800 whitespace-nowrap">
                          {formatMoney(r.days61To90, r.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-nums font-semibold text-rose-700 whitespace-nowrap">
                          {formatMoney(r.days90Plus, r.currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap no-print">
                          {knownContact && (
                            <button
                              type="button"
                              onClick={() => drilldown.onOpenStatement(r.contactId, r.currency)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:underline"
                            >
                              Statement
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          )}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={9} className="px-6 py-3">
                            <div className="text-[11px] font-medium text-slate-500 mb-2">
                              Open Documents for {r.contactName} ({r.currency})
                            </div>
                            <div className="divide-y divide-slate-200/70 border border-slate-200 rounded bg-white">
                              {r.openDocs.map((d, idx) => (
                                <div key={`${d.id}-${idx}`} className="px-3 py-2 flex items-center justify-between text-xs">
                                  <div className="flex items-center gap-3">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (d.docType === 'invoice') drilldown.onOpenInvoice(d.id);
                                        else if (d.docType === 'voucher') drilldown.onOpenVoucher(d.id);
                                        else if (d.docType === 'expense') drilldown.onOpenBooking(d.id);
                                      }}
                                      className="inline-flex items-center gap-1 font-mono-nums font-semibold text-emerald-800 hover:underline"
                                    >
                                      {d.ref}
                                      <ArrowUpRight className="w-3 h-3" />
                                    </button>
                                    <span className="text-slate-500">Due {d.dueDate}</span>
                                    {d.daysPastDue > 0 && (
                                      <span className="text-rose-700 font-mono-nums">{d.daysPastDue}d past due</span>
                                    )}
                                  </div>
                                  <span className="font-mono-nums font-semibold text-slate-900">
                                    {formatMoney(d.openAmount, r.currency)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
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
