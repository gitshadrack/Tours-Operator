import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  apiAllocatePayment,
  apiCreateDoc,
  apiDeleteDoc,
  apiFetchLiveFxRates,
  apiUpdateDoc,
} from '../api/client';
import {
  Booking,
  computeEffectiveStatus,
  computeInvoiceTotals,
  Contact,
  convertCurrencyAmount,
  CurrencyCode,
  FIELD_LIMITS,
  formatDocumentNumber,
  formatMoney,
  formatPaymentMethodLabel,
  generateSafeId,
  getDefaultFxRate,
  getInvoicePaymentInstallments,
  Invoice,
  InvoiceLineItem,
  InvoiceStatus,
  InvoiceType,
  LocalPurchaseOrder,
  Payment,
  PaymentMethod,
  setLiveFxRates,
  Tenant,
} from '../types';
import { exportInvoiceToPdf } from '../utils/pdfExport';
import { InvoicePreviewDocument } from './InvoicePreviewDocument';

interface InvoicesWorkspaceProps {
  tenant: Tenant;
  activeBranchCode: string;
  userUid: string;
  invoices: Invoice[];
  payments?: Payment[];
  contacts: Contact[];
  bookings: Booking[];
  prefillBooking?: Booking | null;
  onClearPrefill?: () => void;
  prefillLpo?: LocalPurchaseOrder | null;
  onClearPrefillLpo?: () => void;
  focusInvoiceId?: string | null;
  onClearFocus?: () => void;
  monthlyDocsUsed: number;
  canDelete?: boolean;
  onOpenPortalPreview: (invoice: Invoice) => void;
  onSendReminder: (invoice: Invoice) => Promise<void>;
  onNavigatePlans: () => void;
  onRefresh: () => Promise<void>;
}

const EMPTY_LINE: InvoiceLineItem = {
  description: '',
  qty: 1,
  rate: 0,
  amount: 0,
};

export const InvoicesWorkspace: React.FC<InvoicesWorkspaceProps> = ({
  tenant,
  activeBranchCode,
  userUid,
  invoices,
  payments = [],
  contacts,
  bookings,
  prefillBooking,
  onClearPrefill,
  prefillLpo,
  onClearPrefillLpo,
  focusInvoiceId,
  onClearFocus,
  monthlyDocsUsed,
  canDelete = false,
  onOpenPortalPreview,
  onSendReminder,
  onNavigatePlans,
  onRefresh,
}) => {
  const [selectedId, setSelectedId] = useState<string>(invoices[0]?.id || 'new');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | InvoiceStatus>('all');
  const [saving, setSaving] = useState(false);
  const [syncingFx, setSyncingFx] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeletePaymentId, setConfirmDeletePaymentId] = useState<string | null>(null);
  const [deletingPaymentId, setDeletingPaymentId] = useState<string | null>(null);

  // Payment Allocation Modal state
  const [payModalAnchor, setPayModalAnchor] = useState<Invoice | null>(null);
  const [payForm, setPayForm] = useState({
    receiptNo: '',
    paymentDate: new Date().toISOString().slice(0, 10),
    paymentTime: new Date().toTimeString().slice(0, 5),
    method: 'bank_transfer' as PaymentMethod,
    reference: '',
    notes: '',
    fxRateToBase: 1,
    allocations: {} as Record<string, number>,
  });
  const [savingPay, setSavingPay] = useState(false);

  const clientContacts = useMemo(() => contacts.filter((c) => c.type === 'client'), [contacts]);

  const selectedInvoice = useMemo(
    () => invoices.find((inv) => inv.id === selectedId) || null,
    [invoices, selectedId]
  );

  const buildInitialForm = (inv: Invoice | null) => {
    const today = new Date().toISOString().slice(0, 10);
    const due = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    const br = activeBranchCode || tenant.businessUnits[0]?.code || 'HQ';
    if (!inv) {
      return {
        branchCode: br,
        invoiceType: 'Advance' as InvoiceType,
        bookingId: '',
        clientId: '',
        invoiceNo: formatDocumentNumber({
          docType: 'invoice',
          tenant,
          existingNumbers: invoices.map((i) => i.invoiceNo),
          branchCode: br,
        }),
        issueDate: today,
        dueDate: due,
        lpoNo: '',
        customerName: '',
        customerEmail: '',
        customerAddress: '',
        currency: tenant.currency,
        fxRateToBase: 1,
        serviceRenderedSummary: '',
        lineItems: [{ ...EMPTY_LINE }],
        taxEnabled: false,
        taxRate: 16,
        paidAmount: 0,
      };
    }
    const cur = inv.currency || tenant.currency;
    const inferredTaxAmount =
      typeof inv.taxAmount === 'number'
        ? inv.taxAmount
        : Math.max(
            0,
            Number(
              (
                inv.totalDue -
                inv.lineItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0)
              ).toFixed(2)
            )
          );
    return {
      branchCode: inv.branchCode || activeBranchCode || 'ATS',
      invoiceType: inv.invoiceType || 'Advance',
      bookingId: inv.bookingId || '',
      clientId: inv.clientId || '',
      invoiceNo: inv.invoiceNo,
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      lpoNo: inv.lpoNo,
      customerName: inv.customerName,
      customerEmail: inv.customerEmail,
      customerAddress: inv.customerAddress,
      currency: cur,
      fxRateToBase: inv.fxRateToBase || getDefaultFxRate(cur, tenant.currency),
      serviceRenderedSummary: inv.serviceRenderedSummary,
      lineItems: inv.lineItems.length > 0 ? inv.lineItems : [{ ...EMPTY_LINE }],
      taxEnabled: Boolean(inv.taxEnabled || inferredTaxAmount > 0.005),
      taxRate: typeof inv.taxRate === 'number' && inv.taxRate > 0 ? inv.taxRate : 16,
      paidAmount: inv.paidAmount,
    };
  };

  const [form, setForm] = useState(() => buildInitialForm(selectedInvoice));

  useEffect(() => {
    if (!prefillBooking) return;
    const matchedClient = clientContacts.find((c) => c.id === prefillBooking.clientId);
    const cur = matchedClient?.currency || tenant.currency;
    const br = prefillBooking.branchCode || activeBranchCode || tenant.businessUnits[0]?.code || 'HQ';
    setSelectedId('new');
    setForm({
      branchCode: br,
      invoiceType: 'Advance',
      bookingId: prefillBooking.id,
      clientId: prefillBooking.clientId,
      invoiceNo: formatDocumentNumber({
        docType: 'invoice',
        tenant,
        existingNumbers: invoices.map((i) => i.invoiceNo),
        branchCode: br,
      }),
      issueDate: new Date().toISOString().slice(0, 10),
      dueDate: prefillBooking.balanceDueDate || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
      lpoNo: prefillBooking.bookingRef,
      customerName: prefillBooking.clientName,
      customerEmail: prefillBooking.clientEmail || matchedClient?.email || '',
      customerAddress: matchedClient?.address || '',
      currency: cur,
      fxRateToBase: getDefaultFxRate(cur, tenant.currency),
      serviceRenderedSummary: `Booking ${prefillBooking.bookingRef} for ${prefillBooking.favourOf} (${prefillBooking.startDate} to ${prefillBooking.endDate})`,
      lineItems: [
        {
          description: `Tour Package — ${prefillBooking.favourOf} (${prefillBooking.adults} Ad, ${prefillBooking.children} Ch)`,
          qty: Math.max(1, prefillBooking.adults + prefillBooking.children),
          rate: 950,
          amount: Math.max(1, prefillBooking.adults + prefillBooking.children) * 950,
        },
      ],
      taxEnabled: false,
      taxRate: 16,
      paidAmount: 0,
    });
    onClearPrefill?.();
  }, [prefillBooking, activeBranchCode, clientContacts, invoices, tenant, onClearPrefill]);

  useEffect(() => {
    if (!prefillLpo) return;
    const cur = prefillLpo.currency || tenant.currency;
    const br = prefillLpo.branchCode || activeBranchCode || tenant.businessUnits[0]?.code || 'HQ';
    setSelectedId('new');
    setForm({
      branchCode: br,
      invoiceType: 'Advance',
      bookingId: prefillLpo.bookingId || '',
      clientId: prefillLpo.contactId || '',
      invoiceNo: formatDocumentNumber({
        docType: 'invoice',
        tenant,
        existingNumbers: invoices.map((i) => i.invoiceNo),
        branchCode: br,
      }),
      issueDate: new Date().toISOString().slice(0, 10),
      dueDate: prefillLpo.validUntil || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
      lpoNo: prefillLpo.lpoNo,
      customerName: prefillLpo.contactName,
      customerEmail: prefillLpo.contactEmail,
      customerAddress: prefillLpo.contactAddress,
      currency: cur,
      fxRateToBase: prefillLpo.fxRateToBase || getDefaultFxRate(cur, tenant.currency),
      serviceRenderedSummary:
        prefillLpo.notes ||
        `Services authorized under ${prefillLpo.lpoNo}${prefillLpo.bookingRef ? ` (${prefillLpo.bookingRef})` : ''}`,
      lineItems:
        prefillLpo.lineItems.length > 0
          ? prefillLpo.lineItems.map((l) => ({
              description: l.description,
              qty: l.qty,
              rate: l.unitPrice,
              amount: l.amount,
            }))
          : [{ ...EMPTY_LINE }],
      taxEnabled: prefillLpo.taxTotal > 0,
      taxRate:
        prefillLpo.subtotal > 0 && prefillLpo.taxTotal > 0
          ? Number(((prefillLpo.taxTotal / prefillLpo.subtotal) * 100).toFixed(2))
          : 16,
      paidAmount: 0,
    });
    onClearPrefillLpo?.();
  }, [prefillLpo, activeBranchCode, invoices, tenant, onClearPrefillLpo]);

  useEffect(() => {
    if (!focusInvoiceId) return;
    const found = invoices.find((inv) => inv.id === focusInvoiceId);
    if (found) {
      setSelectedId(found.id);
      setForm(buildInitialForm(found));
      setFeedback(null);
    }
    onClearFocus?.();
  }, [focusInvoiceId, invoices, onClearFocus]);

  const selectInvoiceForEdit = (inv: Invoice | null) => {
    setFeedback(null);
    if (!inv) {
      setSelectedId('new');
      setForm(buildInitialForm(null));
    } else {
      setSelectedId(inv.id);
      setForm(buildInitialForm(inv));
    }
  };

  const handleSelectClientContact = (contactId: string) => {
    const found = clientContacts.find((c) => c.id === contactId);
    if (!found) {
      setForm((prev) => ({ ...prev, clientId: '' }));
      return;
    }
    setForm((prev) => {
      const nextCur = found.currency;
      const convertedItems =
        prev.currency !== nextCur
          ? prev.lineItems.map((item) => {
              const nextRate = convertCurrencyAmount(item.rate, prev.currency, nextCur);
              return {
                ...item,
                rate: nextRate,
                amount: Number(((Number(item.qty) || 0) * nextRate).toFixed(2)),
              };
            })
          : prev.lineItems;
      return {
        ...prev,
        clientId: found.id,
        customerName: found.name,
        customerEmail: found.email,
        customerAddress: found.address,
        currency: nextCur,
        fxRateToBase: getDefaultFxRate(nextCur, tenant.currency),
        lineItems: convertedItems,
        paidAmount:
          prev.currency !== nextCur
            ? convertCurrencyAmount(prev.paidAmount, prev.currency, nextCur)
            : prev.paidAmount,
      };
    });
  };

  const handleSelectBooking = (bookingId: string) => {
    const b = bookings.find((bk) => bk.id === bookingId);
    if (!b) {
      setForm((prev) => ({ ...prev, bookingId: '' }));
      return;
    }
    const found = clientContacts.find((c) => c.id === b.clientId);
    setForm((prev) => ({
      ...prev,
      bookingId: b.id,
      branchCode: b.branchCode,
      clientId: b.clientId,
      customerName: b.clientName,
      customerEmail: b.clientEmail || found?.email || prev.customerEmail,
      customerAddress: found?.address || prev.customerAddress,
      dueDate: b.balanceDueDate || prev.dueDate,
      lpoNo: prev.lpoNo || b.bookingRef,
      serviceRenderedSummary: `Booking ${b.bookingRef} · ${b.favourOf} (${b.startDate} to ${b.endDate})`,
    }));
  };

  const computedTotals = useMemo(
    () => computeInvoiceTotals(form.lineItems, form.taxEnabled, form.taxRate),
    [form.lineItems, form.taxEnabled, form.taxRate]
  );
  const computedTotal = computedTotals.totalDue;

  const livePreviewInvoice: Invoice = useMemo(() => {
    const cleanItems = form.lineItems.map((it) => ({
      description: it.description,
      qty: Number(it.qty) || 0,
      rate: Number(it.rate) || 0,
      amount: Number(((Number(it.qty) || 0) * (Number(it.rate) || 0)).toFixed(2)),
    }));
    const paid = Math.min(computedTotal, Math.max(0, Number(form.paidAmount) || 0));
    const draft: Invoice = {
      id: selectedInvoice?.id || 'draft',
      tenantId: tenant.id,
      branchCode: form.branchCode,
      invoiceType: form.invoiceType,
      bookingId: form.bookingId,
      clientId: form.clientId,
      agencySnapshot: {
        name: tenant.name,
        legalName: tenant.legalName,
        address: tenant.poBoxAddress,
        phone: tenant.phone,
        email: tenant.email,
        logoUrl: tenant.logoUrl || '',
      },
      invoiceNo: form.invoiceNo || 'INV-DRAFT',
      issueDate: form.issueDate,
      dueDate: form.dueDate,
      lpoNo: form.lpoNo,
      customerName: form.customerName || 'Client Name',
      customerEmail: form.customerEmail || 'client@example.com',
      customerAddress: form.customerAddress,
      serviceRenderedSummary: form.serviceRenderedSummary,
      lineItems: cleanItems,
      taxEnabled: form.taxEnabled,
      taxRate: computedTotals.taxRate,
      subtotal: computedTotals.subtotal,
      taxAmount: computedTotals.taxAmount,
      totalDue: computedTotal,
      paidAmount: paid,
      currency: form.currency,
      fxRateToBase: form.fxRateToBase,
      version: selectedInvoice?.version || 1,
      status: selectedInvoice?.status || 'pending',
      portalToken: selectedInvoice?.portalToken || 'preview',
      lastReminderSentAt: selectedInvoice?.lastReminderSentAt || '',
      reminderCount: selectedInvoice?.reminderCount || 0,
      createdBy: selectedInvoice?.createdBy || userUid,
    };
    draft.status = computeEffectiveStatus(draft);
    return draft;
  }, [form, computedTotals, computedTotal, selectedInvoice, tenant, userUid]);

  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      const effective = computeEffectiveStatus(inv);
      if (statusFilter !== 'all' && effective !== statusFilter) return false;
      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return (
        inv.invoiceNo.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        inv.lpoNo.toLowerCase().includes(q) ||
        inv.customerEmail.toLowerCase().includes(q)
      );
    });
  }, [invoices, statusFilter, searchTerm]);

  const updateLineItem = (idx: number, field: keyof InvoiceLineItem, value: string | number) => {
    setForm((prev) => {
      const next = [...prev.lineItems];
      const item = { ...next[idx] };
      if (field === 'description') {
        item.description = String(value).slice(0, 240);
      } else if (field === 'qty') {
        item.qty = Math.max(0, Number(value) || 0);
      } else if (field === 'rate') {
        item.rate = Math.max(0, Number(value) || 0);
      }
      item.amount = Number((item.qty * item.rate).toFixed(2));
      next[idx] = item;
      return { ...prev, lineItems: next };
    });
  };

  const addLineItem = () => {
    if (form.lineItems.length >= FIELD_LIMITS.MAX_LINE_ITEMS) return;
    setForm((prev) => ({
      ...prev,
      lineItems: [...prev.lineItems, { ...EMPTY_LINE }],
    }));
  };

  const removeLineItem = (idx: number) => {
    if (form.lineItems.length <= 1) return;
    setForm((prev) => ({
      ...prev,
      lineItems: prev.lineItems.filter((_, i) => i !== idx),
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const invoiceNo = form.invoiceNo.trim();
    if (!FIELD_LIMITS.DOC_NO_PATTERN.test(invoiceNo) || invoiceNo.length > FIELD_LIMITS.MAX_INVOICE_NO) {
      setFeedback({
        type: 'err',
        text: 'Invoice No must use letters, numbers, hyphens, slashes, or underscores only.',
      });
      return;
    }
    if (!form.customerName.trim() || !form.customerEmail.trim()) {
      setFeedback({ type: 'err', text: 'Customer Name and Billing Email are required.' });
      return;
    }

    const isNew = !selectedInvoice;
    if (isNew && tenant.monthlyDocLimit > 0 && monthlyDocsUsed >= tenant.monthlyDocLimit) {
      setFeedback({
        type: 'err',
        text: `Monthly document cap (${tenant.monthlyDocLimit}) reached on ${tenant.packageName}. Upgrade your plan in Settings & Plans to continue.`,
      });
      return;
    }

    setSaving(true);
    const cleanItems = form.lineItems
      .filter((it) => it.description.trim().length > 0)
      .slice(0, FIELD_LIMITS.MAX_LINE_ITEMS)
      .map((it) => ({
        description: it.description.trim().slice(0, 240),
        qty: Math.max(0, Number(it.qty) || 0),
        rate: Math.max(0, Number(it.rate) || 0),
        amount: Number(((Number(it.qty) || 0) * (Number(it.rate) || 0)).toFixed(2)),
      }));

    const { subtotal, taxRate, taxAmount, totalDue } = computeInvoiceTotals(
      cleanItems,
      form.taxEnabled,
      form.taxRate
    );
    const ledgerLockedPaid = selectedInvoice
      ? getInvoicePaymentInstallments(selectedInvoice, payments).reduce(
          (sum, row) => sum + (Number(row.allocatedAmount) || 0),
          0
        )
      : 0;
    const paidAmount =
      ledgerLockedPaid > 0
        ? Number(selectedInvoice?.paidAmount ?? ledgerLockedPaid)
        : Math.min(totalDue, Math.max(0, Number(form.paidAmount) || 0));
    const effectiveStatus = computeEffectiveStatus({
      dueDate: form.dueDate,
      totalDue,
      paidAmount,
      status: selectedInvoice?.status === 'cancelled' ? 'cancelled' : 'pending',
    });

    const nextVersion = selectedInvoice ? (selectedInvoice.version || 1) + 1 : 1;
    const docId = selectedInvoice ? selectedInvoice.id : generateSafeId(`inv_${invoiceNo}`);
    const payload = {
      tenantId: tenant.id,
      branchCode: form.branchCode.slice(0, 20),
      invoiceType: form.invoiceType,
      bookingId: form.bookingId.slice(0, 128),
      clientId: form.clientId.slice(0, 128),
      agencySnapshot: {
        name: tenant.name.slice(0, 140),
        legalName: tenant.legalName.slice(0, 160),
        address: tenant.poBoxAddress.slice(0, 240),
        phone: tenant.phone.slice(0, 100),
        email: tenant.email.slice(0, 160),
        logoUrl: tenant.logoUrl || '',
      },
      invoiceNo: invoiceNo.slice(0, FIELD_LIMITS.MAX_INVOICE_NO),
      issueDate: form.issueDate.slice(0, FIELD_LIMITS.MAX_DATE),
      dueDate: form.dueDate.slice(0, FIELD_LIMITS.MAX_DATE),
      lpoNo: form.lpoNo.trim().slice(0, FIELD_LIMITS.MAX_LPO),
      customerName: form.customerName.trim().slice(0, FIELD_LIMITS.MAX_NAME),
      customerEmail: form.customerEmail.trim().toLowerCase().slice(0, FIELD_LIMITS.MAX_EMAIL),
      customerAddress: form.customerAddress.trim().slice(0, FIELD_LIMITS.MAX_ADDRESS),
      serviceRenderedSummary: form.serviceRenderedSummary.trim().slice(0, FIELD_LIMITS.MAX_SUMMARY),
      lineItems: cleanItems,
      taxEnabled: Boolean(form.taxEnabled && taxRate > 0),
      taxRate,
      subtotal,
      taxAmount,
      totalDue,
      paidAmount,
      currency: form.currency,
      fxRateToBase: Math.max(0.0001, Number(form.fxRateToBase) || 1),
      version: nextVersion,
      status: effectiveStatus,
      portalToken: selectedInvoice?.portalToken || generateSafeId('ptk'),
      lastReminderSentAt: selectedInvoice?.lastReminderSentAt || '',
      reminderCount: selectedInvoice?.reminderCount || 0,
      createdBy: selectedInvoice?.createdBy || userUid,
    };

    try {
      if (isNew) {
        await apiCreateDoc('invoices', { ...payload, id: docId });
        await onRefresh();
        setSelectedId(docId);
        setFeedback({ type: 'ok', text: `${form.invoiceType} Invoice ${invoiceNo} issued.` });
      } else {
        const { tenantId: _t, createdBy: _c, ...updateFields } = payload;
        await apiUpdateDoc('invoices', docId, updateFields);
        await onRefresh();
        setFeedback({ type: 'ok', text: `Invoice ${invoiceNo} updated (Rev ${nextVersion}).` });
      }
    } catch (error) {
      setFeedback({ type: 'err', text: error instanceof Error ? error.message : 'Unable to save invoice.' });
    } finally {
      setSaving(false);
    }
  };

  // Eligible open invoices in the same currency & client for multi-invoice allocation
  const modalEligibleInvoices = useMemo(() => {
    if (!payModalAnchor) return [];
    return invoices.filter(
      (i) =>
        i.currency === payModalAnchor.currency &&
        i.status !== 'cancelled' &&
        i.totalDue - i.paidAmount > 0.005 &&
        ((payModalAnchor.clientId && i.clientId === payModalAnchor.clientId) ||
          i.customerEmail.toLowerCase() === payModalAnchor.customerEmail.toLowerCase())
    );
  }, [payModalAnchor, invoices]);

  const openPaymentModal = (inv: Invoice) => {
    const rem = Math.max(0, Number((inv.totalDue - inv.paidAmount).toFixed(2)));
    const existingCount = getInvoicePaymentInstallments(inv, payments).length;
    setPayModalAnchor(inv);
    setPayForm({
      receiptNo: `RCT-${1001 + payments.length}`,
      paymentDate: new Date().toISOString().slice(0, 10),
      paymentTime: new Date().toTimeString().slice(0, 5),
      method: 'bank_transfer',
      reference: `EFT-${Date.now().toString(36).toUpperCase().slice(-6)}`,
      notes: existingCount > 0 ? `Installment #${existingCount + 1}` : '',
      fxRateToBase: inv.fxRateToBase || getDefaultFxRate(inv.currency, tenant.currency),
      allocations: { [inv.id]: rem },
    });
  };

  const handleCommitPaymentAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalAnchor) return;

    const allocList: Array<{ inv: Invoice; amount: number }> = [];
    for (const inv of modalEligibleInvoices) {
      const amt = Number((payForm.allocations[inv.id] || 0).toFixed(2));
      const maxRem = Math.max(0, Number((inv.totalDue - inv.paidAmount).toFixed(2)));
      if (amt > 0) {
        allocList.push({ inv, amount: Math.min(amt, maxRem) });
      }
    }
    if (allocList.length === 0) return;

    setSavingPay(true);
    const totalReceipt = Number(allocList.reduce((s, a) => s + a.amount, 0).toFixed(2));
    const primaryInv = allocList[0].inv;

    try {
      await apiAllocatePayment({
        receiptNo: payForm.receiptNo.trim().slice(0, 60) || `RCT-${Date.now().toString(36).toUpperCase()}`,
        paymentDate: payForm.paymentDate.slice(0, 20),
        paymentTime: payForm.paymentTime.slice(0, 5),
        method: payForm.method,
        reference: payForm.reference.trim().slice(0, 120) || `PAY-${Date.now().toString(36).toUpperCase()}`,
        notes: payForm.notes.trim().slice(0, 400),
        fxRateToBase: Math.max(0.0001, Number(payForm.fxRateToBase) || 1),
        allocations: allocList.map((a) => ({ invoiceId: a.inv.id, amount: a.amount })),
      });
      await onRefresh();
      if (allocList.some((a) => a.inv.id === selectedId)) {
        const updatedSel = allocList.find((a) => a.inv.id === selectedId);
        if (updatedSel) {
          setForm((prev) => ({
            ...prev,
            paidAmount: Number((updatedSel.inv.paidAmount + updatedSel.amount).toFixed(2)),
          }));
        }
      }
      setPayModalAnchor(null);
      setFeedback({
        type: 'ok',
        text: `Receipt ${payForm.receiptNo} (${formatMoney(totalReceipt, primaryInv.currency)}) recorded on ${payForm.paymentDate} at ${payForm.paymentTime}.`,
      });
    } catch (error) {
      setFeedback({ type: 'err', text: error instanceof Error ? error.message : 'Unable to allocate payment.' });
    } finally {
      setSavingPay(false);
    }
  };

  const handleTogglePaymentReconciled = async (payment: Payment) => {
    try {
      await apiUpdateDoc('payments', payment.id, { reconciled: !payment.reconciled });
      await onRefresh();
    } catch (error) {
      setFeedback({
        type: 'err',
        text: error instanceof Error ? error.message : 'Unable to update reconciliation status.',
      });
    }
  };

  const selectedInvoiceInstallments = useMemo(
    () => (selectedInvoice ? getInvoicePaymentInstallments(selectedInvoice, payments) : []),
    [selectedInvoice, payments]
  );

  const recordedPaymentsTotal = useMemo(
    () =>
      Number(
        selectedInvoiceInstallments
          .reduce((sum, row) => sum + (Number(row.allocatedAmount) || 0), 0)
          .toFixed(2)
      ),
    [selectedInvoiceInstallments]
  );

  const isPaidAmountLocked = Boolean(selectedInvoice && recordedPaymentsTotal > 0);

  const handleDeletePaymentBit = async (payment: Payment, allocatedAmount: number) => {
    if (!canDelete) return;
    setDeletingPaymentId(payment.id);
    setFeedback(null);
    try {
      await apiDeleteDoc('payments', payment.id);
      setConfirmDeletePaymentId(null);
      await onRefresh();
      if (selectedInvoice) {
        const nextPaid = Math.max(0, Number((selectedInvoice.paidAmount - allocatedAmount).toFixed(2)));
        setForm((prev) => ({ ...prev, paidAmount: nextPaid }));
      }
      setFeedback({
        type: 'ok',
        text: `Deleted receipt ${payment.receiptNo || payment.reference}. Parent invoice balance and status have been recalculated.`,
      });
    } catch (error) {
      setFeedback({
        type: 'err',
        text: error instanceof Error ? error.message : 'Unable to delete payment receipt.',
      });
    } finally {
      setDeletingPaymentId(null);
    }
  };

  const handleDeleteInvoice = async (inv: Invoice) => {
    const linkedCount = getInvoicePaymentInstallments(inv, payments).length;
    if (linkedCount > 0) {
      setFeedback({
        type: 'err',
        text: `Cannot delete ${inv.invoiceNo}: ${linkedCount} linked payment receipt${linkedCount === 1 ? '' : 's'} exist. Delete the payment receipt${linkedCount === 1 ? '' : 's'} first so balances stay reconciled.`,
      });
      return;
    }
    try {
      await apiDeleteDoc('invoices', inv.id);
      await onRefresh();
      if (selectedId === inv.id) {
        selectInvoiceForEdit(null);
      }
      setFeedback({ type: 'ok', text: `Deleted ${inv.invoiceNo}.` });
    } catch (error) {
      setFeedback({ type: 'err', text: error instanceof Error ? error.message : 'Unable to delete invoice.' });
    }
  };

  const handleCopyPortalLink = async (inv: Invoice) => {
    const url = `${window.location.origin}/?portal=1&tenant=${encodeURIComponent(tenant.id)}&invoice=${encodeURIComponent(inv.id)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(inv.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setFeedback({ type: 'ok', text: `Portal link: ${url}` });
    }
  };

  const handleDownloadPdf = async () => {
    setExporting(true);
    try {
      await exportInvoiceToPdf(livePreviewInvoice, payments, tenant.logoUrl);
    } finally {
      setExporting(false);
    }
  };

  const renderStatus = (inv: Invoice) => {
    const st = computeEffectiveStatus(inv);
    if (st === 'paid') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          Paid
        </span>
      );
    }
    if (st === 'overdue') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700">
          <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
          Overdue
        </span>
      );
    }
    if (st === 'partial') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
          <Clock className="w-3.5 h-3.5 text-amber-600" />
          Partial
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
        <Clock className="w-3.5 h-3.5 text-slate-400" />
        Pending
      </span>
    );
  };

  const totalModalAllocation = modalEligibleInvoices.reduce(
    (s, inv) => s + (Number(payForm.allocations[inv.id]) || 0),
    0
  );

  return (
    <div className="space-y-6">
      {tenant.monthlyDocLimit > 0 && monthlyDocsUsed >= tenant.monthlyDocLimit && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="text-sm text-amber-900">
            Your workspace has used{' '}
            <span className="font-mono-nums font-semibold">
              {monthlyDocsUsed}/{tenant.monthlyDocLimit}
            </span>{' '}
            monthly documents on {tenant.packageName}.
          </div>
          <button
            type="button"
            onClick={onNavigatePlans}
            className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            Upgrade Plan
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg text-xs font-medium border flex items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] opacity-70 hover:opacity-100 whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Invoice Register List */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search invoice, client, LPO..."
                className="pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-emerald-700 w-64"
              />
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {(['all', 'pending', 'partial', 'overdue', 'paid'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`px-2.5 py-1 text-xs font-medium rounded capitalize transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === tab
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => selectInvoiceForEdit(null)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Invoice
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50/70 border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="text-left py-2.5 px-4">Invoice No</th>
                <th className="text-left py-2.5 px-4">Type / Unit</th>
                <th className="text-left py-2.5 px-4">Client / Agency</th>
                <th className="text-left py-2.5 px-4">Due Date</th>
                <th className="text-right py-2.5 px-4">Total</th>
                <th className="text-right py-2.5 px-4">Balance</th>
                <th className="text-left py-2.5 px-4">Status</th>
                <th className="text-right py-2.5 px-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-sm text-slate-500">
                    No invoices match this filter. Click &ldquo;New Invoice&rdquo; to issue one.
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((inv) => {
                  const bal = Math.max(0, inv.totalDue - inv.paidAmount);
                  const isActive = inv.id === selectedId;
                  const effective = computeEffectiveStatus(inv);
                  const invInstallments = getInvoicePaymentInstallments(inv, payments);
                  return (
                    <tr
                      key={inv.id}
                      onClick={() => selectInvoiceForEdit(inv)}
                      className={`cursor-pointer transition-colors ${
                        isActive ? 'bg-emerald-50/50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2.5 px-4 font-mono-nums font-medium text-slate-900 whitespace-nowrap">
                        {inv.invoiceNo}
                        {(inv.version || 1) > 1 && (
                          <span className="ml-1 text-[11px] text-slate-400">Rev {inv.version}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {inv.invoiceType || 'Advance'} · {inv.branchCode || 'ATS'}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900 truncate max-w-[200px]">{inv.customerName}</div>
                        <div className="text-xs text-slate-500 truncate max-w-[200px]">{inv.customerEmail}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono-nums text-slate-600 whitespace-nowrap">{inv.dueDate}</td>
                      <td className="py-2.5 px-4 text-right font-mono-nums text-slate-900 whitespace-nowrap">
                        <div>{formatMoney(inv.totalDue, inv.currency)}</div>
                        {inv.paidAmount > 0 && (
                          <div className="text-[11px] text-emerald-700">
                            Paid {formatMoney(inv.paidAmount, inv.currency)}
                            {invInstallments.length > 0 ? ` (${invInstallments.length} bit${invInstallments.length === 1 ? '' : 's'})` : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-nums font-medium text-slate-900 whitespace-nowrap">
                        {formatMoney(bal, inv.currency)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">{renderStatus(inv)}</td>
                      <td
                        className="py-2.5 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleCopyPortalLink(inv)}
                            title="Copy Customer Portal Link"
                            className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenPortalPreview(inv)}
                            title="Open in Customer Portal"
                            className="p-1.5 text-slate-500 hover:text-emerald-800 rounded hover:bg-slate-100"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                          {effective !== 'paid' && (
                            <button
                              type="button"
                              onClick={() => void onSendReminder(inv)}
                              title="Send Overdue / Payment Reminder"
                              className="p-1.5 text-slate-500 hover:text-amber-700 rounded hover:bg-slate-100"
                            >
                              <Mail className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {bal > 0 && (
                            <button
                              type="button"
                              onClick={() => openPaymentModal(inv)}
                              className="px-2 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-50 rounded whitespace-nowrap"
                            >
                              {invInstallments.length > 0 ? '+ Pay Bit' : 'Record Payment'}
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteInvoice(inv)}
                              title={
                                invInstallments.length > 0
                                  ? `Delete blocked: ${invInstallments.length} linked payment receipt(s)`
                                  : 'Delete Invoice'
                              }
                              className={`p-1.5 rounded ${
                                invInstallments.length > 0
                                  ? 'text-slate-300 hover:text-amber-700 hover:bg-amber-50'
                                  : 'text-slate-400 hover:text-rose-700 hover:bg-rose-50'
                              }`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        {copiedId === inv.id && (
                          <span className="ml-2 text-xs text-emerald-700 font-medium">Copied</span>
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

      {/* Split Editor & Live Document Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSave}
          className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-6 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <h3 className="text-base font-semibold text-slate-900">
              {selectedInvoice ? `Edit ${selectedInvoice.invoiceNo}` : 'Issue Advance / Proforma Invoice'}
            </h3>
            <div className="flex items-center gap-2">
              <select
                value={form.invoiceType}
                onChange={(e) => setForm({ ...form, invoiceType: e.target.value as InvoiceType })}
                className="text-xs border border-slate-200 rounded px-2 py-1 bg-white"
              >
                <option value="Advance">Advance</option>
                <option value="Proforma">Proforma</option>
                <option value="Tax Invoice">Tax Invoice</option>
              </select>
              <select
                value={form.currency}
                onChange={(e) => {
                  const nextCur = e.target.value as CurrencyCode;
                  setForm((prev) => {
                    if (prev.currency === nextCur) return prev;
                    const prevCur = prev.currency;
                    const convertedItems = prev.lineItems.map((item) => {
                      const nextRate = convertCurrencyAmount(item.rate, prevCur, nextCur);
                      return {
                        ...item,
                        rate: nextRate,
                        amount: Number(((Number(item.qty) || 0) * nextRate).toFixed(2)),
                      };
                    });
                    return {
                      ...prev,
                      currency: nextCur,
                      fxRateToBase: getDefaultFxRate(nextCur, tenant.currency),
                      lineItems: convertedItems,
                      paidAmount: convertCurrencyAmount(prev.paidAmount, prevCur, nextCur),
                    };
                  });
                }}
                className="text-xs border border-slate-200 rounded px-2 py-1 bg-white font-mono-nums"
              >
                <option value="USD">USD</option>
                <option value="KES">KES</option>
                <option value="EUR">EUR</option>
              </select>
            </div>
          </div>

          {form.currency !== tenant.currency && (
            <div className="bg-stone-50 border border-slate-200 rounded-md px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-slate-700 font-medium">
                FX Rate (1 {form.currency} = ? {tenant.currency})
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="0.000001"
                  min="0.000001"
                  value={form.fxRateToBase}
                  onChange={(e) => setForm({ ...form, fxRateToBase: Number(e.target.value) || 1 })}
                  className="w-28 px-2 py-1 text-xs font-mono-nums border border-slate-200 rounded bg-white text-right"
                />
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
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-slate-200 rounded bg-white text-emerald-800 hover:bg-emerald-50"
                >
                  <RefreshCw className={`w-3 h-3 ${syncingFx ? 'animate-spin' : ''}`} />
                  Live Rate
                </button>
              </div>
            </div>
          )}

          {feedback && (
            <div
              className={`px-3.5 py-2.5 rounded-md text-xs font-medium border ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Quick Link to Booking or Contact */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Link Booking File</label>
              <select
                value={form.bookingId}
                onChange={(e) => handleSelectBooking(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="">Standalone Invoice</option>
                {bookings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bookingRef} · {b.favourOf}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Client / Agent Directory</label>
              <select
                value={form.clientId}
                onChange={(e) => handleSelectClientContact(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="">Custom Client</option>
                {clientContacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.currency})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-slate-700">Invoice No</label>
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      invoiceNo: formatDocumentNumber({
                        docType: 'invoice',
                        tenant,
                        existingNumbers: invoices.map((i) => i.invoiceNo),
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
                value={form.invoiceNo}
                onChange={(e) => setForm({ ...form, invoiceNo: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md focus:outline-none focus:border-emerald-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">LPO No</label>
              <input
                type="text"
                value={form.lpoNo}
                onChange={(e) => setForm({ ...form, lpoNo: e.target.value })}
                placeholder="e.g. LPO-4021"
                className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md focus:outline-none focus:border-emerald-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
              <input
                type="date"
                required
                value={form.issueDate}
                onChange={(e) => setForm({ ...form, issueDate: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md focus:outline-none focus:border-emerald-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Due Date</label>
              <input
                type="date"
                required
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md focus:outline-none focus:border-emerald-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Client / Agency Name</label>
              <input
                type="text"
                required
                value={form.customerName}
                onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                placeholder="e.g. Rift Valley Expeditions"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-emerald-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Client Billing Email</label>
              <input
                type="email"
                required
                value={form.customerEmail}
                onChange={(e) => setForm({ ...form, customerEmail: e.target.value })}
                placeholder="accounts@client.com"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-emerald-700"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
            <textarea
              rows={2}
              value={form.customerAddress}
              onChange={(e) => setForm({ ...form, customerAddress: e.target.value })}
              placeholder="P.O. Box / Street address"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-emerald-700"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Service rendered</label>
            <textarea
              rows={2}
              value={form.serviceRenderedSummary}
              onChange={(e) => setForm({ ...form, serviceRenderedSummary: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-emerald-700"
            />
          </div>

          {/* Line Items */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">Line Items</span>
              <button
                type="button"
                onClick={addLineItem}
                className="text-xs font-medium text-emerald-800 hover:underline"
              >
                + Add item
              </button>
            </div>
            {form.lineItems.map((item, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  value={item.description}
                  onChange={(e) => updateLineItem(idx, 'description', e.target.value)}
                  placeholder="Safari service description"
                  className="col-span-6 px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                />
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={item.qty}
                  onChange={(e) => updateLineItem(idx, 'qty', e.target.value)}
                  className="col-span-2 px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md text-right"
                />
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={item.rate}
                  onChange={(e) => updateLineItem(idx, 'rate', e.target.value)}
                  className="col-span-3 px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md text-right"
                />
                <button
                  type="button"
                  onClick={() => removeLineItem(idx)}
                  disabled={form.lineItems.length <= 1}
                  className="col-span-1 text-slate-400 hover:text-rose-700 disabled:opacity-30 flex justify-center"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          {/* Optional VAT / Tax Controls */}
          <div className="bg-stone-50 border border-slate-200 rounded-md p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.taxEnabled}
                  onChange={(e) => setForm((prev) => ({ ...prev, taxEnabled: e.target.checked }))}
                  className="rounded border-slate-300 text-emerald-800"
                />
                Apply VAT / Tax
              </label>
              {form.taxEnabled && (
                <div className="flex items-center gap-1.5 text-xs">
                  {[16, 18, 8].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, taxRate: preset }))}
                      className={`px-2 py-0.5 rounded border font-mono-nums ${
                        form.taxRate === preset
                          ? 'bg-emerald-800 text-white border-emerald-800'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {preset}%
                    </button>
                  ))}
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={form.taxRate}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        taxRate: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                      }))
                    }
                    className="w-16 px-2 py-0.5 text-xs font-mono-nums border border-slate-200 rounded bg-white text-right"
                    aria-label="Custom VAT rate percentage"
                  />
                  <span className="text-slate-500">%</span>
                </div>
              )}
            </div>
            {form.taxEnabled && (
              <div className="flex items-center justify-between text-[11px] font-mono-nums text-slate-600 pt-1.5 border-t border-slate-200">
                <span>Subtotal: {formatMoney(computedTotals.subtotal, form.currency)}</span>
                <span>VAT ({computedTotals.taxRate}%): {formatMoney(computedTotals.taxAmount, form.currency)}</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-slate-700">Amount Paid ({form.currency})</label>
                {selectedInvoice && selectedInvoice.totalDue - selectedInvoice.paidAmount > 0 && (
                  <button
                    type="button"
                    onClick={() => openPaymentModal(selectedInvoice)}
                    className="text-[11px] font-medium text-emerald-800 hover:underline"
                  >
                    + Record Bit
                  </button>
                )}
              </div>
              <input
                type="number"
                min={0}
                max={computedTotal}
                step="0.01"
                value={isPaidAmountLocked ? selectedInvoice?.paidAmount ?? form.paidAmount : form.paidAmount}
                disabled={isPaidAmountLocked}
                onChange={(e) => setForm({ ...form, paidAmount: Number(e.target.value) || 0 })}
                className={`w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md ${
                  isPaidAmountLocked ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : ''
                }`}
              />
              {isPaidAmountLocked && (
                <p className="text-[10px] text-slate-500 mt-1">
                  Locked to {selectedInvoiceInstallments.length} recorded payment receipt
                  {selectedInvoiceInstallments.length === 1 ? '' : 's'}. Delete receipts below to adjust balance.
                </p>
              )}
            </div>
            <div className="flex flex-col justify-end text-right">
              <span className="text-xs text-slate-500">TOTAL DUE ({form.currency})</span>
              <span className="text-lg font-bold font-mono-nums text-slate-950">
                {formatMoney(computedTotal, form.currency)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2.5 px-4 text-sm font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50 transition-colors"
            >
              {saving ? 'Saving...' : selectedInvoice ? 'Update Invoice' : 'Save & Issue Invoice'}
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={exporting}
              className="inline-flex items-center gap-2 py-2.5 px-4 text-sm font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              {exporting ? 'Exporting...' : 'PDF'}
            </button>
          </div>
        </form>

        <div className="xl:col-span-7">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-medium text-slate-500">
              Live Invoice Document Preview · {form.invoiceType} · Unit {form.branchCode}
            </span>
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:underline"
            >
              <Download className="w-3.5 h-3.5" />
              Download PDF ({livePreviewInvoice.invoiceNo}.pdf)
            </button>
          </div>
          <InvoicePreviewDocument
            invoice={livePreviewInvoice}
            baseCurrency={tenant.currency}
            payments={payments}
            fallbackLogoUrl={tenant.logoUrl}
          />
        </div>
      </div>

      {/* Payment Installments ("In Bits") Chronological Audit Ledger */}
      {selectedInvoice && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Payment Installments Ledger —{' '}
                <span className="font-mono-nums">{selectedInvoice.invoiceNo}</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Every partial payment bit tracked with exact date, time, receipt reference, channel, staff recorder, and remaining balance.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div className="font-mono-nums text-slate-600">
                Total: <span className="font-semibold text-slate-900">{formatMoney(selectedInvoice.totalDue, selectedInvoice.currency)}</span>
              </div>
              <div className="font-mono-nums text-emerald-800">
                Paid ({selectedInvoiceInstallments.length} bit{selectedInvoiceInstallments.length === 1 ? '' : 's'}):{' '}
                <span className="font-semibold">{formatMoney(selectedInvoice.paidAmount, selectedInvoice.currency)}</span>
              </div>
              <div className="font-mono-nums text-slate-900">
                Remaining:{' '}
                <span className="font-bold">
                  {formatMoney(Math.max(0, selectedInvoice.totalDue - selectedInvoice.paidAmount), selectedInvoice.currency)}
                </span>
              </div>
              {selectedInvoice.totalDue - selectedInvoice.paidAmount > 0 && (
                <button
                  type="button"
                  onClick={() => openPaymentModal(selectedInvoice)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Record Payment Bit
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50/70 border-b border-slate-200 text-slate-500 font-medium">
                  <th className="text-left py-2.5 px-4">#</th>
                  <th className="text-left py-2.5 px-4">Date &amp; Time</th>
                  <th className="text-left py-2.5 px-4">Receipt &amp; Reference</th>
                  <th className="text-left py-2.5 px-4">Method</th>
                  <th className="text-left py-2.5 px-4">Details / Recorded By</th>
                  <th className="text-right py-2.5 px-4">Amount Paid</th>
                  <th className="text-right py-2.5 px-4">Cumulative Paid</th>
                  <th className="text-right py-2.5 px-4">Balance After</th>
                  <th className="text-right py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selectedInvoiceInstallments.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-sm text-slate-500">
                      No payment installments recorded yet for {selectedInvoice.invoiceNo}. Click &ldquo;Record Payment Bit&rdquo; to log a deposit or full settlement.
                    </td>
                  </tr>
                ) : (
                  selectedInvoiceInstallments.map((row) => (
                    <tr key={row.payment.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono-nums font-semibold text-slate-600">
                        Bit #{row.installmentNumber}
                      </td>
                      <td className="py-2.5 px-4 font-mono-nums text-slate-900 whitespace-nowrap">
                        <div>{row.date}</div>
                        <div className="text-[11px] text-slate-500">
                          {row.time !== '--:--' ? `Time ${row.time}` : 'Time not specified'}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono-nums text-slate-900 whitespace-nowrap">
                        <div className="font-semibold">{row.payment.receiptNo || '-'}</div>
                        <div className="text-[11px] text-slate-500">{row.payment.reference}</div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                        {formatPaymentMethodLabel(row.payment.method)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 max-w-[240px]">
                        <div>{row.payment.notes || 'Installment receipt'}</div>
                        {row.payment.recordedByName && (
                          <div className="text-[11px] text-slate-500">By {row.payment.recordedByName}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-nums font-semibold text-emerald-800 whitespace-nowrap">
                        {formatMoney(row.allocatedAmount, selectedInvoice.currency)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-nums text-slate-700 whitespace-nowrap">
                        {formatMoney(row.cumulativePaid, selectedInvoice.currency)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-nums font-semibold text-slate-950 whitespace-nowrap">
                        {formatMoney(row.remainingAfter, selectedInvoice.currency)}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          <button
                            type="button"
                            onClick={() => void handleTogglePaymentReconciled(row.payment)}
                            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border ${
                              row.payment.reconciled
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {row.payment.reconciled ? (
                              <>
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                Reconciled
                              </>
                            ) : (
                              <>
                                <Clock className="w-3 h-3 text-slate-400" />
                                Pending
                              </>
                            )}
                          </button>
                          {canDelete && (
                            confirmDeletePaymentId === row.payment.id ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={deletingPaymentId === row.payment.id}
                                  onClick={() => void handleDeletePaymentBit(row.payment, row.allocatedAmount)}
                                  className="px-2 py-1 text-[11px] font-medium bg-rose-700 text-white rounded hover:bg-rose-800 disabled:opacity-50"
                                >
                                  {deletingPaymentId === row.payment.id ? '...' : 'Confirm'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePaymentId(null)}
                                  className="px-1.5 py-1 text-[11px] text-slate-500 hover:text-slate-900"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                title={
                                  (row.payment.allocations?.length || 0) > 1
                                    ? 'Delete receipt (recalculates all linked invoices)'
                                    : 'Delete payment receipt & recalculate balance'
                                }
                                onClick={() => setConfirmDeletePaymentId(row.payment.id)}
                                className="p-1 text-slate-400 hover:text-rose-700 rounded hover:bg-rose-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Partial / Multi-Invoice Payment Allocation & Receipt Modal */}
      {payModalAnchor && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleCommitPaymentAllocation}
            className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-4 shadow-xl my-8"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-emerald-800" />
                <h3 className="text-base font-semibold text-slate-900">
                  Record Payment Bit / Receipt ({payModalAnchor.currency})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPayModalAnchor(null)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Receipt No</label>
                <input
                  type="text"
                  required
                  value={payForm.receiptNo}
                  onChange={(e) => setPayForm({ ...payForm, receiptNo: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Payment Date</label>
                <input
                  type="date"
                  required
                  value={payForm.paymentDate}
                  onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Payment Time</label>
                <input
                  type="time"
                  required
                  value={payForm.paymentTime}
                  onChange={(e) => setPayForm({ ...payForm, paymentTime: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Method</label>
                <select
                  value={payForm.method}
                  onChange={(e) => setPayForm({ ...payForm, method: e.target.value as PaymentMethod })}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                >
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="mpesa">M-Pesa</option>
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Reference</label>
                <input
                  type="text"
                  required
                  value={payForm.reference}
                  onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Installment Notes / Payer Details
              </label>
              <input
                type="text"
                value={payForm.notes}
                onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })}
                placeholder="e.g. 1st deposit bit via M-Pesa Till or KCB Swift confirmation"
                className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md"
              />
            </div>

            {payModalAnchor.currency !== tenant.currency && (
              <div className="bg-stone-50 border border-slate-200 rounded-md px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-medium text-slate-800">
                    Payment FX Rate (1 {payModalAnchor.currency} → {tenant.currency})
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Invoice booked at {payModalAnchor.fxRateToBase || getDefaultFxRate(payModalAnchor.currency, tenant.currency)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.000001"
                    min="0.000001"
                    value={payForm.fxRateToBase}
                    onChange={(e) => setPayForm({ ...payForm, fxRateToBase: Number(e.target.value) || 1 })}
                    className="w-28 px-2 py-1 text-xs font-mono-nums border border-slate-200 rounded bg-white text-right"
                  />
                  <button
                    type="button"
                    disabled={syncingFx}
                    onClick={async () => {
                      setSyncingFx(true);
                      try {
                        const res = await apiFetchLiveFxRates(tenant.currency, true);
                        setLiveFxRates(res);
                        setPayForm((prev) => ({
                          ...prev,
                          fxRateToBase: getDefaultFxRate(payModalAnchor.currency, tenant.currency),
                        }));
                      } catch {
                        // Keep existing FX rate if offline
                      } finally {
                        setSyncingFx(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-slate-200 rounded bg-white text-emerald-800 hover:bg-emerald-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncingFx ? 'animate-spin' : ''}`} />
                    Live Spot
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-800">
                Allocate Payment Bit Across Open Invoices for {payModalAnchor.customerName}
              </div>
              <div className="border border-slate-200 rounded-md divide-y divide-slate-100 max-h-60 overflow-y-auto">
                {modalEligibleInvoices.map((inv) => {
                  const openBal = Math.max(0, Number((inv.totalDue - inv.paidAmount).toFixed(2)));
                  const allocatedNow = Math.min(openBal, Math.max(0, Number(payForm.allocations[inv.id]) || 0));
                  const afterBal = Math.max(0, Number((openBal - allocatedNow).toFixed(2)));
                  const setPct = (pct: number) =>
                    setPayForm({
                      ...payForm,
                      allocations: {
                        ...payForm.allocations,
                        [inv.id]: Number((openBal * pct).toFixed(2)),
                      },
                    });
                  return (
                    <div key={inv.id} className="p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="space-y-0.5">
                        <div className="font-mono-nums font-semibold text-slate-900">{inv.invoiceNo}</div>
                        <div className="text-slate-500 font-mono-nums">
                          Open: {formatMoney(openBal, inv.currency)} · After bit:{' '}
                          <span className="font-semibold text-slate-800">{formatMoney(afterBal, inv.currency)}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-1">
                          {[
                            { label: '25%', pct: 0.25 },
                            { label: '50%', pct: 0.5 },
                            { label: '75%', pct: 0.75 },
                            { label: 'Full', pct: 1 },
                          ].map((opt) => (
                            <button
                              key={opt.label}
                              type="button"
                              onClick={() => setPct(opt.pct)}
                              className="px-2 py-1 text-[11px] font-medium border border-slate-200 rounded text-slate-700 hover:bg-slate-50"
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        <input
                          type="number"
                          min={0}
                          max={openBal}
                          step="0.01"
                          value={payForm.allocations[inv.id] ?? 0}
                          onChange={(e) =>
                            setPayForm({
                              ...payForm,
                              allocations: {
                                ...payForm.allocations,
                                [inv.id]: Math.min(openBal, Math.max(0, Number(e.target.value) || 0)),
                              },
                            })
                          }
                          className="w-32 px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded text-right"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
              <div className="text-xs text-slate-600 space-y-0.5">
                <div>
                  Total Receipt:{' '}
                  <span className="font-mono-nums font-bold text-slate-950">
                    {formatMoney(totalModalAllocation, payModalAnchor.currency)}
                  </span>
                </div>
                <div className="text-[11px] font-mono-nums text-slate-500">
                  Timestamp: {payForm.paymentDate} · {payForm.paymentTime}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPayModalAnchor(null)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPay || totalModalAllocation <= 0}
                  className="px-4 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
                >
                  {savingPay ? 'Recording...' : 'Post Receipt & Allocate'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
