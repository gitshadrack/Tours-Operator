import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock, Copy, Download, Layers, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { apiCreateDoc, apiDeleteDoc, apiFetchLiveFxRates, apiUpdateDoc } from '../api/client';
import {
  AmendmentHistoryEntry,
  Booking,
  calculateNights,
  Contact,
  convertCurrencyAmount,
  CurrencyCode,
  FIELD_LIMITS,
  formatDocumentNumber,
  formatMoney,
  generateSafeId,
  getDefaultFxRate,
  Invoice,
  LocalPurchaseOrder,
  MealPlan,
  setLiveFxRates,
  Tenant,
  Voucher,
  VoucherAction,
  VoucherCopyEdition,
  VoucherRequestStatus,
} from '../types';
import { exportVoucherToPdf } from '../utils/pdfExport';
import { VoucherPreviewDocument } from './VoucherPreviewDocument';

interface VouchersWorkspaceProps {
  tenant: Tenant;
  activeBranchCode: string;
  userUid: string;
  vouchers: Voucher[];
  invoices: Invoice[];
  contacts: Contact[];
  bookings: Booking[];
  prefillBooking?: Booking | null;
  onClearPrefill?: () => void;
  prefillLpo?: LocalPurchaseOrder | null;
  onClearPrefillLpo?: () => void;
  focusVoucherId?: string | null;
  onClearFocus?: () => void;
  monthlyDocsUsed: number;
  onNavigatePlans: () => void;
  onRefresh: () => Promise<void>;
}

export const VouchersWorkspace: React.FC<VouchersWorkspaceProps> = ({
  tenant,
  activeBranchCode,
  userUid,
  vouchers,
  invoices,
  contacts,
  bookings,
  prefillBooking,
  onClearPrefill,
  prefillLpo,
  onClearPrefillLpo,
  focusVoucherId,
  onClearFocus,
  monthlyDocsUsed,
  onNavigatePlans,
  onRefresh,
}) => {
  const [selectedId, setSelectedId] = useState<string>(vouchers[0]?.id || 'new');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | VoucherRequestStatus>('all');
  const [saving, setSaving] = useState(false);
  const [syncingFx, setSyncingFx] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const supplierContacts = useMemo(() => contacts.filter((c) => c.type === 'supplier'), [contacts]);

  const selectedVoucher = useMemo(
    () => vouchers.find((v) => v.id === selectedId) || null,
    [vouchers, selectedId]
  );

  const buildInitialForm = (v: Voucher | null) => {
    const br = activeBranchCode || tenant.businessUnits[0]?.code || 'HQ';
    if (!v) {
      return {
        branchCode: br,
        bookingId: '',
        supplierId: '',
        voucherNo: formatDocumentNumber({
          docType: 'voucher',
          tenant,
          existingNumbers: vouchers.map((item) => item.voucherNo),
          branchCode: br,
        }),
        toRecipient: 'Sarova Mara Game Camp\nMaasai Mara National Reserve',
        unit: br,
        ats: br,
        favourOf: '',
        datesLabel: '3 Nights / 4 Days',
        actionType: 'RESERVE' as VoucherAction,
        dateRequiredIn: '',
        dateRequiredOut: '',
        amendedFromIn: '',
        amendedFromOut: '',
        twinWb: '1',
        singleWb: '',
        doubleWb: '',
        tripleWb: '',
        amendedTwinWb: '',
        amendedSingleWb: '',
        amendedDoubleWb: '',
        amendedTripleWb: '',
        chargeAloha: true,
        extrasDirectCash: true,
        useCustomClause: false,
        customBillingClause: '',
        mealPlan: 'FB' as MealPlan,
        specialRequirementsFlag: true,
        specialRequirements: 'Window safari vehicle seating & vegetarian dinner option for 1 guest.',
        requestStatus: 'CONFIRMED' as VoucherRequestStatus,
        confirmationRef: '',
        followUpDate: '',
        supplierCost: 0,
        supplierCurrency: tenant.currency as CurrencyCode,
        supplierPaidAmount: 0,
        fxRateToBase: 1,
        signedBy: 'Reservations Desk',
        company: tenant.name,
        confirmationDate: new Date().toISOString().slice(0, 10),
        copyEdition: 'WHITE' as VoucherCopyEdition,
        linkedInvoiceId: invoices[0]?.id || '',
      };
    }
    return {
      branchCode: v.branchCode || activeBranchCode || 'ATS',
      bookingId: v.bookingId || '',
      supplierId: v.supplierId || '',
      voucherNo: v.voucherNo,
      toRecipient: v.toRecipient,
      unit: v.unit,
      ats: v.ats,
      favourOf: v.favourOf,
      datesLabel: v.datesLabel,
      actionType: v.actionType,
      dateRequiredIn: v.dateRequiredIn,
      dateRequiredOut: v.dateRequiredOut,
      amendedFromIn: v.amendedFromIn,
      amendedFromOut: v.amendedFromOut,
      twinWb: v.twinWb,
      singleWb: v.singleWb,
      doubleWb: v.doubleWb || '',
      tripleWb: v.tripleWb,
      amendedTwinWb: v.amendedTwinWb,
      amendedSingleWb: v.amendedSingleWb,
      amendedDoubleWb: v.amendedDoubleWb || '',
      amendedTripleWb: v.amendedTripleWb,
      chargeAloha: v.chargeAloha,
      extrasDirectCash: v.extrasDirectCash,
      useCustomClause: Boolean(v.customBillingClause),
      customBillingClause: v.customBillingClause || '',
      mealPlan: v.mealPlan,
      specialRequirementsFlag: v.specialRequirementsFlag,
      specialRequirements: v.specialRequirements,
      requestStatus: v.requestStatus,
      confirmationRef: v.confirmationRef || '',
      followUpDate: v.followUpDate || '',
      supplierCost: v.supplierCost || 0,
      supplierCurrency: v.supplierCurrency || tenant.currency,
      supplierPaidAmount: v.supplierPaidAmount || 0,
      fxRateToBase: v.fxRateToBase || 1,
      signedBy: v.signedBy,
      company: v.company,
      confirmationDate: v.confirmationDate,
      copyEdition: v.copyEdition,
      linkedInvoiceId: v.linkedInvoiceId,
    };
  };

  const [form, setForm] = useState(() => buildInitialForm(selectedVoucher));

  useEffect(() => {
    if (!prefillBooking) return;
    const nights = calculateNights(prefillBooking.startDate, prefillBooking.endDate);
    setSelectedId('new');
    setForm((prev) => ({
      ...buildInitialForm(null),
      branchCode: prefillBooking.branchCode || activeBranchCode || 'ATS',
      bookingId: prefillBooking.id,
      unit: prefillBooking.branchCode || activeBranchCode || 'ATS',
      ats: prefillBooking.bookingRef,
      favourOf: prefillBooking.favourOf,
      dateRequiredIn: prefillBooking.startDate,
      dateRequiredOut: prefillBooking.endDate,
      datesLabel:
        nights > 0 ? `${nights} Nights (${prefillBooking.startDate} - ${prefillBooking.endDate})` : prev.datesLabel,
      specialRequirements: prefillBooking.notes || prev.specialRequirements,
    }));
    onClearPrefill?.();
  }, [prefillBooking, activeBranchCode, onClearPrefill]);

  useEffect(() => {
    if (!prefillLpo) return;
    const linkedBk = bookings.find((b) => b.id === prefillLpo.bookingId);
    const nights = linkedBk ? calculateNights(linkedBk.startDate, linkedBk.endDate) : 0;
    setSelectedId('new');
    setForm((prev) => ({
      ...buildInitialForm(null),
      branchCode: prefillLpo.branchCode || activeBranchCode || 'ATS',
      unit: prefillLpo.branchCode || activeBranchCode || 'ATS',
      bookingId: prefillLpo.bookingId || '',
      supplierId: prefillLpo.contactId || '',
      toRecipient: [prefillLpo.contactName, prefillLpo.contactAddress].filter(Boolean).join('\n'),
      ats: prefillLpo.bookingRef || prefillLpo.lpoNo,
      favourOf: linkedBk?.favourOf || '',
      dateRequiredIn: linkedBk?.startDate || prefillLpo.requiredDate || '',
      dateRequiredOut: linkedBk?.endDate || prefillLpo.validUntil || '',
      datesLabel:
        nights > 0 && linkedBk
          ? `${nights} Nights (${linkedBk.startDate} - ${linkedBk.endDate})`
          : prev.datesLabel,
      supplierCost: prefillLpo.totalAmount || 0,
      supplierCurrency: prefillLpo.currency || tenant.currency,
      fxRateToBase: prefillLpo.fxRateToBase || 1,
      confirmationRef: `LPO ${prefillLpo.lpoNo}`,
      specialRequirements:
        prefillLpo.notes ||
        `Issued against ${prefillLpo.lpoNo}: ${prefillLpo.lineItems.map((l) => l.description).join('; ')}`,
    }));
    onClearPrefillLpo?.();
  }, [prefillLpo, bookings, activeBranchCode, tenant.currency, onClearPrefillLpo]);

  useEffect(() => {
    if (!focusVoucherId) return;
    const found = vouchers.find((v) => v.id === focusVoucherId);
    if (found) {
      setSelectedId(found.id);
      setForm(buildInitialForm(found));
      setFeedback(null);
    }
    onClearFocus?.();
  }, [focusVoucherId, vouchers, onClearFocus]);

  const computedNights = useMemo(
    () => calculateNights(form.dateRequiredIn, form.dateRequiredOut),
    [form.dateRequiredIn, form.dateRequiredOut]
  );

  const selectVoucher = (v: Voucher | null) => {
    setFeedback(null);
    if (!v) {
      setSelectedId('new');
      setForm(buildInitialForm(null));
    } else {
      setSelectedId(v.id);
      setForm(buildInitialForm(v));
    }
  };

  const estimateRateCardCost = (sup: Contact, nightsCount: number, f: typeof form): number => {
    const r = sup.supplierRates;
    if (!r || nightsCount <= 0) return 0;
    const sgl = Number(f.singleWb) || 0;
    const twn = Number(f.twinWb) || 0;
    const dbl = Number(f.doubleWb) || 0;
    const trp = Number(f.tripleWb) || 0;
    const nightly =
      sgl * (r.singleRate || 0) +
      twn * (r.twinRate || 0) +
      dbl * (r.doubleRate || 0) +
      trp * (r.tripleRate || 0);
    return Number((nightly * nightsCount).toFixed(2));
  };

  const handleSelectSupplier = (supplierId: string) => {
    const sup = supplierContacts.find((s) => s.id === supplierId);
    if (!sup) {
      setForm((prev) => ({ ...prev, supplierId: '' }));
      return;
    }
    setForm((prev) => {
      const rates = sup.supplierRates;
      const nightsCount = calculateNights(prev.dateRequiredIn, prev.dateRequiredOut);
      const suggestedCost = estimateRateCardCost(sup, nightsCount, prev);
      return {
        ...prev,
        supplierId: sup.id,
        toRecipient: `${sup.name}\n${sup.address || sup.category}`,
        supplierCurrency: sup.currency,
        fxRateToBase: getDefaultFxRate(sup.currency, tenant.currency),
        mealPlan: rates ? rates.defaultMealPlan : prev.mealPlan,
        chargeAloha: rates ? rates.defaultBillingMode === 'charge_company' : prev.chargeAloha,
        supplierCost:
          suggestedCost > 0
            ? suggestedCost
            : convertCurrencyAmount(prev.supplierCost, prev.supplierCurrency, sup.currency),
        supplierPaidAmount: convertCurrencyAmount(prev.supplierPaidAmount, prev.supplierCurrency, sup.currency),
      };
    });
  };

  const handleSelectBooking = (bookingId: string) => {
    const b = bookings.find((bk) => bk.id === bookingId);
    if (!b) {
      setForm((prev) => ({ ...prev, bookingId: '' }));
      return;
    }
    const nights = calculateNights(b.startDate, b.endDate);
    setForm((prev) => ({
      ...prev,
      bookingId: b.id,
      branchCode: b.branchCode,
      unit: b.branchCode,
      ats: b.bookingRef,
      favourOf: b.favourOf,
      dateRequiredIn: b.startDate,
      dateRequiredOut: b.endDate,
      datesLabel: nights > 0 ? `${nights} Nights` : prev.datesLabel,
    }));
  };

  const livePreviewVoucher: Voucher = useMemo(
    () => ({
      id: selectedVoucher?.id || 'draft',
      tenantId: tenant.id,
      branchCode: form.branchCode,
      bookingId: form.bookingId,
      supplierId: form.supplierId,
      voucherNo: form.voucherNo || '48675',
      toRecipient: form.toRecipient,
      unit: form.unit,
      ats: form.ats,
      favourOf: form.favourOf,
      datesLabel: form.datesLabel,
      actionType: form.actionType,
      dateRequiredIn: form.dateRequiredIn,
      dateRequiredOut: form.dateRequiredOut,
      nights: computedNights,
      amendedFromIn: form.amendedFromIn,
      amendedFromOut: form.amendedFromOut,
      twinWb: form.twinWb,
      singleWb: form.singleWb,
      doubleWb: form.doubleWb,
      tripleWb: form.tripleWb,
      amendedTwinWb: form.amendedTwinWb,
      amendedSingleWb: form.amendedSingleWb,
      amendedDoubleWb: form.amendedDoubleWb,
      amendedTripleWb: form.amendedTripleWb,
      chargeAloha: form.chargeAloha,
      extrasDirectCash: form.extrasDirectCash,
      customBillingClause: form.useCustomClause ? form.customBillingClause : '',
      mealPlan: form.mealPlan,
      specialRequirementsFlag: form.specialRequirementsFlag,
      specialRequirements: form.specialRequirements,
      requestStatus: form.requestStatus,
      confirmationRef: form.confirmationRef,
      followUpDate: form.followUpDate,
      supplierCost: form.supplierCost,
      supplierCurrency: form.supplierCurrency,
      supplierPaidAmount: form.supplierPaidAmount,
      fxRateToBase: form.fxRateToBase,
      version: selectedVoucher?.version || 1,
      amendmentHistory: selectedVoucher?.amendmentHistory || [],
      signedBy: form.signedBy,
      company: form.company,
      confirmationDate: form.confirmationDate,
      copyEdition: form.copyEdition,
      linkedInvoiceId: form.linkedInvoiceId,
      createdBy: selectedVoucher?.createdBy || userUid,
    }),
    [form, computedNights, selectedVoucher, tenant.id, userUid]
  );

  const filteredVouchers = useMemo(() => {
    return vouchers.filter((v) => {
      if (statusFilter !== 'all' && v.requestStatus !== statusFilter) return false;
      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return (
        v.voucherNo.toLowerCase().includes(q) ||
        v.toRecipient.toLowerCase().includes(q) ||
        v.favourOf.toLowerCase().includes(q) ||
        (v.confirmationRef || '').toLowerCase().includes(q)
      );
    });
  }, [vouchers, statusFilter, searchTerm]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const vNo = form.voucherNo.trim();
    if (!FIELD_LIMITS.DOC_NO_PATTERN.test(vNo)) {
      setFeedback({
        type: 'err',
        text: 'Voucher No must contain letters, numbers, hyphens, slashes, or underscores only.',
      });
      return;
    }
    if (!form.toRecipient.trim() || !form.favourOf.trim()) {
      setFeedback({ type: 'err', text: 'TO (Hotel/Lodge) and FAVOUR OF (Guest Name) are required.' });
      return;
    }

    const isNew = !selectedVoucher;
    if (isNew && tenant.monthlyDocLimit > 0 && monthlyDocsUsed >= tenant.monthlyDocLimit) {
      setFeedback({
        type: 'err',
        text: `Monthly document limit (${tenant.monthlyDocLimit}) reached on ${tenant.packageName}. Upgrade your subscription package to issue more documents.`,
      });
      return;
    }

    setSaving(true);
    const docId = selectedVoucher ? selectedVoucher.id : generateSafeId(`vch_${vNo}`);

    const nextVersion = selectedVoucher ? (selectedVoucher.version || 1) + 1 : 1;
    let nextHistory: AmendmentHistoryEntry[] = selectedVoucher?.amendmentHistory
      ? [...selectedVoucher.amendmentHistory]
      : [];

    if (selectedVoucher && (form.actionType === 'AMEND' || form.actionType === 'CANCEL')) {
      nextHistory = [
        {
          date: new Date().toISOString().slice(0, 10),
          summary: `${form.actionType} · Status ${form.requestStatus}`,
          oldDates: `${form.amendedFromIn || selectedVoucher.dateRequiredIn} to ${form.amendedFromOut || selectedVoucher.dateRequiredOut}`,
          newDates: `${form.dateRequiredIn} to ${form.dateRequiredOut}`,
          oldRooms: `S:${form.amendedSingleWb || '-'} T:${form.amendedTwinWb || '-'} D:${form.amendedDoubleWb || '-'} Tr:${form.amendedTripleWb || '-'}`,
          newRooms: `S:${form.singleWb || '-'} T:${form.twinWb || '-'} D:${form.doubleWb || '-'} Tr:${form.tripleWb || '-'}`,
          feeAmount: 0,
          feeCurrency: form.supplierCurrency,
        },
        ...nextHistory,
      ].slice(0, 15);
    }

    const payload: Record<string, unknown> = {
      id: docId,
      tenantId: tenant.id,
      branchCode: form.branchCode.slice(0, 20),
      bookingId: form.bookingId.slice(0, 128),
      supplierId: form.supplierId.slice(0, 128),
      voucherNo: vNo.slice(0, 40),
      toRecipient: form.toRecipient.trim().slice(0, 240),
      unit: form.unit.trim().slice(0, 120),
      ats: form.ats.trim().slice(0, 120),
      favourOf: form.favourOf.trim().slice(0, 160),
      datesLabel: form.datesLabel.trim().slice(0, 100),
      actionType: form.actionType,
      dateRequiredIn: form.dateRequiredIn.trim().slice(0, 20),
      dateRequiredOut: form.dateRequiredOut.trim().slice(0, 20),
      nights: computedNights,
      amendedFromIn: form.amendedFromIn.trim().slice(0, 20),
      amendedFromOut: form.amendedFromOut.trim().slice(0, 20),
      twinWb: form.twinWb.trim().slice(0, 60),
      singleWb: form.singleWb.trim().slice(0, 60),
      doubleWb: form.doubleWb.trim().slice(0, 60),
      tripleWb: form.tripleWb.trim().slice(0, 60),
      amendedTwinWb: form.amendedTwinWb.trim().slice(0, 60),
      amendedSingleWb: form.amendedSingleWb.trim().slice(0, 60),
      amendedDoubleWb: form.amendedDoubleWb.trim().slice(0, 60),
      amendedTripleWb: form.amendedTripleWb.trim().slice(0, 60),
      chargeAloha: Boolean(form.chargeAloha),
      extrasDirectCash: Boolean(form.extrasDirectCash),
      customBillingClause: form.useCustomClause ? form.customBillingClause.trim().slice(0, 240) : '',
      mealPlan: form.mealPlan,
      specialRequirementsFlag: Boolean(form.specialRequirementsFlag),
      specialRequirements: form.specialRequirements.trim().slice(0, FIELD_LIMITS.MAX_SPECIAL_REQ),
      requestStatus: form.requestStatus,
      confirmationRef: form.confirmationRef.trim().slice(0, 80),
      followUpDate: form.followUpDate.trim().slice(0, 20),
      supplierCost: Math.max(0, Number(form.supplierCost) || 0),
      supplierCurrency: form.supplierCurrency,
      supplierPaidAmount: Math.max(0, Number(form.supplierPaidAmount) || 0),
      fxRateToBase: Math.max(0.0001, Number(form.fxRateToBase) || 1),
      version: nextVersion,
      amendmentHistory: nextHistory,
      signedBy: form.signedBy.trim().slice(0, 120),
      company: form.company.trim().slice(0, 120),
      confirmationDate: form.confirmationDate.trim().slice(0, 20),
      copyEdition: form.copyEdition,
      linkedInvoiceId: form.linkedInvoiceId.slice(0, 128),
      createdBy: selectedVoucher?.createdBy || userUid,
    };

    try {
      if (isNew) {
        await apiCreateDoc('vouchers', payload);
        await onRefresh();
        setSelectedId(docId);
        setFeedback({ type: 'ok', text: `Voucher #${vNo} issued.` });
      } else {
        const { tenantId: _t, createdBy: _c, id: _id, ...updateFields } = payload;
        await apiUpdateDoc('vouchers', docId, updateFields);
        await onRefresh();
        setFeedback({ type: 'ok', text: `Voucher #${vNo} updated (Rev ${nextVersion}).` });
      }
    } catch (error) {
      setFeedback({ type: 'err', text: error instanceof Error ? error.message : 'Unable to save voucher.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (v: Voucher) => {
    try {
      await apiDeleteDoc('vouchers', v.id);
      await onRefresh();
      if (selectedId === v.id) selectVoucher(null);
      setFeedback({ type: 'ok', text: `Deleted Voucher #${v.voucherNo}.` });
    } catch (error) {
      setFeedback({ type: 'err', text: error instanceof Error ? error.message : 'Unable to delete voucher.' });
    }
  };

  const handleDownloadPdf = async (triplicateSet: boolean) => {
    setExporting(true);
    try {
      await exportVoucherToPdf(livePreviewVoucher, tenant, triplicateSet);
    } finally {
      setExporting(false);
    }
  };

  const handleCopySummary = async () => {
    const txt = [
      `${tenant.name} — Hotel Voucher #${livePreviewVoucher.voucherNo} (Rev ${livePreviewVoucher.version || 1})`,
      `Action: ${livePreviewVoucher.actionType} | Status: ${livePreviewVoucher.requestStatus}${
        livePreviewVoucher.confirmationRef ? ` | Conf Ref: ${livePreviewVoucher.confirmationRef}` : ''
      }`,
      `To: ${livePreviewVoucher.toRecipient.replace(/\n/g, ', ')}`,
      `In Favour Of: ${livePreviewVoucher.favourOf}`,
      `Dates: ${livePreviewVoucher.dateRequiredIn} to ${livePreviewVoucher.dateRequiredOut} (${computedNights} Nights)`,
      `Rooms: SGL ${livePreviewVoucher.singleWb || 0}, TWN ${livePreviewVoucher.twinWb || 0}, DBL ${
        livePreviewVoucher.doubleWb || 0
      }, TRP ${livePreviewVoucher.tripleWb || 0} | Meal Plan: ${livePreviewVoucher.mealPlan}`,
      `Billing: ${livePreviewVoucher.chargeAloha ? `Charge ${tenant.name}` : 'Client Direct'} · ${
        livePreviewVoucher.customBillingClause || tenant.defaultClause
      }`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(txt);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      setFeedback({ type: 'ok', text: txt });
    }
  };

  return (
    <div className="space-y-6">
      {tenant.monthlyDocLimit > 0 && monthlyDocsUsed >= tenant.monthlyDocLimit && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="text-sm text-amber-900">
            Monthly document limit ({tenant.monthlyDocLimit}) reached on {tenant.packageName}.
          </div>
          <button
            type="button"
            onClick={onNavigatePlans}
            className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Upgrade Plan
          </button>
        </div>
      )}

      {/* Voucher Register */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search voucher no, lodge, guest, conf ref..."
                className="pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-emerald-700 w-72"
              />
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
              {(['all', 'CONFIRMED', 'PENDING', 'WAITLISTED', 'AMENDED', 'CANCELLED'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === st ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st === 'all' ? 'All' : st}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => selectVoucher(null)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Voucher
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50/70 border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="text-left py-2.5 px-4">Voucher No</th>
                <th className="text-left py-2.5 px-4">Supplier / Lodge (TO)</th>
                <th className="text-left py-2.5 px-4">Favour Of</th>
                <th className="text-left py-2.5 px-4">Dates / Follow-up</th>
                <th className="text-right py-2.5 px-4">Supplier Cost</th>
                <th className="text-left py-2.5 px-4">Confirmation</th>
                <th className="text-right py-2.5 px-4">Delete</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredVouchers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-sm text-slate-500">
                    No vouchers match this filter. Create your first hotel/safari voucher below.
                  </td>
                </tr>
              ) : (
                filteredVouchers.map((v) => (
                  <tr
                    key={v.id}
                    onClick={() => selectVoucher(v)}
                    className={`cursor-pointer transition-colors ${
                      v.id === selectedId ? 'bg-emerald-50/50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2.5 px-4 font-mono-nums font-medium text-slate-900 whitespace-nowrap">
                      {v.voucherNo}
                      <div className="text-[11px] text-slate-400">
                        {v.branchCode || v.unit} · {v.actionType}
                        {(v.version || 1) > 1 ? ` · Rev ${v.version}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-800 truncate max-w-[200px]">
                      {v.toRecipient.split('\n')[0]}
                      <div className="text-[11px] font-mono-nums text-slate-400">{v.mealPlan}</div>
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{v.favourOf}</td>
                    <td className="py-2.5 px-4 font-mono-nums text-xs text-slate-600 whitespace-nowrap">
                      {v.dateRequiredIn || '-'} ({v.nights || 0}N)
                      {v.followUpDate && (
                        <div className="text-[11px] text-amber-700">Follow-up: {v.followUpDate}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-nums text-xs text-slate-800 whitespace-nowrap">
                      {v.supplierCost && v.supplierCost > 0
                        ? formatMoney(v.supplierCost, v.supplierCurrency || tenant.currency)
                        : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                      {v.requestStatus === 'CONFIRMED' ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-800">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          Confirmed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                          <Clock className="w-3.5 h-3.5 text-amber-600" />
                          {v.requestStatus}
                        </span>
                      )}
                      {v.confirmationRef && (
                        <div className="text-[11px] font-mono-nums text-slate-400">Ref: {v.confirmationRef}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => void handleDelete(v)}
                        className="p-1.5 text-slate-400 hover:text-rose-700 rounded hover:bg-rose-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Editor + Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSave}
          className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-6 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <h3 className="text-base font-semibold text-slate-900">
              {selectedVoucher ? `Edit Voucher #${selectedVoucher.voucherNo}` : 'Issue Hotel / Safari Voucher'}
            </h3>
            <select
              value={form.copyEdition}
              onChange={(e) => setForm({ ...form, copyEdition: e.target.value as VoucherCopyEdition })}
              className="text-xs border border-slate-200 rounded px-2 py-1 bg-white"
            >
              <option value="WHITE">WHITE – HOTEL</option>
              <option value="BLUE">BLUE – HOTEL/ACCOUNTS</option>
              <option value="YELLOW">YELLOW – TOUR OPERATOR</option>
            </select>
          </div>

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

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Link Booking File</label>
              <select
                value={form.bookingId}
                onChange={(e) => handleSelectBooking(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="">Standalone Voucher</option>
                {bookings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bookingRef} · {b.favourOf}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Supplier Directory</label>
              <select
                value={form.supplierId}
                onChange={(e) => handleSelectSupplier(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="">Custom Hotel / Lodge</option>
                {supplierContacts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.category})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Voucher No</label>
              <input
                type="text"
                required
                value={form.voucherNo}
                onChange={(e) => setForm({ ...form, voucherNo: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Action Type</label>
              <select
                value={form.actionType}
                onChange={(e) => setForm({ ...form, actionType: e.target.value as VoucherAction })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
              >
                <option value="RESERVE">RESERVE</option>
                <option value="AMEND">AMEND</option>
                <option value="CANCEL">CANCEL</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">TO (Hotel / Camp / Lodge)</label>
            <textarea
              rows={2}
              required
              value={form.toRecipient}
              onChange={(e) => setForm({ ...form, toRecipient: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">FAVOUR OF (Guest / Party)</label>
              <input
                type="text"
                required
                value={form.favourOf}
                onChange={(e) => setForm({ ...form, favourOf: e.target.value })}
                placeholder="e.g. Dr. Elena Vance & Party"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                DATES {computedNights > 0 ? `(${computedNights} Nights)` : ''}
              </label>
              <input
                type="text"
                value={form.datesLabel}
                onChange={(e) => setForm({ ...form, datesLabel: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">UNIT</label>
              <input
                type="text"
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">ATS / Ref</label>
              <input
                type="text"
                value={form.ats}
                onChange={(e) => setForm({ ...form, ats: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Check-In (IN)</label>
              <input
                type="date"
                value={form.dateRequiredIn}
                onChange={(e) => setForm({ ...form, dateRequiredIn: e.target.value })}
                className="w-full px-3 py-1.5 text-sm font-mono-nums border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Check-Out (OUT)</label>
              <input
                type="date"
                value={form.dateRequiredOut}
                onChange={(e) => setForm({ ...form, dateRequiredOut: e.target.value })}
                className="w-full px-3 py-1.5 text-sm font-mono-nums border border-slate-200 rounded-md"
              />
            </div>
          </div>

          {form.actionType !== 'RESERVE' && (
            <div className="space-y-3 bg-slate-50 p-3 rounded-md border border-slate-200">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Amended From IN</label>
                  <input
                    type="date"
                    value={form.amendedFromIn}
                    onChange={(e) => setForm({ ...form, amendedFromIn: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Amended From OUT</label>
                  <input
                    type="date"
                    value={form.amendedFromOut}
                    onChange={(e) => setForm({ ...form, amendedFromOut: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-4 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Prior SGL</label>
                  <input
                    type="text"
                    value={form.amendedSingleWb}
                    onChange={(e) => setForm({ ...form, amendedSingleWb: e.target.value })}
                    placeholder="0"
                    className="w-full px-2 py-1 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Prior TWN</label>
                  <input
                    type="text"
                    value={form.amendedTwinWb}
                    onChange={(e) => setForm({ ...form, amendedTwinWb: e.target.value })}
                    placeholder="0"
                    className="w-full px-2 py-1 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Prior DBL</label>
                  <input
                    type="text"
                    value={form.amendedDoubleWb}
                    onChange={(e) => setForm({ ...form, amendedDoubleWb: e.target.value })}
                    placeholder="0"
                    className="w-full px-2 py-1 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Prior TRP</label>
                  <input
                    type="text"
                    value={form.amendedTripleWb}
                    onChange={(e) => setForm({ ...form, amendedTripleWb: e.target.value })}
                    placeholder="0"
                    className="w-full px-2 py-1 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Rooming Matrix SGL / TWN / DBL / TRP */}
          <div className="grid grid-cols-4 gap-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">SGL WB</label>
              <input
                type="text"
                value={form.singleWb}
                onChange={(e) => setForm({ ...form, singleWb: e.target.value })}
                placeholder="0"
                className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">TWN WB</label>
              <input
                type="text"
                value={form.twinWb}
                onChange={(e) => setForm({ ...form, twinWb: e.target.value })}
                placeholder="1"
                className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">DBL WB</label>
              <input
                type="text"
                value={form.doubleWb}
                onChange={(e) => setForm({ ...form, doubleWb: e.target.value })}
                placeholder="0"
                className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700 mb-1">TRP WB</label>
              <input
                type="text"
                value={form.tripleWb}
                onChange={(e) => setForm({ ...form, tripleWb: e.target.value })}
                placeholder="0"
                className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
              />
            </div>
          </div>

          {/* Supplier Costing & Confirmation Workflow */}
          <div className="bg-stone-50 border border-slate-200 rounded-lg p-3.5 space-y-3">
            <div className="text-xs font-semibold text-slate-800">
              Supplier Confirmation &amp; Payable Costing
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Supplier Conf. Ref
                </label>
                <input
                  type="text"
                  value={form.confirmationRef}
                  onChange={(e) => setForm({ ...form, confirmationRef: e.target.value })}
                  placeholder="e.g. SRV-99104"
                  className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Follow-Up Date</label>
                <input
                  type="date"
                  value={form.followUpDate}
                  onChange={(e) => setForm({ ...form, followUpDate: e.target.value })}
                  className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Supplier Cost</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.supplierCost}
                  onChange={(e) => setForm({ ...form, supplierCost: Number(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Currency</label>
                <select
                  value={form.supplierCurrency}
                  onChange={(e) => {
                    const nextCur = e.target.value as CurrencyCode;
                    setForm((prev) => {
                      if (prev.supplierCurrency === nextCur) return prev;
                      const prevCur = prev.supplierCurrency;
                      return {
                        ...prev,
                        supplierCurrency: nextCur,
                        fxRateToBase: getDefaultFxRate(nextCur, tenant.currency),
                        supplierCost: convertCurrencyAmount(prev.supplierCost, prevCur, nextCur),
                        supplierPaidAmount: convertCurrencyAmount(prev.supplierPaidAmount, prevCur, nextCur),
                      };
                    });
                  }}
                  className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                >
                  <option value="USD">USD</option>
                  <option value="KES">KES</option>
                  <option value="EUR">EUR</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Paid to Supplier</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.supplierPaidAmount}
                  onChange={(e) => setForm({ ...form, supplierPaidAmount: Number(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                />
              </div>
            </div>
            {form.supplierCurrency !== tenant.currency && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 text-xs">
                <span className="text-slate-600">
                  FX Rate (1 {form.supplierCurrency} = ? {tenant.currency})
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
                          fxRateToBase: getDefaultFxRate(prev.supplierCurrency, tenant.currency),
                        }));
                      } catch {
                        // Keep existing FX rate if offline
                      } finally {
                        setSyncingFx(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-slate-200 rounded bg-white text-emerald-800 hover:bg-emerald-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncingFx ? 'animate-spin' : ''}`} />
                    Live Rate
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={form.chargeAloha}
                onChange={(e) => setForm({ ...form, chargeAloha: e.target.checked })}
                className="rounded border-slate-300"
              />
              Charge {tenant.name}
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={form.extrasDirectCash}
                onChange={(e) => setForm({ ...form, extrasDirectCash: e.target.checked })}
                className="rounded border-slate-300"
              />
              {tenant.defaultClause || 'All extras to be paid direct in cash by client(s)'}
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.useCustomClause}
                onChange={(e) =>
                  setForm({
                    ...form,
                    useCustomClause: e.target.checked,
                    customBillingClause: form.customBillingClause || tenant.defaultClause,
                  })
                }
                className="rounded border-slate-300"
              />
              Override billing / extras clause for this voucher
            </label>
            {form.useCustomClause && (
              <input
                type="text"
                value={form.customBillingClause}
                onChange={(e) => setForm({ ...form, customBillingClause: e.target.value })}
                placeholder="Custom clause printed on voucher..."
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
              />
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Meal Plan</label>
              <select
                value={form.mealPlan}
                onChange={(e) => setForm({ ...form, mealPlan: e.target.value as MealPlan })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
              >
                <option value="BB">BB — Bed & Breakfast</option>
                <option value="HB">HB — Half Board</option>
                <option value="FB">FB — Full Board</option>
                <option value="AI">AI — All Inclusive</option>
                <option value="NONE">Room Only</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Request Status</label>
              <select
                value={form.requestStatus}
                onChange={(e) => setForm({ ...form, requestStatus: e.target.value as VoucherRequestStatus })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
              >
                <option value="CONFIRMED">CONFIRMED</option>
                <option value="PENDING">PENDING</option>
                <option value="WAITLISTED">WAITLISTED</option>
                <option value="AMENDED">AMENDED</option>
                <option value="CANCELLED">CANCELLED</option>
              </select>
            </div>
          </div>

          <div>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 mb-1 cursor-pointer">
              <input
                type="checkbox"
                checked={form.specialRequirementsFlag}
                onChange={(e) => setForm({ ...form, specialRequirementsFlag: e.target.checked })}
              />
              Special Requirements
            </label>
            <textarea
              rows={3}
              value={form.specialRequirements}
              onChange={(e) => setForm({ ...form, specialRequirements: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Signed</label>
              <input
                type="text"
                value={form.signedBy}
                onChange={(e) => setForm({ ...form, signedBy: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Company</label>
              <input
                type="text"
                value={form.company}
                onChange={(e) => setForm({ ...form, company: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Linked Invoice</label>
              <select
                value={form.linkedInvoiceId}
                onChange={(e) => setForm({ ...form, linkedInvoiceId: e.target.value })}
                className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="">None</option>
                {invoices.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoiceNo}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedVoucher?.amendmentHistory && selectedVoucher.amendmentHistory.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-md p-3 space-y-1">
              <div className="text-[11px] font-semibold text-amber-950">Revision &amp; Amendment Log</div>
              {selectedVoucher.amendmentHistory.map((h, i) => (
                <div key={i} className="text-[11px] font-mono-nums text-amber-900">
                  {h.date}: {h.summary} ({h.oldDates} → {h.newDates})
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2.5 px-4 text-sm font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {saving ? 'Saving...' : selectedVoucher ? 'Update Voucher' : 'Save & Issue Voucher'}
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPdf(false)}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 py-2.5 px-3.5 text-xs font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Single PDF
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPdf(true)}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 py-2.5 px-3.5 text-xs font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Layers className="w-3.5 h-3.5" />
              3-Copy Set
            </button>
          </div>
        </form>

        <div className="xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="text-xs font-medium text-slate-500">
              Live Voucher Preview · Edition: {form.copyEdition} · {computedNights} Nights
              {(livePreviewVoucher.version || 1) > 1 ? ` · Rev ${livePreviewVoucher.version}` : ''}
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void handleCopySummary()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-950"
              >
                <Copy className="w-3.5 h-3.5" />
                {copiedSummary ? 'Copied Summary' : 'Copy Share Summary'}
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadPdf(true)}
                disabled={exporting}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 hover:underline"
              >
                <Download className="w-3.5 h-3.5" />
                Export Triplicate PDF Set
              </button>
            </div>
          </div>
          <VoucherPreviewDocument voucher={livePreviewVoucher} tenant={tenant} />
        </div>
      </div>
    </div>
  );
};
