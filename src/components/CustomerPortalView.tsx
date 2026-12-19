import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  MessageSquarePlus,
  Printer,
  Receipt,
  X,
  XCircle,
} from 'lucide-react';
import { apiCreateDoc } from '../api/client';
import {
  Booking,
  BookingRequest,
  BookingRequestType,
  calculateNights,
  computeEffectiveStatus,
  Contact,
  CurrencyCode,
  DEFAULT_PACKAGE_MODULES,
  formatMoney,
  formatPaymentTimestamp,
  generateSafeId,
  Invoice,
  LedgerEntry,
  Payment,
  Tenant,
} from '../types';
import { exportInvoiceToPdf, exportStatementToPdf } from '../utils/pdfExport';
import { exportReportToCsv } from '../utils/reportExports';
import { InvoicePreviewDocument } from './InvoicePreviewDocument';

interface CustomerPortalViewProps {
  userUid: string;
  userEmail: string;
  userContactId?: string;
  tenant?: Tenant;
  clientContacts: Contact[];
  bookings: Booking[];
  invoices: Invoice[];
  payments: Payment[];
  bookingRequests: BookingRequest[];
  initialTenantId?: string | null;
  initialInvoiceId?: string | null;
  isOperatorPreview?: boolean;
  onExitPortal?: () => void;
  onRefresh?: () => Promise<void>;
}

type PortalSection = 'bookings' | 'invoices' | 'statement';

interface ClientScope {
  key: string;
  tenantId: string;
  contactId: string;
  clientName: string;
  clientEmail: string;
  clientAddress: string;
  defaultCurrency: CurrencyCode;
  openingBalance: number;
  agencyName: string;
  agencyLegalName: string;
  agencyAddress: string;
  agencyPhone: string;
  agencyEmail: string;
}

export const CustomerPortalView: React.FC<CustomerPortalViewProps> = ({
  userUid,
  userEmail,
  userContactId,
  tenant,
  clientContacts,
  bookings,
  invoices,
  payments,
  bookingRequests,
  initialTenantId,
  initialInvoiceId,
  isOperatorPreview = false,
  onExitPortal,
  onRefresh,
}) => {
  const normalizedUserEmail = userEmail.trim().toLowerCase();

  // Build strict (business_id, contact_id) scopes.
  // Outside operator preview, enforce contactId or email scoping in-memory alongside server filtering.
  const availableScopes = useMemo<ClientScope[]>(() => {
    const map = new Map<string, ClientScope>();

    const agencyFromTenantOrInvoice = (tid: string) => {
      if (tenant && tenant.id === tid) {
        return {
          agencyName: tenant.name,
          agencyLegalName: tenant.legalName,
          agencyAddress: tenant.poBoxAddress,
          agencyPhone: tenant.phone,
          agencyEmail: tenant.email,
        };
      }
      const snapInv = invoices.find((i) => i.tenantId === tid && i.agencySnapshot?.name);
      return {
        agencyName: snapInv?.agencySnapshot?.name || 'Tour Operator Portal',
        agencyLegalName: snapInv?.agencySnapshot?.legalName || snapInv?.agencySnapshot?.name || 'Tour Operator',
        agencyAddress: snapInv?.agencySnapshot?.address || '',
        agencyPhone: snapInv?.agencySnapshot?.phone || '',
        agencyEmail: snapInv?.agencySnapshot?.email || '',
      };
    };

    const allowedContacts = clientContacts.filter((c) => {
      if (c.type !== 'client') return false;
      if (!isOperatorPreview) {
        if (userContactId) return c.id === userContactId;
        if (c.email.trim().toLowerCase() !== normalizedUserEmail) return false;
      }
      if (tenant && isOperatorPreview && c.tenantId !== tenant.id) return false;
      return true;
    });

    for (const c of allowedContacts) {
      const key = `${c.tenantId}::${c.id}`;
      const ag = agencyFromTenantOrInvoice(c.tenantId);
      map.set(key, {
        key,
        tenantId: c.tenantId,
        contactId: c.id,
        clientName: c.name,
        clientEmail: c.email.trim().toLowerCase(),
        clientAddress: c.address || '',
        defaultCurrency: c.currency || 'USD',
        openingBalance: Number(c.openingBalance) || 0,
        ...ag,
      });
    }

    // Fallback for legacy bookings/invoices without a linked Contact document
    for (const inv of invoices) {
      if (tenant && isOperatorPreview && inv.tenantId !== tenant.id) continue;
      if (!isOperatorPreview && inv.customerEmail.trim().toLowerCase() !== normalizedUserEmail) continue;
      const cid = inv.clientId || `email:${inv.customerEmail.trim().toLowerCase()}`;
      const hasContactScope = Array.from(map.values()).some(
        (s) =>
          s.tenantId === inv.tenantId &&
          (s.contactId === cid || (!inv.clientId && s.clientEmail === inv.customerEmail.trim().toLowerCase()))
      );
      if (!hasContactScope) {
        const key = `${inv.tenantId}::${cid}`;
        const ag = agencyFromTenantOrInvoice(inv.tenantId);
        map.set(key, {
          key,
          tenantId: inv.tenantId,
          contactId: cid,
          clientName: inv.customerName || inv.customerEmail,
          clientEmail: inv.customerEmail.trim().toLowerCase(),
          clientAddress: inv.customerAddress || '',
          defaultCurrency: inv.currency || 'USD',
          openingBalance: 0,
          ...ag,
        });
      }
    }

    for (const b of bookings) {
      if (tenant && isOperatorPreview && b.tenantId !== tenant.id) continue;
      if (!isOperatorPreview && b.clientEmail.trim().toLowerCase() !== normalizedUserEmail) continue;
      const cid = b.clientId || `email:${b.clientEmail.trim().toLowerCase()}`;
      const hasContactScope = Array.from(map.values()).some(
        (s) =>
          s.tenantId === b.tenantId &&
          (s.contactId === cid || (!b.clientId && s.clientEmail === b.clientEmail.trim().toLowerCase()))
      );
      if (!hasContactScope) {
        const key = `${b.tenantId}::${cid}`;
        const ag = agencyFromTenantOrInvoice(b.tenantId);
        map.set(key, {
          key,
          tenantId: b.tenantId,
          contactId: cid,
          clientName: b.clientName || b.clientEmail,
          clientEmail: b.clientEmail.trim().toLowerCase(),
          clientAddress: '',
          defaultCurrency: tenant?.currency || 'USD',
          openingBalance: 0,
          ...ag,
        });
      }
    }

    return Array.from(map.values());
  }, [clientContacts, bookings, invoices, tenant, isOperatorPreview, normalizedUserEmail]);

  const resolveInitialScopeKey = (): string => {
    if (initialInvoiceId) {
      const targetInv = invoices.find((i) => i.id === initialInvoiceId);
      if (targetInv) {
        const match = availableScopes.find(
          (s) =>
            s.tenantId === targetInv.tenantId &&
            (s.contactId === targetInv.clientId ||
              (!targetInv.clientId && s.clientEmail === targetInv.customerEmail.trim().toLowerCase()))
        );
        if (match) return match.key;
      }
    }
    if (initialTenantId) {
      const match = availableScopes.find((s) => s.tenantId === initialTenantId);
      if (match) return match.key;
    }
    return availableScopes[0]?.key || '';
  };

  const [selectedScopeKey, setSelectedScopeKey] = useState<string>(resolveInitialScopeKey);
  const [activeTab, setActiveTab] = useState<PortalSection>(initialInvoiceId ? 'invoices' : 'bookings');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>(initialInvoiceId || '');
  const [statementCurrency, setStatementCurrency] = useState<CurrencyCode>('USD');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Optional Request Amendment / Cancellation modal state
  const [requestBooking, setRequestBooking] = useState<Booking | null>(null);
  const [requestType, setRequestType] = useState<BookingRequestType>('amendment');
  const [preferredDates, setPreferredDates] = useState('');
  const [requestMessage, setRequestMessage] = useState('');
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [requestFeedback, setRequestFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (initialInvoiceId) {
      setSelectedInvoiceId(initialInvoiceId);
      setActiveTab('invoices');
      const targetInv = invoices.find((i) => i.id === initialInvoiceId);
      if (targetInv) {
        const match = availableScopes.find(
          (s) =>
            s.tenantId === targetInv.tenantId &&
            (s.contactId === targetInv.clientId ||
              (!targetInv.clientId && s.clientEmail === targetInv.customerEmail.trim().toLowerCase()))
        );
        if (match) setSelectedScopeKey(match.key);
      }
    }
  }, [initialInvoiceId, invoices, availableScopes]);

  useEffect(() => {
    if (!availableScopes.some((s) => s.key === selectedScopeKey)) {
      setSelectedScopeKey(availableScopes[0]?.key || '');
    }
  }, [availableScopes, selectedScopeKey]);

  const activeScope = useMemo(
    () => availableScopes.find((s) => s.key === selectedScopeKey) || availableScopes[0] || null,
    [availableScopes, selectedScopeKey]
  );

  // Strict single-client data slices filtered by BOTH business_id (tenantId) and contact_id (clientId)
  const scopedBookings = useMemo(() => {
    if (!activeScope) return [];
    return bookings
      .filter((b) => {
        if (b.tenantId !== activeScope.tenantId) return false;
        if (b.clientId) return b.clientId === activeScope.contactId;
        return Boolean(activeScope.clientEmail) && b.clientEmail.trim().toLowerCase() === activeScope.clientEmail;
      })
      .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
  }, [bookings, activeScope]);

  const scopedInvoices = useMemo(() => {
    if (!activeScope) return [];
    return invoices
      .filter((i) => {
        if (i.tenantId !== activeScope.tenantId) return false;
        if (i.clientId) return i.clientId === activeScope.contactId;
        return Boolean(activeScope.clientEmail) && i.customerEmail.trim().toLowerCase() === activeScope.clientEmail;
      })
      .sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || ''));
  }, [invoices, activeScope]);

  const scopedPayments = useMemo(() => {
    if (!activeScope) return [];
    const scopedInvIds = new Set(scopedInvoices.map((i) => i.id));
    return payments
      .filter((p) => {
        if (p.tenantId !== activeScope.tenantId) return false;
        if (p.status === 'failed') return false;
        if (scopedInvIds.has(p.invoiceId)) return true;
        if (p.allocations?.some((a) => scopedInvIds.has(a.invoiceId))) return true;
        return false;
      })
      .sort((a, b) => (a.paymentDate || '').localeCompare(b.paymentDate || ''));
  }, [payments, scopedInvoices, activeScope]);

  const scopedRequests = useMemo(() => {
    if (!activeScope) return [];
    return bookingRequests.filter((r) => {
      if (r.tenantId !== activeScope.tenantId) return false;
      if (r.clientId) return r.clientId === activeScope.contactId;
      return Boolean(activeScope.clientEmail) && r.clientEmail.trim().toLowerCase() === activeScope.clientEmail;
    });
  }, [bookingRequests, activeScope]);

  const selectedInvoice = useMemo(
    () => scopedInvoices.find((i) => i.id === selectedInvoiceId) || scopedInvoices[0] || null,
    [scopedInvoices, selectedInvoiceId]
  );

  // Per-currency invoice summary totals (never mixed)
  const invoiceCurrencySummaries = useMemo(() => {
    const map = new Map<CurrencyCode, { billed: number; paid: number; balance: number; count: number }>();
    for (const inv of scopedInvoices) {
      if (inv.status === 'cancelled') continue;
      const cur = inv.currency || 'USD';
      const entry = map.get(cur) || { billed: 0, paid: 0, balance: 0, count: 0 };
      entry.billed += inv.totalDue;
      entry.paid += inv.paidAmount;
      entry.balance += Math.max(0, inv.totalDue - inv.paidAmount);
      entry.count += 1;
      map.set(cur, entry);
    }
    return Array.from(map.entries()).map(([currency, vals]) => ({
      currency,
      billed: Number(vals.billed.toFixed(2)),
      paid: Number(vals.paid.toFixed(2)),
      balance: Number(vals.balance.toFixed(2)),
      count: vals.count,
    }));
  }, [scopedInvoices]);

  // Per-currency running balance summaries for Account Statement
  const statementCurrencies = useMemo(() => {
    if (!activeScope) return [];
    const currencies: CurrencyCode[] = ['USD', 'KES', 'EUR'];
    const invMap = new Map(scopedInvoices.map((i) => [i.id, i]));
    const out: Array<{ currency: CurrencyCode; billed: number; paid: number; balance: number }> = [];

    for (const cur of currencies) {
      let debit = 0;
      let credit = 0;
      let hasActivity = false;

      if (activeScope.defaultCurrency === cur && activeScope.openingBalance !== 0) {
        hasActivity = true;
        if (activeScope.openingBalance > 0) debit += activeScope.openingBalance;
        else credit += Math.abs(activeScope.openingBalance);
      }

      for (const inv of scopedInvoices) {
        if (inv.status !== 'cancelled' && inv.currency === cur) {
          hasActivity = true;
          debit += inv.totalDue;
        }
      }

      for (const p of scopedPayments) {
        const linked = invMap.get(p.invoiceId);
        const pCur = p.currency || linked?.currency || activeScope.defaultCurrency;
        if (pCur === cur) {
          hasActivity = true;
          credit += p.amount;
        }
      }

      if (hasActivity || cur === activeScope.defaultCurrency) {
        out.push({
          currency: cur,
          billed: Number(debit.toFixed(2)),
          paid: Number(credit.toFixed(2)),
          balance: Number((debit - credit).toFixed(2)),
        });
      }
    }
    return out;
  }, [activeScope, scopedInvoices, scopedPayments]);

  useEffect(() => {
    if (statementCurrencies.length > 0 && !statementCurrencies.some((c) => c.currency === statementCurrency)) {
      setStatementCurrency(statementCurrencies[0].currency);
    }
  }, [statementCurrencies, statementCurrency]);

  // Chronological Statement Ledger for the active (business_id, contact_id) and selected currency
  const ledgerRows = useMemo<LedgerEntry[]>(() => {
    if (!activeScope) return [];
    const invMap = new Map(scopedInvoices.map((i) => [i.id, i]));
    const raw: Array<Omit<LedgerEntry, 'runningBalance'>> = [];

    if (activeScope.defaultCurrency === statementCurrency && activeScope.openingBalance !== 0) {
      raw.push({
        date: dateFrom || '0000-01-01',
        reference: 'OPENING',
        type: 'Opening',
        description: 'Opening Account Balance',
        debit: activeScope.openingBalance > 0 ? activeScope.openingBalance : 0,
        credit: activeScope.openingBalance < 0 ? Math.abs(activeScope.openingBalance) : 0,
      });
    }

    for (const inv of scopedInvoices) {
      if (inv.status === 'cancelled' || inv.currency !== statementCurrency) continue;
      raw.push({
        date: inv.issueDate,
        reference: inv.invoiceNo,
        type: 'Invoice',
        description: `${inv.invoiceType || 'Advance'} Invoice${inv.lpoNo ? ` (LPO ${inv.lpoNo})` : ''} — ${inv.serviceRenderedSummary}`,
        debit: inv.totalDue,
        credit: 0,
      });
    }

    for (const p of scopedPayments) {
      const linked = invMap.get(p.invoiceId);
      const pCur = p.currency || linked?.currency || activeScope.defaultCurrency;
      if (pCur !== statementCurrency) continue;
      const ts = formatPaymentTimestamp(p);
      raw.push({
        date: ts.date !== '-' ? ts.date : linked?.issueDate || new Date().toISOString().slice(0, 10),
        reference: p.receiptNo || p.reference,
        type: 'Payment',
        description: `Payment (${p.method.replace('_', ' ').toUpperCase()}${ts.time !== '--:--' ? ` at ${ts.time}` : ''}) for ${p.invoiceNo}${p.notes ? ` · ${p.notes}` : ''}`,
        debit: 0,
        credit: p.amount,
      });
    }

    raw.sort((a, b) => a.date.localeCompare(b.date));

    let running = 0;
    const rows: LedgerEntry[] = [];
    for (const item of raw) {
      if (item.type !== 'Opening') {
        if (dateFrom && item.date < dateFrom) {
          running += item.debit - item.credit;
          continue;
        }
        if (dateTo && item.date > dateTo) continue;
      }
      running = Number((running + item.debit - item.credit).toFixed(2));
      rows.push({
        ...item,
        date: item.type === 'Opening' ? (dateFrom || 'Opening') : item.date,
        runningBalance: running,
      });
    }
    return rows;
  }, [activeScope, scopedInvoices, scopedPayments, statementCurrency, dateFrom, dateTo]);

  const handleOpenRequestModal = (booking: Booking) => {
    setRequestBooking(booking);
    setRequestType('amendment');
    setPreferredDates('');
    setRequestMessage('');
    setRequestFeedback(null);
  };

  const handleSubmitBookingRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeScope || !requestBooking || !requestMessage.trim()) return;
    setSubmittingRequest(true);
    setRequestFeedback(null);

    const requestId = generateSafeId('breq');
    const payload = {
      id: requestId,
      tenantId: activeScope.tenantId,
      bookingId: requestBooking.id,
      bookingRef: requestBooking.bookingRef.slice(0, 40),
      clientId: activeScope.contactId.startsWith('email:') ? '' : activeScope.contactId.slice(0, 128),
      clientName: activeScope.clientName.slice(0, 160),
      clientEmail: (requestBooking.clientEmail || activeScope.clientEmail || normalizedUserEmail).toLowerCase().slice(0, 160),
      requestType,
      preferredDates: preferredDates.trim().slice(0, 120),
      message: requestMessage.trim().slice(0, 800),
      status: 'pending' as const,
      staffNotes: '',
      requestedByUid: userUid,
    };

    try {
      await apiCreateDoc('bookingRequests', payload);
      await onRefresh?.();
      setRequestFeedback({
        type: 'ok',
        text: `Your ${requestType} request for booking ${requestBooking.bookingRef} has been sent to ${activeScope.agencyName} for review.`,
      });
      setRequestBooking(null);
    } catch (err) {
      setRequestFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit request right now. Please try again.',
      });
    } finally {
      setSubmittingRequest(false);
    }
  };

  const handleExportStatementPdf = async () => {
    if (!activeScope) return;
    const pseudoTenant: Tenant = tenant && tenant.id === activeScope.tenantId
      ? tenant
      : {
          id: activeScope.tenantId,
          name: activeScope.agencyName,
          legalName: activeScope.agencyLegalName,
          poBoxAddress: activeScope.agencyAddress,
          voucherAddress: activeScope.agencyAddress,
          phone: activeScope.agencyPhone,
          email: activeScope.agencyEmail,
          taxPin: '',
          defaultClause: '',
          businessUnits: [],
          currency: statementCurrency,
          isActive: true,
          packageId: 'growth',
          packageName: 'Professional Safari ERP',
          plan: 'growth',
          subscriptionStatus: 'Active',
          billingCycle: 'monthly',
          maxBusinessUnits: 3,
          maxUsers: 12,
          monthlyDocLimit: 300,
          enabledModules: DEFAULT_PACKAGE_MODULES,
          trialEndsAt: '',
          currentPeriodEnd: '',
          ownerUid: '',
          ownerEmail: '',
        };
    const pseudoContact: Contact = {
      id: activeScope.contactId,
      tenantId: activeScope.tenantId,
      type: 'client',
      category: 'Client',
      name: activeScope.clientName,
      email: activeScope.clientEmail,
      phone: '',
      address: activeScope.clientAddress,
      taxPin: '',
      currency: activeScope.defaultCurrency,
      openingBalance: activeScope.openingBalance,
      creditLimit: 0,
      notes: '',
      createdBy: '',
    };
    await exportStatementToPdf(
      pseudoTenant,
      pseudoContact,
      ledgerRows,
      statementCurrency,
      dateFrom,
      dateTo
    );
  };

  const handleExportStatementCsv = () => {
    if (!activeScope) return;
    const headers = ['Date', 'Reference', 'Type', 'Description', `Debit (${statementCurrency})`, `Credit (${statementCurrency})`, `Running Balance (${statementCurrency})`];
    const rows = ledgerRows.map((r) => [
      r.date,
      r.reference,
      r.type,
      r.description,
      r.debit > 0 ? r.debit.toFixed(2) : '0.00',
      r.credit > 0 ? r.credit.toFixed(2) : '0.00',
      r.runningBalance.toFixed(2),
    ]);
    const closing = ledgerRows.length > 0 ? ledgerRows[ledgerRows.length - 1].runningBalance.toFixed(2) : '0.00';
    exportReportToCsv(
      `Account_Statement_${activeScope.clientName.replace(/[^a-zA-Z0-9]/g, '_')}_${statementCurrency}`,
      headers,
      rows,
      [['Closing Balance', '', '', activeScope.clientName, '', '', `${closing} ${statementCurrency}`]]
    );
  };

  if (!activeScope) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-10 text-center max-w-2xl mx-auto">
        <h3 className="text-base font-semibold text-slate-900">No Client Account Records Found</h3>
        <p className="text-sm text-slate-600 mt-2">
          There are currently no bookings or invoices linked to{' '}
          <span className="font-medium text-slate-900">{userEmail}</span>.
        </p>
        {onExitPortal && (
          <button
            type="button"
            onClick={onExitPortal}
            className="mt-5 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
          >
            Return to Operations Dashboard
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Scoped Client Portal Header (Hidden on Print) */}
      <div className="no-print bg-white border border-slate-200 rounded-lg px-5 py-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="text-xs text-slate-500">
              {isOperatorPreview
                ? `Operator Read-Only Portal Preview · Account: ${activeScope.clientName}`
                : `Read-Only Client Portal · Signed in as ${userEmail}`}
            </div>
            <h2 className="text-base font-bold text-slate-950 font-display">
              {activeScope.agencyName} — {activeScope.clientName}
            </h2>
            <div className="text-xs text-slate-500">
              {activeScope.clientEmail}
              {activeScope.clientAddress ? ` · ${activeScope.clientAddress}` : ''}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {availableScopes.length > 1 && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">
                  {isOperatorPreview ? 'Preview Client:' : 'Agency Account:'}
                </span>
                <select
                  value={activeScope.key}
                  onChange={(e) => {
                    setSelectedScopeKey(e.target.value);
                    setSelectedInvoiceId('');
                    setRequestFeedback(null);
                  }}
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white text-slate-800"
                >
                  {availableScopes.map((sc) => (
                    <option key={sc.key} value={sc.key}>
                      {isOperatorPreview ? sc.clientName : `${sc.agencyName} (${sc.clientName})`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {onExitPortal && (
              <button
                type="button"
                onClick={onExitPortal}
                className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Back to ERP Workspace
              </button>
            )}
          </div>
        </div>

        {/* Clean 3-Section Self-Service Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => setActiveTab('bookings')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                activeTab === 'bookings' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              My Bookings ({scopedBookings.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('invoices')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                activeTab === 'invoices' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              My Invoices ({scopedInvoices.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('statement')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                activeTab === 'statement' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              My Account Statement
            </button>
          </div>

          <div className="text-xs text-slate-500">
            Showing records strictly scoped to your account
          </div>
        </div>
      </div>

      {requestFeedback && (
        <div
          className={`no-print px-4 py-3 rounded-lg border text-xs font-medium ${
            requestFeedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {requestFeedback.text}
        </div>
      )}

      {/* SECTION 1: MY BOOKINGS */}
      {activeTab === 'bookings' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">My Bookings</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Confirmed and upcoming travel schedules for {activeScope.clientName}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-slate-50/70 border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="text-left py-2.5 px-4">Booking Reference</th>
                    <th className="text-left py-2.5 px-4">Guest / Group Name</th>
                    <th className="text-left py-2.5 px-4">Pax</th>
                    <th className="text-left py-2.5 px-4">Travel Start</th>
                    <th className="text-left py-2.5 px-4">Travel End</th>
                    <th className="text-left py-2.5 px-4">Status</th>
                    <th className="text-right py-2.5 px-4">Request Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {scopedBookings.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                        No bookings are currently linked to this account.
                      </td>
                    </tr>
                  ) : (
                    scopedBookings.map((b) => {
                      const nights = calculateNights(b.startDate, b.endDate);
                      const hasPending = scopedRequests.some(
                        (r) => r.bookingId === b.id && r.status === 'pending'
                      );
                      return (
                        <tr key={b.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono-nums font-medium text-slate-900 whitespace-nowrap">
                            {b.bookingRef}
                          </td>
                          <td className="py-3 px-4 text-slate-900 font-medium">{b.favourOf}</td>
                          <td className="py-3 px-4 font-mono-nums text-xs text-slate-700 whitespace-nowrap">
                            {b.adults} Adult{b.adults === 1 ? '' : 's'}
                            {b.children > 0 ? `, ${b.children} Child${b.children === 1 ? '' : 'ren'}` : ''}
                          </td>
                          <td className="py-3 px-4 font-mono-nums text-xs text-slate-700 whitespace-nowrap">
                            {b.startDate}
                          </td>
                          <td className="py-3 px-4 font-mono-nums text-xs text-slate-700 whitespace-nowrap">
                            {b.endDate}
                            {nights > 0 && (
                              <span className="text-slate-400 ml-1.5">({nights}N)</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs whitespace-nowrap">
                            {b.status === 'Confirmed' || b.status === 'Completed' ? (
                              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-800">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                {b.status}
                              </span>
                            ) : b.status === 'Cancelled' ? (
                              <span className="inline-flex items-center gap-1.5 font-medium text-rose-700">
                                <XCircle className="w-3.5 h-3.5 text-rose-600" />
                                Cancelled
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                                <Clock className="w-3.5 h-3.5 text-amber-600" />
                                {b.status}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {b.status !== 'Cancelled' && b.status !== 'Completed' ? (
                              <button
                                type="button"
                                onClick={() => handleOpenRequestModal(b)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50"
                              >
                                <MessageSquarePlus className="w-3.5 h-3.5 text-emerald-800" />
                                {hasPending ? 'Send Follow-Up Note' : 'Request Amendment / Cancellation'}
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Submitted Change Requests Status Log */}
          {scopedRequests.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200">
                <h4 className="text-xs font-semibold text-slate-900">
                  Submitted Amendment &amp; Cancellation Requests
                </h4>
              </div>
              <div className="divide-y divide-slate-100">
                {scopedRequests.map((req) => (
                  <div key={req.id} className="px-5 py-3 flex flex-wrap items-start justify-between gap-4 text-xs">
                    <div className="space-y-1 max-w-2xl">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-nums font-semibold text-slate-900">{req.bookingRef}</span>
                        <span className="text-slate-400">·</span>
                        <span className="capitalize font-medium text-slate-700">{req.requestType} Request</span>
                        {req.preferredDates && (
                          <>
                            <span className="text-slate-400">·</span>
                            <span className="font-mono-nums text-slate-600">Preferred: {req.preferredDates}</span>
                          </>
                        )}
                      </div>
                      <p className="text-slate-600">{req.message}</p>
                      {req.staffNotes && (
                        <p className="text-slate-700 bg-stone-50 border border-slate-200 rounded px-2.5 py-1.5 mt-1">
                          Staff Note: {req.staffNotes}
                        </p>
                      )}
                    </div>
                    <div className="shrink-0 font-medium">
                      {req.status === 'approved' ? (
                        <span className="text-emerald-800">Approved by Operations</span>
                      ) : req.status === 'declined' ? (
                        <span className="text-rose-700">Declined</span>
                      ) : (
                        <span className="text-amber-700">Pending Staff Review</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: MY INVOICES */}
      {activeTab === 'invoices' && (
        <div className="space-y-6">
          {/* Per-Currency Balance Summary Strip (Never Mixed) */}
          {invoiceCurrencySummaries.length > 0 && (
            <div className="no-print grid grid-cols-1 md:grid-cols-3 gap-4">
              {invoiceCurrencySummaries.map((sum) => (
                <div key={sum.currency} className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Invoices Summary ({sum.currency})</span>
                    <span className="font-mono-nums">{sum.count} invoice(s)</span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs text-slate-600">Balance Due</span>
                    <span className="text-xl font-bold font-mono-nums text-slate-950">
                      {formatMoney(sum.balance, sum.currency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-500 pt-1 border-t border-slate-100 font-mono-nums">
                    <span>Billed: {formatMoney(sum.billed, sum.currency)}</span>
                    <span>Paid: {formatMoney(sum.paid, sum.currency)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Read-Only Invoices Table */}
          <div className="no-print bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">My Invoices</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Select any invoice row to view, print, or download a PDF copy
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-slate-50/70 border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="text-left py-2.5 px-4">Invoice No.</th>
                    <th className="text-left py-2.5 px-4">Date</th>
                    <th className="text-left py-2.5 px-4">LPO No.</th>
                    <th className="text-left py-2.5 px-4">Service Rendered</th>
                    <th className="text-right py-2.5 px-4">Total Due</th>
                    <th className="text-right py-2.5 px-4">Amount Paid</th>
                    <th className="text-right py-2.5 px-4">Balance Due</th>
                    <th className="text-right py-2.5 px-4">Document</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {scopedInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                        No invoices have been issued to this account yet.
                      </td>
                    </tr>
                  ) : (
                    scopedInvoices.map((inv) => {
                      const bal = Math.max(0, Number((inv.totalDue - inv.paidAmount).toFixed(2)));
                      const eff = computeEffectiveStatus(inv);
                      const isSelected = selectedInvoice?.id === inv.id;
                      return (
                        <tr
                          key={inv.id}
                          onClick={() => setSelectedInvoiceId(inv.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-emerald-50/50' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-2.5 px-4 font-mono-nums font-medium text-slate-900 whitespace-nowrap">
                            {inv.invoiceNo}
                            <div className="text-[11px] font-sans text-slate-500 capitalize">{eff}</div>
                          </td>
                          <td className="py-2.5 px-4 font-mono-nums text-xs text-slate-700 whitespace-nowrap">
                            {inv.issueDate}
                          </td>
                          <td className="py-2.5 px-4 font-mono-nums text-xs text-slate-600 whitespace-nowrap">
                            {inv.lpoNo || '—'}
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-700 max-w-xs truncate">
                            {inv.serviceRenderedSummary || '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-nums text-slate-900 whitespace-nowrap">
                            {formatMoney(inv.totalDue, inv.currency)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-nums text-emerald-800 whitespace-nowrap">
                            {formatMoney(inv.paidAmount, inv.currency)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-nums font-semibold text-slate-950 whitespace-nowrap">
                            {formatMoney(bal, inv.currency)}
                          </td>
                          <td
                            className="py-2.5 px-4 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedInvoiceId(inv.id)}
                                className="text-xs font-medium text-slate-700 hover:text-slate-950"
                              >
                                View
                              </button>
                              <button
                                type="button"
                                onClick={() => void exportInvoiceToPdf(inv, scopedPayments, tenant?.logoUrl)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium border border-slate-200 rounded text-slate-800 hover:bg-slate-50"
                              >
                                <Download className="w-3 h-3" />
                                PDF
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

          {/* Printable / PDF Invoice View */}
          {selectedInvoice && (
            <div className="space-y-3">
              <div className="no-print flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-600">
                  Printable Invoice View — <span className="font-mono-nums">{selectedInvoice.invoiceNo}</span>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Invoice
                  </button>
                  <button
                    type="button"
                    onClick={() => void exportInvoiceToPdf(selectedInvoice, scopedPayments, tenant?.logoUrl)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download PDF
                  </button>
                </div>
              </div>
              <InvoicePreviewDocument
                invoice={selectedInvoice}
                payments={scopedPayments}
                fallbackLogoUrl={tenant?.logoUrl}
              />
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: MY ACCOUNT STATEMENT */}
      {activeTab === 'statement' && (
        <div className="space-y-6">
          {/* Statement Filter & Currency Switcher (Hidden on Print) */}
          <div className="no-print bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">My Account Statement</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Chronological ledger of invoices, payments/receipts, and running balance per currency
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportStatementPdf()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export PDF
                </button>
                <button
                  type="button"
                  onClick={handleExportStatementCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              </div>
            </div>

            {/* Per-Currency Balance Selector (Strictly Separated) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {statementCurrencies.map((c) => {
                const active = statementCurrency === c.currency;
                return (
                  <button
                    key={c.currency}
                    type="button"
                    onClick={() => setStatementCurrency(c.currency)}
                    className={`text-left border rounded-lg p-3.5 transition-colors ${
                      active
                        ? 'border-emerald-800 bg-emerald-50/40'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>Currency Ledger</span>
                      <span className="font-mono-nums font-semibold text-slate-900">{c.currency}</span>
                    </div>
                    <div className="text-lg font-bold font-mono-nums text-slate-950 mt-1">
                      {formatMoney(c.balance, c.currency)}
                    </div>
                    <div className="text-[11px] font-mono-nums text-slate-500 mt-1">
                      Billed {formatMoney(c.billed, c.currency)} · Paid {formatMoney(c.paid, c.currency)}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Date Range Filters */}
            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
              <div className="flex items-center gap-2 text-xs">
                <label className="text-slate-600">From:</label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div className="flex items-center gap-2 text-xs">
                <label className="text-slate-600">To:</label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              {(dateFrom || dateTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setDateFrom('');
                    setDateTo('');
                  }}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 underline"
                >
                  Clear dates
                </button>
              )}
            </div>
          </div>

          {/* Printable Account Statement Document */}
          <div className="print-document bg-white border border-slate-200 rounded-lg p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <h4 className="text-base font-bold text-slate-950 font-display">
                  {activeScope.agencyName} — Client Account Statement
                </h4>
                <p className="text-xs text-slate-600 mt-0.5">
                  Client: <span className="font-medium text-slate-900">{activeScope.clientName}</span> ({activeScope.clientEmail})
                </p>
              </div>
              <div className="text-right text-xs font-mono-nums text-slate-600">
                <div>Currency: {statementCurrency}</div>
                <div>
                  Period: {dateFrom || 'Inception'} to {dateTo || 'Present'}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50/70 border-b border-slate-200 font-medium text-slate-500">
                    <th className="text-left py-2.5 px-3">Date</th>
                    <th className="text-left py-2.5 px-3">Reference / Receipt</th>
                    <th className="text-left py-2.5 px-3">Type</th>
                    <th className="text-left py-2.5 px-3">Description</th>
                    <th className="text-right py-2.5 px-3">Debit ({statementCurrency})</th>
                    <th className="text-right py-2.5 px-3">Credit ({statementCurrency})</th>
                    <th className="text-right py-2.5 px-3">Running Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledgerRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-sm text-slate-500">
                        No {statementCurrency} transactions recorded in this period.
                      </td>
                    </tr>
                  ) : (
                    ledgerRows.map((row, idx) => (
                      <tr key={`${row.reference}-${idx}`} className="hover:bg-slate-50/60">
                        <td className="py-2.5 px-3 font-mono-nums text-slate-700 whitespace-nowrap">
                          {row.date}
                        </td>
                        <td className="py-2.5 px-3 font-mono-nums font-medium text-slate-900 whitespace-nowrap">
                          {row.reference}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">{row.type}</td>
                        <td className="py-2.5 px-3 text-slate-700">{row.description}</td>
                        <td className="py-2.5 px-3 text-right font-mono-nums text-slate-900 whitespace-nowrap">
                          {row.debit > 0 ? formatMoney(row.debit, statementCurrency) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-nums text-emerald-800 whitespace-nowrap">
                          {row.credit > 0 ? formatMoney(row.credit, statementCurrency) : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-nums font-semibold text-slate-950 whitespace-nowrap">
                          {formatMoney(row.runningBalance, statementCurrency)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-200">
              <div className="text-right">
                <div className="text-xs text-slate-500">Closing Balance ({statementCurrency})</div>
                <div className="text-lg font-bold font-mono-nums text-slate-950">
                  {formatMoney(
                    ledgerRows.length > 0 ? ledgerRows[ledgerRows.length - 1].runningBalance : 0,
                    statementCurrency
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* OPTIONAL ACTION: REQUEST AMENDMENT / CANCELLATION MODAL */}
      {requestBooking && (
        <div className="no-print fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitBookingRequest}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Request Amendment / Cancellation
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Booking <span className="font-mono-nums font-medium">{requestBooking.bookingRef}</span> ·{' '}
                  {requestBooking.favourOf} ({requestBooking.startDate} → {requestBooking.endDate})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRequestBooking(null)}
                className="p-1 text-slate-400 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 bg-stone-50 border border-slate-200 rounded-md px-3.5 py-2.5">
              Submitting this form notifies {activeScope.agencyName}&apos;s Reservations team for review. Your confirmed booking will remain unchanged until staff approve the request.
            </p>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Request Type</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRequestType('amendment')}
                  className={`py-2 px-3 text-xs font-medium border rounded-md transition-colors ${
                    requestType === 'amendment'
                      ? 'border-emerald-800 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Request Amendment
                </button>
                <button
                  type="button"
                  onClick={() => setRequestType('cancellation')}
                  className={`py-2 px-3 text-xs font-medium border rounded-md transition-colors ${
                    requestType === 'cancellation'
                      ? 'border-rose-700 bg-rose-50 text-rose-900'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Request Cancellation
                </button>
              </div>
            </div>

            {requestType === 'amendment' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Preferred New Travel Dates / Pax (Optional)
                </label>
                <input
                  type="text"
                  value={preferredDates}
                  onChange={(e) => setPreferredDates(e.target.value)}
                  placeholder="e.g. Shift travel to 14–18 Aug, 4 Adults"
                  maxLength={120}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Details / Note for Tour Operator
              </label>
              <textarea
                rows={3}
                required
                value={requestMessage}
                onChange={(e) => setRequestMessage(e.target.value)}
                maxLength={800}
                placeholder={
                  requestType === 'amendment'
                    ? 'Describe the requested date, guest count, or room changes...'
                    : 'Please let our reservations desk know why you would like to cancel this booking...'
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setRequestBooking(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={submittingRequest}
                className="px-4 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
              >
                {submittingRequest ? 'Submitting...' : 'Submit for Staff Approval'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
