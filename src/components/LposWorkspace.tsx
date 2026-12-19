import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  Eye,
  FileText,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import { apiCreateDoc, apiDeleteDoc, apiFetchLiveFxRates, apiUpdateDoc } from '../api/client';
import {
  Booking,
  Contact,
  convertCurrencyAmount,
  CurrencyCode,
  formatDocumentNumber,
  formatMoney,
  getDefaultFxRate,
  Invoice,
  LocalPurchaseOrder,
  LpoCategory,
  LpoLineItem,
  LpoStatus,
  setLiveFxRates,
  Tenant,
} from '../types';
import { exportLpoToPdf } from '../utils/pdfExport';
import { LpoPreviewDocument } from './LpoPreviewDocument';

interface LposWorkspaceProps {
  tenant: Tenant;
  activeBranchCode: string;
  userUid: string;
  userDisplayName: string;
  lpos: LocalPurchaseOrder[];
  bookings: Booking[];
  contacts: Contact[];
  invoices?: Invoice[];
  canDelete: boolean;
  prefillBooking?: Booking | null;
  onClearPrefill?: () => void;
  focusLpoId?: string | null;
  onClearFocus?: () => void;
  onConvertToVoucher: (lpo: LocalPurchaseOrder) => void;
  onConvertToInvoice: (lpo: LocalPurchaseOrder) => void;
  onRefresh: () => Promise<void>;
}

const EMPTY_LINE: LpoLineItem = {
  description: '',
  serviceDates: '',
  qty: 1,
  unitPrice: 0,
  taxRate: 0,
  amount: 0,
};

const LPO_STATUSES: LpoStatus[] = [
  'Draft',
  'Pending Approval',
  'Approved',
  'Issued',
  'Fulfilled',
  'Cancelled',
];

export const LposWorkspace: React.FC<LposWorkspaceProps> = ({
  tenant,
  activeBranchCode,
  userUid,
  userDisplayName,
  lpos,
  bookings,
  contacts,
  invoices = [],
  canDelete,
  prefillBooking,
  onClearPrefill,
  focusLpoId,
  onClearFocus,
  onConvertToVoucher,
  onConvertToInvoice,
  onRefresh,
}) => {
  const [selectedId, setSelectedId] = useState<string>(lpos[0]?.id || 'new');
  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('edit');
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | LpoCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | LpoStatus>('all');
  const [saving, setSaving] = useState(false);
  const [syncingFx, setSyncingFx] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [postingExpense, setPostingExpense] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const selectedLpo = useMemo(() => lpos.find((l) => l.id === selectedId) || null, [lpos, selectedId]);

  const nextLpoNumber = useMemo(
    () =>
      formatDocumentNumber({
        docType: 'lpo',
        tenant,
        existingNumbers: lpos.map((l) => l.lpoNo),
        branchCode: activeBranchCode || tenant.businessUnits[0]?.code || 'HQ',
      }),
    [lpos, tenant, activeBranchCode]
  );

  const buildInitialForm = (lpo: LocalPurchaseOrder | null) => {
    if (!lpo) {
      const today = new Date().toISOString().slice(0, 10);
      const valid = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
      return {
        branchCode: activeBranchCode || tenant.businessUnits[0]?.code || 'HQ',
        lpoNo: nextLpoNumber,
        category: 'supplier_po' as LpoCategory,
        status: 'Draft' as LpoStatus,
        bookingId: '',
        bookingRef: '',
        contactId: '',
        contactName: '',
        contactEmail: '',
        contactPhone: '',
        contactAddress: '',
        issueDate: today,
        requiredDate: today,
        validUntil: valid,
        paymentTerms: '14 Days from Service / Invoice Presentation',
        currency: tenant.currency as CurrencyCode,
        fxRateToBase: 1,
        lineItems: [{ ...EMPTY_LINE }],
        notes: '',
        termsAndConditions:
          '1. Quote LPO number on all invoices and delivery notes.\n2. Any extras outside this LPO must be authorized in writing.',
        authorizedBy: userDisplayName || 'Reservations & Procurement Desk',
      };
    }
    return {
      branchCode: lpo.branchCode || activeBranchCode || 'ATS',
      lpoNo: lpo.lpoNo,
      category: lpo.category,
      status: lpo.status,
      bookingId: lpo.bookingId || '',
      bookingRef: lpo.bookingRef || '',
      contactId: lpo.contactId || '',
      contactName: lpo.contactName || '',
      contactEmail: lpo.contactEmail || '',
      contactPhone: lpo.contactPhone || '',
      contactAddress: lpo.contactAddress || '',
      issueDate: lpo.issueDate || '',
      requiredDate: lpo.requiredDate || '',
      validUntil: lpo.validUntil || '',
      paymentTerms: lpo.paymentTerms || '',
      currency: lpo.currency || tenant.currency,
      fxRateToBase: lpo.fxRateToBase || getDefaultFxRate(lpo.currency || tenant.currency, tenant.currency),
      lineItems: lpo.lineItems.length > 0 ? lpo.lineItems : [{ ...EMPTY_LINE }],
      notes: lpo.notes || '',
      termsAndConditions: lpo.termsAndConditions || '',
      authorizedBy: lpo.authorizedBy || userDisplayName || 'Procurement Desk',
    };
  };

  const [form, setForm] = useState(() => buildInitialForm(selectedLpo));

  useEffect(() => {
    if (!prefillBooking) return;
    const br = prefillBooking.branchCode || activeBranchCode || tenant.businessUnits[0]?.code || 'HQ';
    setSelectedId('new');
    setViewMode('edit');
    setForm({
      branchCode: br,
      lpoNo: formatDocumentNumber({
        docType: 'lpo',
        tenant,
        existingNumbers: lpos.map((l) => l.lpoNo),
        branchCode: br,
      }),
      category: 'supplier_po',
      status: 'Approved',
      bookingId: prefillBooking.id,
      bookingRef: prefillBooking.bookingRef,
      contactId: '',
      contactName: '',
      contactEmail: '',
      contactPhone: '',
      contactAddress: '',
      issueDate: new Date().toISOString().slice(0, 10),
      requiredDate: prefillBooking.startDate || new Date().toISOString().slice(0, 10),
      validUntil: prefillBooking.endDate || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
      paymentTerms: '14 Days from Check-In / Invoice Presentation',
      currency: tenant.currency,
      fxRateToBase: 1,
      lineItems: [
        {
          description: `Safari Services for ${prefillBooking.favourOf} (${prefillBooking.adults} Ad, ${prefillBooking.children} Ch)`,
          serviceDates: `${prefillBooking.startDate} to ${prefillBooking.endDate}`,
          qty: 1,
          unitPrice: 0,
          taxRate: 0,
          amount: 0,
        },
      ],
      notes: `Linked to Booking ${prefillBooking.bookingRef} (${prefillBooking.clientName}).`,
      termsAndConditions:
        '1. Quote LPO number on all invoices.\n2. Extras payable direct by guests unless specified.',
      authorizedBy: userDisplayName || 'Reservations & Procurement Desk',
    });
    onClearPrefill?.();
  }, [prefillBooking, activeBranchCode, lpos, tenant, userDisplayName, onClearPrefill]);

  useEffect(() => {
    if (!focusLpoId) return;
    const found = lpos.find((l) => l.id === focusLpoId);
    if (found) {
      setSelectedId(found.id);
      setForm(buildInitialForm(found));
      setViewMode('edit');
    }
    onClearFocus?.();
  }, [focusLpoId, lpos, onClearFocus]);

  const handleSelectLpo = (lpo: LocalPurchaseOrder) => {
    setSelectedId(lpo.id);
    setForm(buildInitialForm(lpo));
    setFeedback(null);
  };

  const handleStartNew = (category: LpoCategory = 'supplier_po') => {
    setSelectedId('new');
    setViewMode('edit');
    const base = buildInitialForm(null);
    setForm({
      ...base,
      category,
      lpoNo: nextLpoNumber,
      paymentTerms:
        category === 'client_lpo'
          ? '50% Advance Deposit, Balance 7 Days Prior to Safari'
          : '14 Days from Service / Invoice Presentation',
    });
    setFeedback(null);
  };

  const filteredContacts = useMemo(() => {
    const wantedType = form.category === 'client_lpo' ? 'client' : 'supplier';
    return contacts.filter((c) => c.type === wantedType);
  }, [contacts, form.category]);

  const handleContactPick = (contactId: string) => {
    const c = contacts.find((item) => item.id === contactId);
    if (!c) {
      setForm((prev) => ({ ...prev, contactId: '' }));
      return;
    }
    const cur = c.currency || tenant.currency;
    setForm((prev) => {
      const convertedItems =
        prev.currency !== cur
          ? prev.lineItems.map((line) => {
              const nextUnitPrice = convertCurrencyAmount(line.unitPrice, prev.currency, cur);
              const qty = Number(line.qty) || 0;
              const taxRate = Number(line.taxRate) || 0;
              const sub = qty * nextUnitPrice;
              return {
                ...line,
                unitPrice: nextUnitPrice,
                amount: Number((sub + (sub * taxRate) / 100).toFixed(2)),
              };
            })
          : prev.lineItems;
      return {
        ...prev,
        contactId: c.id,
        contactName: c.name,
        contactEmail: c.email || '',
        contactPhone: c.phone || '',
        contactAddress: c.address || '',
        currency: cur,
        fxRateToBase: getDefaultFxRate(cur, tenant.currency),
        lineItems: convertedItems,
      };
    });
  };

  const handleBookingPick = (bookingId: string) => {
    const b = bookings.find((bk) => bk.id === bookingId);
    if (!b) {
      setForm((prev) => ({ ...prev, bookingId: '', bookingRef: '' }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      bookingId: b.id,
      bookingRef: b.bookingRef,
      branchCode: b.branchCode || prev.branchCode,
      requiredDate: b.startDate || prev.requiredDate,
      validUntil: b.endDate || prev.validUntil,
      ...(prev.category === 'client_lpo' && b.clientId
        ? (() => {
            const cli = contacts.find((c) => c.id === b.clientId);
            return {
              contactId: b.clientId,
              contactName: b.clientName,
              contactEmail: b.clientEmail || cli?.email || '',
              contactPhone: cli?.phone || '',
              contactAddress: cli?.address || '',
            };
          })()
        : {}),
    }));
  };

  const updateLineItem = (idx: number, patch: Partial<LpoLineItem>) => {
    setForm((prev) => {
      const next = prev.lineItems.map((line, i) => {
        if (i !== idx) return line;
        const merged = { ...line, ...patch };
        const qty = Number(merged.qty) || 0;
        const unitPrice = Number(merged.unitPrice) || 0;
        const taxRate = Number(merged.taxRate) || 0;
        const sub = qty * unitPrice;
        const amt = Number((sub + (sub * taxRate) / 100).toFixed(2));
        return { ...merged, qty, unitPrice, taxRate, amount: amt };
      });
      return { ...prev, lineItems: next };
    });
  };

  const totals = useMemo(() => {
    let subtotal = 0;
    let taxTotal = 0;
    for (const line of form.lineItems) {
      const lineSub = (Number(line.qty) || 0) * (Number(line.unitPrice) || 0);
      const lineTax = (lineSub * (Number(line.taxRate) || 0)) / 100;
      subtotal += lineSub;
      taxTotal += lineTax;
    }
    subtotal = Number(subtotal.toFixed(2));
    taxTotal = Number(taxTotal.toFixed(2));
    return {
      subtotal,
      taxTotal,
      totalAmount: Number((subtotal + taxTotal).toFixed(2)),
    };
  }, [form.lineItems]);

  const previewLpo: LocalPurchaseOrder = useMemo(
    () => ({
      id: selectedLpo?.id || 'preview',
      tenantId: tenant.id,
      branchCode: form.branchCode,
      lpoNo: form.lpoNo || 'DRAFT-LPO',
      category: form.category,
      status: form.status,
      bookingId: form.bookingId,
      bookingRef: form.bookingRef,
      contactId: form.contactId,
      contactName: form.contactName,
      contactEmail: form.contactEmail,
      contactPhone: form.contactPhone,
      contactAddress: form.contactAddress,
      issueDate: form.issueDate,
      requiredDate: form.requiredDate,
      validUntil: form.validUntil,
      paymentTerms: form.paymentTerms,
      currency: form.currency,
      fxRateToBase: form.fxRateToBase,
      lineItems: form.lineItems,
      subtotal: totals.subtotal,
      taxTotal: totals.taxTotal,
      totalAmount: totals.totalAmount,
      notes: form.notes,
      termsAndConditions: form.termsAndConditions,
      authorizedBy: form.authorizedBy,
      linkedVoucherId: selectedLpo?.linkedVoucherId,
      linkedInvoiceId: selectedLpo?.linkedInvoiceId,
      linkedExpenseId: selectedLpo?.linkedExpenseId,
      createdBy: selectedLpo?.createdBy || userUid,
    }),
    [selectedLpo, tenant.id, form, totals, userUid]
  );

  const filteredLpos = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return lpos
      .filter((l) => (categoryFilter === 'all' ? true : l.category === categoryFilter))
      .filter((l) => (statusFilter === 'all' ? true : l.status === statusFilter))
      .filter((l) => {
        if (!q) return true;
        return (
          l.lpoNo.toLowerCase().includes(q) ||
          l.contactName.toLowerCase().includes(q) ||
          l.bookingRef.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => String(b.issueDate || '').localeCompare(String(a.issueDate || '')));
  }, [lpos, categoryFilter, statusFilter, searchTerm]);

  const totalsByCurrency = useMemo(() => {
    const map: Partial<Record<CurrencyCode, number>> = {};
    for (const l of lpos) {
      if (l.status === 'Cancelled') continue;
      map[l.currency] = Number(((map[l.currency] || 0) + (l.totalAmount || 0)).toFixed(2));
    }
    return map;
  }, [lpos]);

  const pendingApprovalCount = useMemo(
    () => lpos.filter((l) => l.status === 'Pending Approval' || l.status === 'Draft').length,
    [lpos]
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.lpoNo.trim()) {
      setFeedback({ type: 'err', text: 'LPO Number is required (e.g. LPO-5001).' });
      return;
    }
    if (!form.contactName.trim()) {
      setFeedback({
        type: 'err',
        text: form.category === 'client_lpo' ? 'Client / Partner name is required.' : 'Supplier / Vendor name is required.',
      });
      return;
    }
    if (form.lineItems.length === 0 || !form.lineItems.some((l) => l.description.trim())) {
      setFeedback({ type: 'err', text: 'Add at least one LPO line item description.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        branchCode: form.branchCode || activeBranchCode || 'ATS',
        lpoNo: form.lpoNo.trim(),
        category: form.category,
        status: form.status,
        bookingId: form.bookingId,
        bookingRef: form.bookingRef,
        contactId: form.contactId,
        contactName: form.contactName.trim(),
        contactEmail: form.contactEmail.trim(),
        contactPhone: form.contactPhone.trim(),
        contactAddress: form.contactAddress.trim(),
        issueDate: form.issueDate,
        requiredDate: form.requiredDate,
        validUntil: form.validUntil,
        paymentTerms: form.paymentTerms.trim(),
        currency: form.currency,
        fxRateToBase: Number(form.fxRateToBase) || 1,
        lineItems: form.lineItems.filter((l) => l.description.trim()),
        subtotal: totals.subtotal,
        taxTotal: totals.taxTotal,
        totalAmount: totals.totalAmount,
        notes: form.notes.trim(),
        termsAndConditions: form.termsAndConditions.trim(),
        authorizedBy: form.authorizedBy.trim(),
      };

      if (selectedId === 'new') {
        const res = await apiCreateDoc<LocalPurchaseOrder>('lpos', payload);
        await onRefresh();
        setSelectedId(res.item.id);
        setForm(buildInitialForm(res.item));
        setFeedback({ type: 'ok', text: `LPO ${res.item.lpoNo} created successfully.` });
      } else {
        const res = await apiUpdateDoc<LocalPurchaseOrder>('lpos', selectedId, payload);
        await onRefresh();
        setForm(buildInitialForm(res.item));
        setFeedback({ type: 'ok', text: `LPO ${res.item.lpoNo} updated.` });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save LPO.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handlePostAsTripExpense = async () => {
    if (!selectedLpo) return;
    if (!selectedLpo.bookingId) {
      setFeedback({
        type: 'err',
        text: 'Link a Booking File to this LPO first before posting it as a direct trip expense.',
      });
      return;
    }
    setPostingExpense(true);
    setFeedback(null);
    try {
      const expRes = await apiCreateDoc<{ id: string }>('tripExpenses', {
        bookingId: selectedLpo.bookingId,
        bookingRef: selectedLpo.bookingRef,
        supplierId: selectedLpo.contactId,
        supplierName: selectedLpo.contactName,
        voucherId: selectedLpo.linkedVoucherId || '',
        category: 'Misc',
        description: `LPO ${selectedLpo.lpoNo}: ${selectedLpo.lineItems[0]?.description || 'Vendor service'}`,
        currency: selectedLpo.currency,
        amount: selectedLpo.totalAmount,
        fxRateToBase: selectedLpo.fxRateToBase || 1,
        expenseDate: selectedLpo.issueDate || new Date().toISOString().slice(0, 10),
        paymentStatus: 'unpaid',
        reference: selectedLpo.lpoNo,
      });
      await apiUpdateDoc<LocalPurchaseOrder>('lpos', selectedLpo.id, {
        linkedExpenseId: expRes.item.id,
        status: 'Fulfilled',
      });
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: `Posted LPO ${selectedLpo.lpoNo} (${formatMoney(selectedLpo.totalAmount, selectedLpo.currency)}) to Booking ${selectedLpo.bookingRef} Trip Expenses.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to post LPO to trip expenses.',
      });
    } finally {
      setPostingExpense(false);
    }
  };

  const getLpoLinkedSummary = (lpo: LocalPurchaseOrder): string[] => {
    const parts: string[] = [];
    const linkedInvCount = invoices.filter(
      (inv) =>
        inv.id === lpo.linkedInvoiceId ||
        (lpo.lpoNo && inv.lpoNo && inv.lpoNo.trim().toLowerCase() === lpo.lpoNo.trim().toLowerCase())
    ).length;
    if (linkedInvCount > 0) parts.push(`${linkedInvCount} invoice${linkedInvCount === 1 ? '' : 's'}`);
    else if (lpo.linkedInvoiceId) parts.push('1 invoice');
    if (lpo.linkedVoucherId) parts.push('1 voucher');
    if (lpo.linkedExpenseId) parts.push('1 trip expense');
    return parts;
  };

  const handleDeleteLpo = async () => {
    if (!selectedLpo || !canDelete) return;
    const linked = getLpoLinkedSummary(selectedLpo);
    if (linked.length > 0) {
      setFeedback({
        type: 'err',
        text: `Cannot delete ${selectedLpo.lpoNo}: still linked to ${linked.join(', ')}.`,
      });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await apiDeleteDoc('lpos', selectedLpo.id);
      await onRefresh();
      handleStartNew();
      setFeedback({ type: 'ok', text: `Deleted ${selectedLpo.lpoNo}.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete LPO.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadPdf = async () => {
    setExporting(true);
    try {
      await exportLpoToPdf(previewLpo, tenant);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Metrics */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-950 font-display flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-emerald-800" />
            Local Purchase Orders (LPOs)
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Create supplier purchase orders, record corporate client LPOs, print PDFs, and convert into Vouchers, Trip Expenses, or Invoices.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleStartNew('supplier_po')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900"
          >
            <Plus className="w-3.5 h-3.5" />
            New Supplier LPO
          </button>
          <button
            type="button"
            onClick={() => handleStartNew('client_lpo')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Record Client LPO
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="no-print grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-medium text-slate-500">Total LPOs</div>
          <div className="text-2xl font-bold font-mono-nums text-slate-950 mt-1">{lpos.length}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {lpos.filter((l) => l.category === 'supplier_po').length} supplier POs ·{' '}
            {lpos.filter((l) => l.category === 'client_lpo').length} client LPOs
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-medium text-slate-500">Active LPO Volume (By Currency)</div>
          <div className="mt-1 space-y-0.5">
            {Object.keys(totalsByCurrency).length === 0 ? (
              <div className="text-lg font-bold font-mono-nums text-slate-400">
                {formatMoney(0, tenant.currency)}
              </div>
            ) : (
              Object.entries(totalsByCurrency).map(([cur, val]) => (
                <div key={cur} className="text-lg font-bold font-mono-nums text-emerald-800">
                  {formatMoney(val || 0, cur as CurrencyCode)}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-medium text-slate-500">Draft &amp; Pending Approval</div>
          <div className="text-2xl font-bold font-mono-nums text-amber-700 mt-1">{pendingApprovalCount}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Awaiting authorization or issuance</div>
        </div>
      </div>

      {feedback && (
        <div
          className={`no-print px-4 py-3 rounded-lg border text-xs font-medium flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Main Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Register List */}
        <div className="no-print lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-3.5 border-b border-slate-200 space-y-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search LPO No, vendor, booking..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'all' | LpoCategory)}
                className="px-2 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="all">All Types</option>
                <option value="supplier_po">Supplier LPOs</option>
                <option value="client_lpo">Client LPOs</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | LpoStatus)}
                className="px-2 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="all">All Statuses</option>
                {LPO_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
            {filteredLpos.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No matching LPOs found. Click &ldquo;New Supplier LPO&rdquo; to create one.
              </div>
            ) : (
              filteredLpos.map((item) => {
                const active = selectedId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectLpo(item)}
                    className={`w-full text-left p-3.5 transition-colors space-y-1 ${
                      active ? 'bg-emerald-50/70 border-l-2 border-emerald-800' : 'hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold font-mono-nums text-slate-950">{item.lpoNo}</span>
                      <span className="text-xs font-bold font-mono-nums text-emerald-800">
                        {formatMoney(item.totalAmount, item.currency)}
                      </span>
                    </div>
                    <div className="text-xs font-medium text-slate-800 truncate">{item.contactName}</div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>
                        {item.category === 'client_lpo' ? 'Client LPO' : 'Supplier PO'} · {item.status}
                      </span>
                      <span className="font-mono-nums">{item.bookingRef || item.issueDate}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Editor & Printable Preview */}
        <div className="lg:col-span-8 space-y-4">
          {/* Toolbar */}
          <div className="no-print bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
                  viewMode === 'edit' ? 'bg-white text-slate-950 shadow-2xs' : 'text-slate-600'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit LPO
              </button>
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md ${
                  viewMode === 'preview' ? 'bg-white text-slate-950 shadow-2xs' : 'text-slate-600'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                Print Preview
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedLpo && selectedLpo.category === 'supplier_po' && (
                <>
                  <button
                    type="button"
                    onClick={() => onConvertToVoucher(selectedLpo)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-800 hover:bg-slate-50"
                  >
                    <FileText className="w-3.5 h-3.5 text-emerald-700" />
                    Issue Voucher
                  </button>
                  <button
                    type="button"
                    disabled={postingExpense}
                    onClick={() => void handlePostAsTripExpense()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Wallet className="w-3.5 h-3.5 text-amber-700" />
                    {postingExpense ? 'Posting...' : 'Post Expense'}
                  </button>
                </>
              )}

              {selectedLpo && selectedLpo.category === 'client_lpo' && (
                <button
                  type="button"
                  onClick={() => onConvertToInvoice(selectedLpo)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-emerald-200 bg-emerald-50 rounded-md text-emerald-900 hover:bg-emerald-100"
                >
                  <Receipt className="w-3.5 h-3.5" />
                  Issue Invoice with LPO
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setViewMode('preview');
                  setTimeout(() => window.print(), 100);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50"
              >
                <Printer className="w-3.5 h-3.5" />
                Print
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                {exporting ? 'Exporting...' : 'PDF'}
              </button>
              {selectedLpo && canDelete && (() => {
                const linked = getLpoLinkedSummary(selectedLpo);
                return (
                  <button
                    type="button"
                    onClick={() => void handleDeleteLpo()}
                    className={`p-1.5 rounded-md border ${
                      linked.length > 0
                        ? 'text-amber-700 hover:bg-amber-50 border-amber-200'
                        : 'text-rose-600 hover:bg-rose-50 border-rose-200'
                    }`}
                    title={
                      linked.length > 0
                        ? `Delete blocked: linked to ${linked.join(', ')}`
                        : 'Delete LPO'
                    }
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                );
              })()}
            </div>
          </div>

          {viewMode === 'preview' ? (
            <LpoPreviewDocument lpo={previewLpo} tenant={tenant} />
          ) : (
            <form
              onSubmit={handleSave}
              className="no-print bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                <div>
                  <h2 className="text-sm font-bold text-slate-950 font-display">
                    {selectedId === 'new' ? 'Create Local Purchase Order' : `Edit LPO ${form.lpoNo}`}
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {form.category === 'supplier_po'
                      ? 'Official company purchase order issued to a hotel, fleet vendor, or safari supplier.'
                      : 'Record a Local Purchase Order received from a corporate/NGO/agent client.'}
                  </p>
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, category: 'supplier_po', contactId: '' }))}
                    className={`px-2.5 py-1 text-xs font-medium rounded ${
                      form.category === 'supplier_po' ? 'bg-white text-slate-950 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    Supplier LPO
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, category: 'client_lpo', contactId: '' }))}
                    className={`px-2.5 py-1 text-xs font-medium rounded ${
                      form.category === 'client_lpo' ? 'bg-white text-slate-950 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    Client LPO
                  </button>
                </div>
              </div>

              {/* Header Identifiers */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-slate-700">LPO Number *</label>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          lpoNo: formatDocumentNumber({
                            docType: 'lpo',
                            tenant,
                            existingNumbers: lpos.map((l) => l.lpoNo),
                            branchCode: prev.branchCode,
                          }),
                        }))
                      }
                      className="text-[11px] font-medium text-emerald-800 hover:underline"
                    >
                      Auto No.
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    value={form.lpoNo}
                    onChange={(e) => setForm({ ...form, lpoNo: e.target.value })}
                    placeholder={nextLpoNumber}
                    className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as LpoStatus })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    {LPO_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Business Unit</label>
                  <select
                    value={form.branchCode}
                    onChange={(e) => setForm({ ...form, branchCode: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md bg-white"
                  >
                    {tenant.businessUnits.map((u) => (
                      <option key={u.code} value={u.code}>
                        {u.code} — {u.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Link Booking File</label>
                  <select
                    value={form.bookingId}
                    onChange={(e) => handleBookingPick(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="">-- Standalone / No Booking --</option>
                    {bookings.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bookingRef} — {b.favourOf}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Contact / Vendor Selection */}
              <div className="bg-stone-50 border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Select {form.category === 'client_lpo' ? 'Client / Agency' : 'Saved Supplier'}
                    </label>
                    <select
                      value={form.contactId}
                      onChange={(e) => handleContactPick(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                    >
                      <option value="">-- Manual entry or pick contact --</option>
                      {filteredContacts.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.currency})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {form.category === 'client_lpo' ? 'Client Name *' : 'Supplier / Vendor Name *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={form.contactName}
                      onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                      placeholder={
                        form.category === 'client_lpo'
                          ? 'e.g. African Horizons Travel Ltd.'
                          : 'e.g. Sarova Mara Game Camp'
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                    <input
                      type="email"
                      value={form.contactEmail}
                      onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                    <input
                      type="text"
                      value={form.contactPhone}
                      onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
                    <input
                      type="text"
                      value={form.contactAddress}
                      onChange={(e) => setForm({ ...form, contactAddress: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                    />
                  </div>
                </div>
              </div>

              {/* Dates & Currency */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Issue Date</label>
                  <input
                    type="date"
                    value={form.issueDate}
                    onChange={(e) => setForm({ ...form, issueDate: e.target.value })}
                    className="w-full px-2.5 py-2 text-xs font-mono-nums border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Service Date</label>
                  <input
                    type="date"
                    value={form.requiredDate}
                    onChange={(e) => setForm({ ...form, requiredDate: e.target.value })}
                    className="w-full px-2.5 py-2 text-xs font-mono-nums border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Valid Until</label>
                  <input
                    type="date"
                    value={form.validUntil}
                    onChange={(e) => setForm({ ...form, validUntil: e.target.value })}
                    className="w-full px-2.5 py-2 text-xs font-mono-nums border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Currency</label>
                  <select
                    value={form.currency}
                    onChange={(e) => {
                      const nextCur = e.target.value as CurrencyCode;
                      setForm((prev) => {
                        if (prev.currency === nextCur) return prev;
                        const prevCur = prev.currency;
                        const convertedItems = prev.lineItems.map((line) => {
                          const nextUnitPrice = convertCurrencyAmount(line.unitPrice, prevCur, nextCur);
                          const qty = Number(line.qty) || 0;
                          const taxRate = Number(line.taxRate) || 0;
                          const sub = qty * nextUnitPrice;
                          return {
                            ...line,
                            unitPrice: nextUnitPrice,
                            amount: Number((sub + (sub * taxRate) / 100).toFixed(2)),
                          };
                        });
                        return {
                          ...prev,
                          currency: nextCur,
                          fxRateToBase: getDefaultFxRate(nextCur, tenant.currency),
                          lineItems: convertedItems,
                        };
                      });
                    }}
                    className="w-full px-2.5 py-2 text-xs font-mono-nums border border-slate-200 rounded-md bg-white"
                  >
                    <option value="USD">USD</option>
                    <option value="KES">KES</option>
                    <option value="EUR">EUR</option>
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-slate-700">FX to {tenant.currency}</label>
                    {form.currency !== tenant.currency && (
                      <button
                        type="button"
                        disabled={syncingFx}
                        onClick={async () => {
                          setSyncingFx(true);
                          try {
                            const res = await apiFetchLiveFxRates(tenant.currency, true);
                            setLiveFxRates(res);
                            setForm((prev) => ({
                              ...prev,
                              fxRateToBase: getDefaultFxRate(prev.currency, tenant.currency),
                            }));
                          } catch {
                            // Keep existing FX rate if offline
                          } finally {
                            setSyncingFx(false);
                          }
                        }}
                        className="inline-flex items-center gap-0.5 text-[10px] font-medium text-emerald-800 hover:underline"
                      >
                        <RefreshCw className={`w-2.5 h-2.5 ${syncingFx ? 'animate-spin' : ''}`} />
                        Live
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    step="0.000001"
                    min="0.000001"
                    value={form.fxRateToBase}
                    onChange={(e) => setForm({ ...form, fxRateToBase: Number(e.target.value) || 1 })}
                    className="w-full px-2.5 py-2 text-xs font-mono-nums border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              {/* Line Items */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-800">LPO Line Items</label>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({ ...prev, lineItems: [...prev.lineItems, { ...EMPTY_LINE }] }))
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-800 hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Item
                  </button>
                </div>

                <div className="space-y-2">
                  {form.lineItems.map((line, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-2 items-end bg-stone-50 border border-slate-200 rounded-md p-2.5"
                    >
                      <div className="col-span-12 sm:col-span-4">
                        <label className="block text-[10px] text-slate-500 mb-0.5">Description *</label>
                        <input
                          type="text"
                          required
                          value={line.description}
                          onChange={(e) => updateLineItem(idx, { description: e.target.value })}
                          placeholder="e.g. 2 Twin Tents FB x 4 Nights"
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded bg-white"
                        />
                      </div>
                      <div className="col-span-6 sm:col-span-3">
                        <label className="block text-[10px] text-slate-500 mb-0.5">Service Dates / Pax</label>
                        <input
                          type="text"
                          value={line.serviceDates || ''}
                          onChange={(e) => updateLineItem(idx, { serviceDates: e.target.value })}
                          placeholder="Optional"
                          className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                        />
                      </div>
                      <div className="col-span-3 sm:col-span-1">
                        <label className="block text-[10px] text-slate-500 mb-0.5">Qty</label>
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={line.qty}
                          onChange={(e) => updateLineItem(idx, { qty: Number(e.target.value) })}
                          className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                        />
                      </div>
                      <div className="col-span-4 sm:col-span-2">
                        <label className="block text-[10px] text-slate-500 mb-0.5">Unit Rate</label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.unitPrice}
                          onChange={(e) => updateLineItem(idx, { unitPrice: Number(e.target.value) })}
                          className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                        />
                      </div>
                      <div className="col-span-3 sm:col-span-1">
                        <label className="block text-[10px] text-slate-500 mb-0.5">Tax %</label>
                        <input
                          type="number"
                          min="0"
                          max="50"
                          step="0.1"
                          value={line.taxRate}
                          onChange={(e) => updateLineItem(idx, { taxRate: Number(e.target.value) })}
                          className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-1 flex items-center justify-between gap-1">
                        <span className="text-xs font-mono-nums font-semibold text-slate-900 truncate">
                          {line.amount.toFixed(0)}
                        </span>
                        {form.lineItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setForm((p) => ({
                                ...p,
                                lineItems: p.lineItems.filter((_, i) => i !== idx),
                              }))
                            }
                            className="p-1 text-rose-500 hover:text-rose-700"
                            title="Remove line"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap justify-end gap-6 pt-2 text-xs">
                  <div className="text-slate-600">
                    Subtotal:{' '}
                    <span className="font-mono-nums font-semibold text-slate-900">
                      {formatMoney(totals.subtotal, form.currency)}
                    </span>
                  </div>
                  <div className="text-slate-600">
                    Tax:{' '}
                    <span className="font-mono-nums font-semibold text-slate-900">
                      {formatMoney(totals.taxTotal, form.currency)}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-emerald-800">
                    Total LPO:{' '}
                    <span className="font-mono-nums">{formatMoney(totals.totalAmount, form.currency)}</span>
                  </div>
                </div>
              </div>

              {/* Terms & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Payment Terms</label>
                  <input
                    type="text"
                    value={form.paymentTerms}
                    onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Authorized Signatory</label>
                  <input
                    type="text"
                    value={form.authorizedBy}
                    onChange={(e) => setForm({ ...form, authorizedBy: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Delivery / Order Notes</label>
                  <textarea
                    rows={2}
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Terms &amp; Conditions</label>
                  <textarea
                    rows={2}
                    value={form.termsAndConditions}
                    onChange={(e) => setForm({ ...form, termsAndConditions: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-200">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 text-xs font-semibold bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
                >
                  {saving
                    ? 'Saving LPO...'
                    : selectedId === 'new'
                    ? 'Save Local Purchase Order'
                    : 'Update LPO'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
