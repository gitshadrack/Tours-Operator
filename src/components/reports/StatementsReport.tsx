import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Download, FileSpreadsheet, Printer, RotateCcw } from 'lucide-react';
import {
  AdjustmentType,
  Booking,
  Contact,
  ContactType,
  CurrencyCode,
  formatMoney,
  formatPaymentTimestamp,
  Invoice,
  LedgerAdjustment,
  LedgerEntry,
  Payment,
  Tenant,
  TripExpense,
  Voucher,
} from '../../types';
import { exportStatementToPdf } from '../../utils/pdfExport';
import { exportReportToCsv } from '../../utils/reportExports';
import { ReportDrilldownHandlers } from './reportTypes';

interface StatementsReportProps {
  tenant: Tenant;
  contacts: Contact[];
  invoices: Invoice[];
  payments: Payment[];
  vouchers: Voucher[];
  bookings: Booking[];
  tripExpenses: TripExpense[];
  adjustments: LedgerAdjustment[];
  initialContactId?: string | null;
  initialCurrency?: CurrencyCode | null;
  drilldown: ReportDrilldownHandlers;
}

interface RichLedgerRow extends LedgerEntry {
  txTypeLabel: string;
  bookingGuestRef: string;
  drillType?: 'invoice' | 'voucher' | 'booking';
  drillId?: string;
}

export const StatementsReport: React.FC<StatementsReportProps> = ({
  tenant,
  contacts,
  invoices,
  payments,
  vouchers,
  bookings,
  tripExpenses,
  adjustments,
  initialContactId,
  initialCurrency,
  drilldown,
}) => {
  const initialContact = useMemo(
    () => contacts.find((c) => c.id === initialContactId) || contacts[0] || null,
    [contacts, initialContactId]
  );

  const [contactTypeFilter, setContactTypeFilter] = useState<ContactType>(
    initialContact?.type || 'client'
  );
  const [selectedContactId, setSelectedContactId] = useState<string>(initialContact?.id || '');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [currencyFilter, setCurrencyFilter] = useState<CurrencyCode>(
    initialCurrency || initialContact?.currency || tenant.currency
  );
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);

  useEffect(() => {
    if (initialContactId) {
      const found = contacts.find((c) => c.id === initialContactId);
      if (found) {
        setContactTypeFilter(found.type);
        setSelectedContactId(found.id);
        setCurrencyFilter(initialCurrency || found.currency);
      }
    }
  }, [initialContactId, initialCurrency, contacts]);

  const filteredContacts = useMemo(
    () => contacts.filter((c) => c.type === contactTypeFilter),
    [contacts, contactTypeFilter]
  );

  const activeContact = useMemo(() => {
    return (
      filteredContacts.find((c) => c.id === selectedContactId) ||
      filteredContacts[0] ||
      null
    );
  }, [filteredContacts, selectedContactId]);

  const bookingMap = useMemo(() => {
    const map = new Map<string, Booking>();
    for (const b of bookings) map.set(b.id, b);
    return map;
  }, [bookings]);

  const invoiceMap = useMemo(() => {
    const map = new Map<string, Invoice>();
    for (const inv of invoices) map.set(inv.id, inv);
    return map;
  }, [invoices]);

  // Separate running balance summary across all currencies for the active contact
  const multiCurrencySummary = useMemo(() => {
    if (!activeContact) return [];
    const currencies: CurrencyCode[] = ['USD', 'KES', 'EUR'];
    const out: Array<{ currency: CurrencyCode; balance: number }> = [];

    for (const cur of currencies) {
      let debit = 0;
      let credit = 0;

      if (activeContact.currency === cur && activeContact.openingBalance !== 0) {
        if (activeContact.openingBalance > 0) debit += activeContact.openingBalance;
        else credit += Math.abs(activeContact.openingBalance);
      }

      if (activeContact.type === 'client') {
        const matchedInvs = invoices.filter(
          (i) =>
            i.status !== 'cancelled' &&
            i.currency === cur &&
            (branchFilter === 'ALL' || (i.branchCode || 'ATS') === branchFilter) &&
            (i.clientId === activeContact.id ||
              (activeContact.email && i.customerEmail.toLowerCase() === activeContact.email.toLowerCase()))
        );
        debit += matchedInvs.reduce((s, i) => s + i.totalDue, 0);

        const matchedPays = payments.filter((p) => {
          const linked = invoiceMap.get(p.invoiceId);
          const pCur = p.currency || linked?.currency || activeContact.currency;
          const pBranch = linked?.branchCode || 'ATS';
          return (
            pCur === cur &&
            (branchFilter === 'ALL' || pBranch === branchFilter) &&
            ((activeContact.email && p.customerEmail.toLowerCase() === activeContact.email.toLowerCase()) ||
              matchedInvs.some((inv) => inv.id === p.invoiceId))
          );
        });
        credit += matchedPays.reduce((s, p) => s + p.amount, 0);
      } else {
        const matchedVouchers = vouchers.filter(
          (v) =>
            v.requestStatus !== 'CANCELLED' &&
            (v.supplierCurrency || activeContact.currency) === cur &&
            (branchFilter === 'ALL' || (v.branchCode || v.unit || 'ATS') === branchFilter) &&
            (v.supplierId === activeContact.id ||
              v.toRecipient.toLowerCase().includes(activeContact.name.toLowerCase()))
        );
        for (const v of matchedVouchers) {
          debit += v.supplierCost || 0;
          credit += v.supplierPaidAmount || 0;
        }

        const matchedExp = tripExpenses.filter(
          (e) => e.supplierId === activeContact.id && e.currency === cur
        );
        for (const e of matchedExp) {
          debit += e.amount;
          if (e.paymentStatus === 'paid') credit += e.amount;
        }
      }

      const matchedAdjs = adjustments.filter(
        (a) => a.contactId === activeContact.id && a.currency === cur
      );
      for (const a of matchedAdjs) {
        const isCredit =
          a.adjustmentType === 'credit_note' ||
          a.adjustmentType === 'refund' ||
          a.adjustmentType === 'supplier_settlement';
        if (isCredit) credit += a.amount;
        else debit += a.amount;
      }

      if (cur === activeContact.currency || debit > 0 || credit > 0) {
        out.push({ currency: cur, balance: Number((debit - credit).toFixed(2)) });
      }
    }
    return out;
  }, [activeContact, branchFilter, invoices, invoiceMap, payments, vouchers, tripExpenses, adjustments]);

  // Build full chronological movements, then compute Opening Balance as of dateFrom and period rows
  const { openingAsOfStart, ledgerRows, periodDebits, periodCredits, closingBalance } = useMemo(() => {
    if (!activeContact) {
      return {
        openingAsOfStart: 0,
        ledgerRows: [] as RichLedgerRow[],
        periodDebits: 0,
        periodCredits: 0,
        closingBalance: 0,
      };
    }

    const baseOpening =
      activeContact.currency === currencyFilter ? Number(activeContact.openingBalance || 0) : 0;

    const allEvents: Array<Omit<RichLedgerRow, 'runningBalance'>> = [];

    if (activeContact.type === 'client') {
      const matchedInvoices = invoices.filter(
        (inv) =>
          inv.status !== 'cancelled' &&
          inv.currency === currencyFilter &&
          (branchFilter === 'ALL' || (inv.branchCode || 'ATS') === branchFilter) &&
          (inv.clientId === activeContact.id ||
            (activeContact.email && inv.customerEmail.toLowerCase() === activeContact.email.toLowerCase()))
      );

      for (const inv of matchedInvoices) {
        const bk = inv.bookingId ? bookingMap.get(inv.bookingId) : undefined;
        const txTypeLabel =
          inv.invoiceType === 'Tax Invoice'
            ? 'Tax Invoice'
            : inv.invoiceType === 'Proforma'
              ? 'Proforma Invoice'
              : 'Advance Invoice';
        allEvents.push({
          date: inv.issueDate,
          reference: inv.lpoNo ? `${inv.invoiceNo} / ${inv.lpoNo}` : inv.invoiceNo,
          type: 'Invoice',
          txTypeLabel,
          bookingGuestRef: bk ? `${bk.bookingRef} · ${bk.favourOf}` : inv.lpoNo || '-',
          description: inv.serviceRenderedSummary || `${txTypeLabel} ${inv.invoiceNo}`,
          debit: inv.totalDue,
          credit: 0,
          fxNote:
            inv.fxRateToBase && inv.fxRateToBase !== 1
              ? `1 ${inv.currency}=${inv.fxRateToBase} ${tenant.currency}`
              : undefined,
          drillType: 'invoice',
          drillId: inv.id,
        });
      }

      const matchedPayments = payments.filter((p) => {
        const linked = invoiceMap.get(p.invoiceId);
        const pCur = p.currency || linked?.currency || activeContact.currency;
        const pBranch = linked?.branchCode || 'ATS';
        return (
          pCur === currencyFilter &&
          (branchFilter === 'ALL' || pBranch === branchFilter) &&
          ((activeContact.email && p.customerEmail.toLowerCase() === activeContact.email.toLowerCase()) ||
            matchedInvoices.some((inv) => inv.id === p.invoiceId))
        );
      });

      for (const pay of matchedPayments) {
        const linkedInv = invoiceMap.get(pay.invoiceId);
        const bk = linkedInv?.bookingId ? bookingMap.get(linkedInv.bookingId) : undefined;
        const ts = formatPaymentTimestamp(pay);
        const payDate = ts.date !== '-' ? ts.date : new Date().toISOString().slice(0, 10);
        let fxVarianceLabel: string | undefined;
        if (linkedInv && pay.fxRateToBase && linkedInv.fxRateToBase && pay.fxRateToBase !== linkedInv.fxRateToBase) {
          const fxDiff = Number(((pay.fxRateToBase - linkedInv.fxRateToBase) * pay.amount).toFixed(2));
          fxVarianceLabel = `FX Diff: ${fxDiff >= 0 ? '+' : ''}${formatMoney(fxDiff, tenant.currency)}`;
        }
        allEvents.push({
          date: payDate,
          reference: pay.receiptNo || pay.reference,
          type: 'Payment',
          txTypeLabel: ts.time !== '--:--' ? `Payment (${ts.time})` : 'Payment/Receipt',
          bookingGuestRef: bk ? `${bk.bookingRef} · ${bk.favourOf}` : pay.invoiceNo,
          description: `${pay.method.replace('_', ' ').toUpperCase()} · Ref ${pay.reference} (${pay.invoiceNo})${pay.notes ? ` · ${pay.notes}` : ''}`,
          debit: 0,
          credit: pay.amount,
          fxNote: fxVarianceLabel,
          reconciled: pay.reconciled,
          drillType: linkedInv ? 'invoice' : undefined,
          drillId: linkedInv?.id,
        });
      }
    } else {
      const matchedVouchers = vouchers.filter(
        (v) =>
          v.requestStatus !== 'CANCELLED' &&
          (v.supplierCurrency || activeContact.currency) === currencyFilter &&
          (branchFilter === 'ALL' || (v.branchCode || v.unit || 'ATS') === branchFilter) &&
          (v.supplierId === activeContact.id ||
            v.toRecipient.toLowerCase().includes(activeContact.name.toLowerCase()))
      );

      for (const v of matchedVouchers) {
        const bk = v.bookingId ? bookingMap.get(v.bookingId) : undefined;
        const vDate = v.dateRequiredIn || v.confirmationDate || new Date().toISOString().slice(0, 10);
        allEvents.push({
          date: vDate,
          reference: `VCH-${v.voucherNo}`,
          type: 'Voucher',
          txTypeLabel: 'Voucher/Bill',
          bookingGuestRef: bk ? `${bk.bookingRef} · ${v.favourOf}` : v.favourOf,
          description: `${v.actionType} · ${v.nights || 0}N · ${v.mealPlan}${v.confirmationRef ? ` · Ref ${v.confirmationRef}` : ''}`,
          debit: v.supplierCost || 0,
          credit: v.supplierPaidAmount || 0,
          drillType: 'voucher',
          drillId: v.id,
        });
      }

      const matchedExpenses = tripExpenses.filter(
        (e) => e.supplierId === activeContact.id && e.currency === currencyFilter
      );
      for (const e of matchedExpenses) {
        const bk = e.bookingId ? bookingMap.get(e.bookingId) : undefined;
        if (branchFilter !== 'ALL' && bk && (bk.branchCode || 'ATS') !== branchFilter) continue;
        allEvents.push({
          date: e.expenseDate,
          reference: e.reference || e.bookingRef || '-',
          type: 'Expense',
          txTypeLabel: 'Expense',
          bookingGuestRef: bk ? `${bk.bookingRef} · ${bk.favourOf}` : e.bookingRef || '-',
          description: `${e.category}: ${e.description}`,
          debit: e.amount,
          credit: e.paymentStatus === 'paid' ? e.amount : 0,
          drillType: e.bookingId ? 'booking' : undefined,
          drillId: e.bookingId || undefined,
        });
      }
    }

    const matchedAdjs = adjustments.filter(
      (a) => a.contactId === activeContact.id && a.currency === currencyFilter
    );
    for (const a of matchedAdjs) {
      const bk = a.bookingId ? bookingMap.get(a.bookingId) : undefined;
      if (branchFilter !== 'ALL' && bk && (bk.branchCode || 'ATS') !== branchFilter) continue;
      const isCredit =
        a.adjustmentType === 'credit_note' ||
        a.adjustmentType === 'refund' ||
        a.adjustmentType === 'supplier_settlement';
      const typeMap: Record<AdjustmentType, { type: LedgerEntry['type']; label: string }> = {
        credit_note: { type: 'Credit Note', label: 'Credit Note' },
        refund: { type: 'Refund', label: 'Adjustment' },
        amendment_fee: { type: 'Fee', label: 'Adjustment' },
        cancellation_fee: { type: 'Fee', label: 'Adjustment' },
        supplier_settlement: { type: 'Settlement', label: 'Payment/Receipt' },
      };
      allEvents.push({
        date: a.issueDate,
        reference: a.reference,
        type: typeMap[a.adjustmentType].type,
        txTypeLabel: typeMap[a.adjustmentType].label,
        bookingGuestRef: bk ? `${bk.bookingRef} · ${bk.favourOf}` : '-',
        description: `${a.adjustmentType.replace('_', ' ')} — ${a.reason || 'Ledger Adjustment'}`,
        debit: isCredit ? 0 : a.amount,
        credit: isCredit ? a.amount : 0,
        reconciled: a.reconciled,
        drillType: a.bookingId ? 'booking' : a.invoiceId ? 'invoice' : undefined,
        drillId: a.bookingId || a.invoiceId || undefined,
      });
    }

    allEvents.sort((a, b) => a.date.localeCompare(b.date));

    // Calculate Opening Balance as of Start Date
    let priorBalance = baseOpening;
    const inPeriod: Array<Omit<RichLedgerRow, 'runningBalance'>> = [];

    for (const ev of allEvents) {
      if (dateFrom && ev.date < dateFrom) {
        priorBalance = Number((priorBalance + ev.debit - ev.credit).toFixed(2));
        continue;
      }
      if (dateTo && ev.date > dateTo) continue;
      inPeriod.push(ev);
    }

    let running = priorBalance;
    const finalRows: RichLedgerRow[] = [];

    if (priorBalance !== 0 || (dateFrom && baseOpening === 0)) {
      finalRows.push({
        date: dateFrom || 'Inception',
        reference: 'OPEN-BAL',
        type: 'Opening',
        txTypeLabel: 'Opening Balance',
        bookingGuestRef: '-',
        description: dateFrom ? `Opening Balance Brought Forward (${dateFrom})` : 'Opening Account Balance',
        debit: priorBalance > 0 ? priorBalance : 0,
        credit: priorBalance < 0 ? Math.abs(priorBalance) : 0,
        runningBalance: priorBalance,
      });
    }

    let sumDebits = 0;
    let sumCredits = 0;
    for (const ev of inPeriod) {
      sumDebits = Number((sumDebits + ev.debit).toFixed(2));
      sumCredits = Number((sumCredits + ev.credit).toFixed(2));
      running = Number((running + ev.debit - ev.credit).toFixed(2));
      finalRows.push({ ...ev, runningBalance: running });
    }

    return {
      openingAsOfStart: priorBalance,
      ledgerRows: finalRows,
      periodDebits: sumDebits,
      periodCredits: sumCredits,
      closingBalance: running,
    };
  }, [activeContact, currencyFilter, branchFilter, dateFrom, dateTo, invoices, invoiceMap, payments, vouchers, tripExpenses, adjustments, bookingMap, tenant.currency]);

  const handleDownloadPdf = async () => {
    if (!activeContact) return;
    setExportingPdf(true);
    try {
      await exportStatementToPdf(tenant, activeContact, ledgerRows, currencyFilter, dateFrom, dateTo);
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportCsv = () => {
    if (!activeContact) return;
    const headers = [
      'Date',
      'Transaction Type',
      'Reference No.',
      'Booking / Guest Reference',
      'Description / Service Rendered',
      `Debit (${currencyFilter})`,
      `Credit (${currencyFilter})`,
      `Running Balance (${currencyFilter})`,
    ];
    const rows = ledgerRows.map((r) => [
      r.date,
      r.txTypeLabel,
      r.reference,
      r.bookingGuestRef,
      r.description,
      r.debit > 0 ? r.debit.toFixed(2) : '0.00',
      r.credit > 0 ? r.credit.toFixed(2) : '0.00',
      r.runningBalance.toFixed(2),
    ]);
    const summaryRows = [
      ['Opening Balance', openingAsOfStart.toFixed(2)],
      ['Total Debits', periodDebits.toFixed(2)],
      ['Total Credits', periodCredits.toFixed(2)],
      ['Closing Balance', closingBalance.toFixed(2)],
    ];
    exportReportToCsv(
      `Statement_${activeContact.name.replace(/[^a-zA-Z0-9]/g, '_')}_${currencyFilter}.csv`,
      headers,
      rows,
      summaryRows
    );
  };

  const resetFilters = () => {
    setBranchFilter('ALL');
    setDateFrom('');
    setDateTo('');
    if (activeContact) setCurrencyFilter(activeContact.currency);
  };

  return (
    <div className="space-y-5">
      {/* Filter Bar */}
      <div className="no-print bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-950 font-display">
              Customer &amp; Supplier Statements (Ledger Report)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Chronological single-currency ledger with opening balance, debits/credits, running balance, and document drill-down.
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
              disabled={!activeContact}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!activeContact}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={!activeContact || exportingPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              {exportingPdf ? 'Exporting...' : 'Export PDF'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Contact Type</label>
            <div className="flex gap-1 p-0.5 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setContactTypeFilter('client')}
                className={`flex-1 py-1.5 text-xs font-medium rounded ${
                  contactTypeFilter === 'client' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                Clients
              </button>
              <button
                type="button"
                onClick={() => setContactTypeFilter('supplier')}
                className={`flex-1 py-1.5 text-xs font-medium rounded ${
                  contactTypeFilter === 'supplier' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                Suppliers
              </button>
            </div>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Specific {contactTypeFilter === 'client' ? 'Client / Agent' : 'Supplier / Lodge'}
            </label>
            <select
              value={activeContact?.id || ''}
              onChange={(e) => {
                setSelectedContactId(e.target.value);
                const c = contacts.find((x) => x.id === e.target.value);
                if (c) setCurrencyFilter(c.currency);
              }}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              {filteredContacts.length === 0 && <option value="">No contacts found</option>}
              {filteredContacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.category})
                </option>
              ))}
            </select>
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
                  {bu.code}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Currency</label>
            <select
              value={currencyFilter}
              onChange={(e) => setCurrencyFilter(e.target.value as CurrencyCode)}
              className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md bg-white"
            >
              <option value="USD">USD</option>
              <option value="KES">KES</option>
              <option value="EUR">EUR</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">From</label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">To</label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Currency Balance Switchers for Active Contact */}
      {activeContact && multiCurrencySummary.length > 0 && (
        <div className="no-print grid grid-cols-1 sm:grid-cols-3 gap-4">
          {multiCurrencySummary.map((s) => (
            <button
              key={s.currency}
              type="button"
              onClick={() => setCurrencyFilter(s.currency)}
              className={`text-left border rounded-lg p-4 transition-colors ${
                currencyFilter === s.currency
                  ? 'bg-emerald-50/50 border-emerald-800'
                  : 'bg-white border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="text-xs font-medium text-slate-500">
                {s.currency} Account Balance ({activeContact.type === 'client' ? 'Receivable' : 'Payable'})
              </div>
              <div className="text-lg font-bold font-mono-nums text-slate-950 mt-1">
                {formatMoney(s.balance, s.currency)}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Statement Sheet */}
      {!activeContact ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center text-sm text-slate-500">
          Add a Client or Supplier in Contacts to generate chronological ledger statements.
        </div>
      ) : (
        <div className="print-document bg-white border border-slate-200 rounded-lg p-6 sm:p-8 space-y-6">
          {/* Header Info */}
          <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200">
            <div>
              <h3 className="text-lg font-bold text-slate-950">{tenant.name} — Account Statement</h3>
              <p className="text-xs text-slate-500 mt-1">
                {tenant.poBoxAddress} · Tel: {tenant.phone} · PIN: {tenant.taxPin || '-'}
              </p>
            </div>
            <div className="text-right text-xs space-y-0.5">
              <div className="font-bold text-slate-950 text-sm">{activeContact.name}</div>
              <div className="text-slate-600">{activeContact.address || '-'}</div>
              <div className="text-slate-500">
                {activeContact.phone || '-'} · {activeContact.email || '-'}
              </div>
              <div className="font-mono-nums text-slate-500 pt-1">
                Currency: {currencyFilter} · Period: {dateFrom || 'Inception'} to {dateTo || 'Present'}
              </div>
            </div>
          </div>

          {/* Opening / Debits / Credits / Closing Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="border border-slate-200 rounded-md p-3.5">
              <div className="text-[11px] text-slate-500">
                Opening Balance ({dateFrom || 'Start'})
              </div>
              <div className="text-base font-bold font-mono-nums text-slate-900 mt-1">
                {formatMoney(openingAsOfStart, currencyFilter)}
              </div>
            </div>
            <div className="border border-slate-200 rounded-md p-3.5">
              <div className="text-[11px] text-slate-500">Total Debits ({currencyFilter})</div>
              <div className="text-base font-bold font-mono-nums text-slate-900 mt-1">
                {formatMoney(periodDebits, currencyFilter)}
              </div>
            </div>
            <div className="border border-slate-200 rounded-md p-3.5">
              <div className="text-[11px] text-slate-500">Total Credits ({currencyFilter})</div>
              <div className="text-base font-bold font-mono-nums text-emerald-800 mt-1">
                {formatMoney(periodCredits, currencyFilter)}
              </div>
            </div>
            <div className="border border-slate-200 rounded-md p-3.5">
              <div className="text-[11px] text-slate-500">Closing Balance ({currencyFilter})</div>
              <div className="text-base font-bold font-mono-nums text-slate-950 mt-1">
                {formatMoney(closingBalance, currencyFilter)}
              </div>
            </div>
          </div>

          {/* Ledger Table */}
          <div className="overflow-x-auto border border-slate-200 rounded-md">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                  <th className="text-left py-2.5 px-3">Date</th>
                  <th className="text-left py-2.5 px-3">Transaction Type</th>
                  <th className="text-left py-2.5 px-3">Reference No.</th>
                  <th className="text-left py-2.5 px-3">Booking / Guest Ref</th>
                  <th className="text-left py-2.5 px-3">Description / Service Rendered</th>
                  <th className="text-right py-2.5 px-3">Debit</th>
                  <th className="text-right py-2.5 px-3">Credit</th>
                  <th className="text-right py-2.5 px-3">Running Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ledgerRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                      No ledger movements recorded for {activeContact.name} in {currencyFilter}.
                    </td>
                  </tr>
                ) : (
                  ledgerRows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-mono-nums text-slate-600 whitespace-nowrap">{row.date}</td>
                      <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap font-medium">{row.txTypeLabel}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {row.drillType && row.drillId ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (row.drillType === 'invoice') drilldown.onOpenInvoice(row.drillId!);
                              else if (row.drillType === 'voucher') drilldown.onOpenVoucher(row.drillId!);
                              else if (row.drillType === 'booking') drilldown.onOpenBooking(row.drillId!);
                            }}
                            className="inline-flex items-center gap-1 font-mono-nums font-semibold text-emerald-800 hover:underline"
                          >
                            {row.reference}
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        ) : (
                          <span className="font-mono-nums font-medium text-slate-900">{row.reference}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">{row.bookingGuestRef}</td>
                      <td className="py-2.5 px-3 text-slate-800 max-w-[260px]">
                        <div>{row.description}</div>
                        {(row.fxNote || row.reconciled !== undefined) && (
                          <div className="text-[11px] font-mono-nums text-slate-400">
                            {row.fxNote}
                            {row.fxNote && row.reconciled !== undefined ? ' · ' : ''}
                            {row.reconciled !== undefined && (row.reconciled ? 'Reconciled' : 'Unreconciled')}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-nums text-slate-700 whitespace-nowrap">
                        {row.debit > 0 ? formatMoney(row.debit, currencyFilter) : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-nums text-emerald-800 whitespace-nowrap">
                        {row.credit > 0 ? formatMoney(row.credit, currencyFilter) : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-nums font-bold text-slate-950 whitespace-nowrap">
                        {formatMoney(row.runningBalance, currencyFilter)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
