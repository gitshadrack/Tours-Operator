import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  Plus,
  Printer,
  RotateCcw,
} from 'lucide-react';
import { apiCreateDoc, apiUpdateDoc } from '../../api/client';
import {
  AdjustmentType,
  Booking,
  Contact,
  convertCurrencyAmount,
  CurrencyCode,
  formatMoney,
  formatPaymentTimestamp,
  generateSafeId,
  getDefaultFxRate,
  Invoice,
  LedgerAdjustment,
  Payment,
  PaymentMethod,
  Tenant,
} from '../../types';
import { exportReportTableToPdf, exportReportToCsv } from '../../utils/reportExports';
import { ReportDrilldownHandlers } from './reportTypes';

interface PaymentReconciliationReportProps {
  tenant: Tenant;
  userUid: string;
  contacts: Contact[];
  invoices: Invoice[];
  payments: Payment[];
  bookings: Booking[];
  adjustments: LedgerAdjustment[];
  initialMethodFilter?: 'ALL' | PaymentMethod;
  drilldown: ReportDrilldownHandlers;
  onRefresh?: () => Promise<void>;
}

export const PaymentReconciliationReport: React.FC<PaymentReconciliationReportProps> = ({
  tenant,
  userUid,
  contacts,
  invoices,
  payments,
  bookings,
  adjustments,
  initialMethodFilter = 'ALL',
  drilldown,
  onRefresh,
}) => {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [contactSearch, setContactSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<'ALL' | PaymentMethod>(initialMethodFilter);
  const [currencyFilter, setCurrencyFilter] = useState<'ALL' | CurrencyCode>('ALL');
  const [reconcileFilter, setReconcileFilter] = useState<'ALL' | 'reconciled' | 'unreconciled'>('ALL');
  const [showAdjForm, setShowAdjForm] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  React.useEffect(() => {
    setMethodFilter(initialMethodFilter);
  }, [initialMethodFilter]);

  const [adjForm, setAdjForm] = useState({
    contactId: contacts[0]?.id || '',
    bookingId: '',
    adjustmentType: 'credit_note' as AdjustmentType,
    reference: `ADJ-${101 + adjustments.length}`,
    currency: tenant.currency as CurrencyCode,
    amount: 0,
    fxRateToBase: 1,
    issueDate: new Date().toISOString().slice(0, 10),
    reason: '',
  });
  const [savingAdj, setSavingAdj] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const invoiceMap = useMemo(() => {
    const map = new Map<string, Invoice>();
    for (const inv of invoices) map.set(inv.id, inv);
    return map;
  }, [invoices]);

  const bookingMap = useMemo(() => {
    const map = new Map<string, Booking>();
    for (const b of bookings) map.set(b.id, b);
    return map;
  }, [bookings]);

  const rows = useMemo(() => {
    return payments
      .map((p) => {
        const linkedInv = invoiceMap.get(p.invoiceId);
        const linkedBk = linkedInv?.bookingId ? bookingMap.get(linkedInv.bookingId) : undefined;
        const cur: CurrencyCode = p.currency || linkedInv?.currency || tenant.currency;
        const ts = formatPaymentTimestamp(p);
        const pDate = ts.date;
        const pTime = ts.time;
        const pTimestamp = ts.label;
        const fx = p.fxRateToBase || getDefaultFxRate(cur, tenant.currency);
        const receiptOrRef = p.receiptNo ? `${p.receiptNo} (${p.reference})` : p.reference;
        const linkedDocLabel = linkedBk
          ? `${p.invoiceNo} · ${linkedBk.bookingRef}`
          : p.invoiceNo || '-';
        return {
          p,
          linkedInv,
          linkedBk,
          cur,
          pDate,
          pTime,
          pTimestamp,
          sortKey: ts.sortKey,
          fx,
          receiptOrRef,
          linkedDocLabel,
        };
      })
      .filter((r) => {
        if (dateFrom && (r.pDate === '-' || r.pDate < dateFrom)) return false;
        if (dateTo && (r.pDate === '-' || r.pDate > dateTo)) return false;
        if (methodFilter !== 'ALL' && r.p.method !== methodFilter) return false;
        if (currencyFilter !== 'ALL' && r.cur !== currencyFilter) return false;
        if (reconcileFilter === 'reconciled' && !r.p.reconciled) return false;
        if (reconcileFilter === 'unreconciled' && r.p.reconciled) return false;
        if (contactSearch.trim()) {
          const q = contactSearch.trim().toLowerCase();
          const hit =
            r.p.customerName.toLowerCase().includes(q) ||
            r.p.customerEmail.toLowerCase().includes(q) ||
            r.receiptOrRef.toLowerCase().includes(q) ||
            r.linkedDocLabel.toLowerCase().includes(q) ||
            (r.p.notes || '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => b.sortKey.localeCompare(a.sortKey));
  }, [payments, invoiceMap, bookingMap, tenant.currency, dateFrom, dateTo, methodFilter, currencyFilter, reconcileFilter, contactSearch]);

  const summaryByCurrency = useMemo(() => {
    const map = new Map<CurrencyCode, { total: number; reconciled: number; unreconciled: number; count: number }>();
    for (const r of rows) {
      const e = map.get(r.cur) || { total: 0, reconciled: 0, unreconciled: 0, count: 0 };
      e.count += 1;
      e.total = Number((e.total + r.p.amount).toFixed(2));
      if (r.p.reconciled) e.reconciled = Number((e.reconciled + r.p.amount).toFixed(2));
      else e.unreconciled = Number((e.unreconciled + r.p.amount).toFixed(2));
      map.set(r.cur, e);
    }
    return Array.from(map.entries());
  }, [rows]);

  const handleTogglePaymentReconciled = async (p: Payment) => {
    try {
      await apiUpdateDoc('payments', p.id, { reconciled: !p.reconciled });
      await onRefresh?.();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Unable to update payment.');
    }
  };

  const handleToggleAdjReconciled = async (a: LedgerAdjustment) => {
    try {
      await apiUpdateDoc('adjustments', a.id, { reconciled: !a.reconciled });
      await onRefresh?.();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Unable to update adjustment.');
    }
  };

  const handleSaveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = contacts.find((c) => c.id === adjForm.contactId);
    if (!target || adjForm.amount <= 0 || !adjForm.reference.trim()) return;
    setSavingAdj(true);
    setFeedback(null);

    const adjId = generateSafeId('adj');

    const payload = {
      id: adjId,
      tenantId: tenant.id,
      contactId: target.id,
      contactName: target.name.slice(0, 160),
      contactType: target.type,
      bookingId: adjForm.bookingId.slice(0, 128),
      invoiceId: '',
      adjustmentType: adjForm.adjustmentType,
      reference: adjForm.reference.trim().slice(0, 60),
      currency: adjForm.currency,
      amount: Math.max(0.01, Number(adjForm.amount) || 0),
      fxRateToBase: Math.max(0.0001, Number(adjForm.fxRateToBase) || 1),
      issueDate: adjForm.issueDate.slice(0, 20),
      reason: adjForm.reason.trim().slice(0, 400),
      reconciled: false,
      createdBy: userUid,
    };

    try {
      await apiCreateDoc('adjustments', payload);
      await onRefresh?.();
      setAdjForm((p) => ({
        ...p,
        reference: `ADJ-${102 + adjustments.length}`,
        amount: 0,
        reason: '',
      }));
      setFeedback(`Posted ${payload.adjustmentType.replace('_', ' ')} ${payload.reference} for ${target.name}.`);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Unable to post adjustment.');
    } finally {
      setSavingAdj(false);
    }
  };

  const resetFilters = () => {
    setDateFrom('');
    setDateTo('');
    setContactSearch('');
    setMethodFilter('ALL');
    setCurrencyFilter('ALL');
    setReconcileFilter('ALL');
  };

  const formatMethod = (m: PaymentMethod) => {
    if (m === 'bank_transfer') return 'Bank Transfer';
    if (m === 'mpesa') return 'M-Pesa';
    if (m === 'card') return 'Card';
    return 'Cash';
  };

  const handleExportCsv = () => {
    const headers = [
      'Date & Time',
      'Receipt / Ref No.',
      'Contact Name',
      'Linked Invoice / Booking No.',
      'Payment Method',
      'Notes / Recorded By',
      'Currency',
      'Amount Received / Paid',
      'Exchange Rate',
      'Reconciliation Status',
    ];
    const dataRows = rows.map((r) => [
      r.pTimestamp,
      r.receiptOrRef,
      r.p.customerName,
      r.linkedDocLabel,
      formatMethod(r.p.method),
      [r.p.notes, r.p.recordedByName ? `By ${r.p.recordedByName}` : ''].filter(Boolean).join(' · ') || '-',
      r.cur,
      r.p.amount.toFixed(2),
      r.fx,
      r.p.reconciled ? 'Reconciled' : 'Unreconciled',
    ]);
    const summaryRows = summaryByCurrency.map(([cur, s]) => [
      `TOTAL (${cur})`,
      `${s.count} Receipts`,
      '',
      '',
      '',
      '',
      cur,
      s.total.toFixed(2),
      `Reconciled: ${s.reconciled.toFixed(2)}`,
      `Unreconciled: ${s.unreconciled.toFixed(2)}`,
    ]);
    exportReportToCsv(
      `Payment_Collection_Reconciliation_${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      dataRows,
      summaryRows
    );
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportReportTableToPdf({
        tenant,
        title: 'Payment Collection & Reconciliation Report',
        subtitle: 'Receipts Register, Timestamps, FX Conversion Rates & Bank/M-Pesa Reconciliation Status',
        filterSummary: `Dates: ${dateFrom || 'Start'} to ${dateTo || 'Now'} · Method: ${methodFilter} · Status: ${reconcileFilter}`,
        summaryItems: summaryByCurrency.map(([cur, s]) => ({
          label: `${cur} (${s.count})`,
          value: `Total ${formatMoney(s.total, cur)} · Reconciled ${formatMoney(s.reconciled, cur)}`,
        })),
        columns: [
          { header: 'Date & Time', widthWeight: 1.1 },
          { header: 'Receipt / Ref', widthWeight: 1.3 },
          { header: 'Contact Name', widthWeight: 1.4 },
          { header: 'Linked Invoice / Booking', widthWeight: 1.4 },
          { header: 'Method', widthWeight: 0.9 },
          { header: 'Cur', widthWeight: 0.5 },
          { header: 'Amount', widthWeight: 1.0, align: 'right' },
          { header: 'FX Rate', widthWeight: 0.7, align: 'right' },
          { header: 'Status', widthWeight: 0.9 },
        ],
        rows: rows.map((r) => [
          r.pTimestamp,
          r.receiptOrRef,
          r.p.customerName,
          r.linkedDocLabel,
          formatMethod(r.p.method),
          r.cur,
          r.p.amount.toFixed(2),
          String(r.fx),
          r.p.reconciled ? 'Reconciled' : 'Unreconciled',
        ]),
        filename: `Payment_Reconciliation_${new Date().toISOString().slice(0, 10)}.pdf`,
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
            <h2 className="text-base font-bold text-slate-950 font-display">
              Payment Collection &amp; Reconciliation Report
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Track customer receipts, FX rates, payment channels, and mark bank/M-Pesa entries reconciled.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAdjForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-emerald-800 text-emerald-800 bg-white rounded-md hover:bg-emerald-50 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {showAdjForm ? 'Hide Adjustment Form' : 'Credit Note / Settlement'}
            </button>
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

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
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
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Contact / Ref</label>
            <input
              type="text"
              value={contactSearch}
              onChange={(e) => setContactSearch(e.target.value)}
              placeholder="Client, RCT-2090..."
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Payment Method</label>
            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value as 'ALL' | PaymentMethod)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="ALL">All Methods</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="mpesa">M-Pesa</option>
              <option value="cash">Cash</option>
              <option value="card">Card</option>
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
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Reconciliation</label>
            <select
              value={reconcileFilter}
              onChange={(e) => setReconcileFilter(e.target.value as 'ALL' | 'reconciled' | 'unreconciled')}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="ALL">All Receipts</option>
              <option value="reconciled">Reconciled</option>
              <option value="unreconciled">Unreconciled</option>
            </select>
          </div>
        </div>
      </div>

      {/* Collapsible Ledger Adjustment Form */}
      {showAdjForm && (
        <form onSubmit={handleSaveAdjustment} className="no-print bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              Post Credit Note, Refund, Fee or Supplier Settlement
            </h3>
          </div>

          {feedback && (
            <div className="px-3 py-2 bg-emerald-50 border border-emerald-200 rounded text-xs font-medium text-emerald-900">
              {feedback}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Contact</label>
              <select
                value={adjForm.contactId}
                onChange={(e) => {
                  const c = contacts.find((x) => x.id === e.target.value);
                  setAdjForm({
                    ...adjForm,
                    contactId: e.target.value,
                    currency: c?.currency || adjForm.currency,
                    fxRateToBase: getDefaultFxRate(c?.currency || adjForm.currency, tenant.currency),
                  });
                }}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.type})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
              <select
                value={adjForm.adjustmentType}
                onChange={(e) => setAdjForm({ ...adjForm, adjustmentType: e.target.value as AdjustmentType })}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="credit_note">Credit Note</option>
                <option value="refund">Client Refund</option>
                <option value="amendment_fee">Amendment Fee</option>
                <option value="cancellation_fee">Cancellation Fee</option>
                <option value="supplier_settlement">Supplier Settlement</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reference</label>
              <input
                type="text"
                required
                value={adjForm.reference}
                onChange={(e) => setAdjForm({ ...adjForm, reference: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
              <input
                type="date"
                required
                value={adjForm.issueDate}
                onChange={(e) => setAdjForm({ ...adjForm, issueDate: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Booking (Optional)</label>
              <select
                value={adjForm.bookingId}
                onChange={(e) => setAdjForm({ ...adjForm, bookingId: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="">None</option>
                {bookings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bookingRef} · {b.favourOf}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Currency &amp; Amount</label>
              <div className="flex gap-1.5">
                <select
                  value={adjForm.currency}
                  onChange={(e) => {
                    const nextCur = e.target.value as CurrencyCode;
                    setAdjForm((prev) => {
                      if (prev.currency === nextCur) return prev;
                      return {
                        ...prev,
                        currency: nextCur,
                        fxRateToBase: getDefaultFxRate(nextCur, tenant.currency),
                        amount: convertCurrencyAmount(prev.amount, prev.currency, nextCur),
                      };
                    });
                  }}
                  className="px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md bg-white"
                >
                  <option value="USD">USD</option>
                  <option value="KES">KES</option>
                  <option value="EUR">EUR</option>
                </select>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={adjForm.amount || ''}
                  onChange={(e) => setAdjForm({ ...adjForm, amount: Number(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reason / Memo</label>
              <input
                type="text"
                value={adjForm.reason}
                onChange={(e) => setAdjForm({ ...adjForm, reason: e.target.value })}
                placeholder="e.g. Settlement via KCB EFT"
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <button
                type="submit"
                disabled={savingAdj || !adjForm.contactId}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-1.5 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                {savingAdj ? 'Posting...' : 'Post Ledger Entry'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Per-Currency Collection & Reconciliation Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {summaryByCurrency.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-4 text-xs text-slate-500">
            No payments match the selected filters.
          </div>
        ) : (
          summaryByCurrency.map(([cur, s]) => (
            <div key={cur} className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-semibold text-slate-800">{cur} Collections</span>
                <span className="font-mono-nums">{s.count} payments</span>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div>
                  <div className="text-[11px] text-slate-500">Total Collected</div>
                  <div className="text-sm font-bold font-mono-nums text-slate-950">{formatMoney(s.total, cur)}</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Reconciled</div>
                  <div className="text-sm font-bold font-mono-nums text-emerald-800">
                    {formatMoney(s.reconciled, cur)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Unreconciled</div>
                  <div className="text-sm font-bold font-mono-nums text-amber-700">
                    {formatMoney(s.unreconciled, cur)}
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Payments Table */}
      <div className="print-document bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                <th className="text-left py-2.5 px-3">Date &amp; Time</th>
                <th className="text-left py-2.5 px-3">Receipt / Ref No.</th>
                <th className="text-left py-2.5 px-3">Contact Name</th>
                <th className="text-left py-2.5 px-3">Linked Invoice / Booking</th>
                <th className="text-left py-2.5 px-3">Method &amp; Notes</th>
                <th className="text-left py-2.5 px-3">Cur</th>
                <th className="text-right py-2.5 px-3">Amount</th>
                <th className="text-right py-2.5 px-3">FX Rate</th>
                <th className="text-right py-2.5 px-3">Reconciliation Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-sm text-slate-500">
                    No payments match the selected filters.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.p.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono-nums text-slate-700 whitespace-nowrap">
                      <div>{r.pDate}</div>
                      <div className="text-[11px] text-slate-500">
                        {r.pTime !== '--:--' ? `Time ${r.pTime}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono-nums font-semibold text-slate-900 whitespace-nowrap">
                      {r.receiptOrRef}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">{r.p.customerName}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {r.linkedInv ? (
                        <button
                          type="button"
                          onClick={() => drilldown.onOpenInvoice(r.linkedInv!.id)}
                          className="inline-flex items-center gap-1 font-mono-nums text-emerald-800 hover:underline"
                        >
                          {r.linkedDocLabel}
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      ) : (
                        <span className="font-mono-nums text-slate-600">{r.linkedDocLabel}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">
                      <div className="whitespace-nowrap">{formatMethod(r.p.method)}</div>
                      {(r.p.notes || r.p.recordedByName) && (
                        <div className="text-[11px] text-slate-500 max-w-[200px] truncate">
                          {[r.p.notes, r.p.recordedByName ? `By ${r.p.recordedByName}` : ''].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono-nums text-slate-700">{r.cur}</td>
                    <td className="py-2.5 px-3 text-right font-mono-nums font-semibold text-emerald-800 whitespace-nowrap">
                      {formatMoney(r.p.amount, r.cur)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-nums text-slate-600">{r.fx}</td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handleTogglePaymentReconciled(r.p)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border ${
                          r.p.reconciled
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {r.p.reconciled ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            Reconciled
                          </>
                        ) : (
                          <>
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                            Unreconciled
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Ledger Adjustments Reconciliation Table (if any adjustments exist) */}
      {adjustments.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              Credit Notes, Refunds, Fees &amp; Supplier Settlements
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                  <th className="text-left py-2.5 px-3">Date</th>
                  <th className="text-left py-2.5 px-3">Reference</th>
                  <th className="text-left py-2.5 px-3">Contact</th>
                  <th className="text-left py-2.5 px-3">Category</th>
                  <th className="text-left py-2.5 px-3">Reason</th>
                  <th className="text-right py-2.5 px-3">Amount</th>
                  <th className="text-right py-2.5 px-3">Reconciliation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {adjustments.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-mono-nums text-slate-600">{a.issueDate}</td>
                    <td className="py-2.5 px-3 font-mono-nums font-medium text-slate-900">{a.reference}</td>
                    <td className="py-2.5 px-3 text-slate-800">{a.contactName}</td>
                    <td className="py-2.5 px-3 capitalize text-slate-600">{a.adjustmentType.replace('_', ' ')}</td>
                    <td className="py-2.5 px-3 text-slate-600">{a.reason || '-'}</td>
                    <td className="py-2.5 px-3 text-right font-mono-nums font-semibold text-slate-900">
                      {formatMoney(a.amount, a.currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => void handleToggleAdjReconciled(a)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border ${
                          a.reconciled
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {a.reconciled ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            Reconciled
                          </>
                        ) : (
                          <>
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                            Unreconciled
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
