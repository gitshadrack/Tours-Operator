import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Car,
  CheckCircle2,
  ClipboardList,
  Clock,
  DollarSign,
  FileText,
  Plus,
  Receipt,
  Search,
  Trash2,
} from 'lucide-react';
import { apiCreateDoc, apiDeleteDoc, apiUpdateDoc } from '../api/client';
import {
  AmendmentHistoryEntry,
  Booking,
  BookingDispatch,
  BookingRequest,
  BookingStatus,
  calculateNights,
  Contact,
  convertCurrencyAmount,
  CurrencyCode,
  DEFAULT_DISPATCH,
  DispatchStatus,
  formatDocumentNumber,
  formatMoney,
  generateSafeId,
  getDefaultFxRate,
  Invoice,
  LedgerAdjustment,
  LocalPurchaseOrder,
  Payment,
  Tenant,
  TripExpense,
  TripExpenseCategory,
  Voucher,
} from '../types';

interface BookingsWorkspaceProps {
  tenant: Tenant;
  activeBranchCode: string;
  userUid: string;
  bookings: Booking[];
  bookingRequests?: BookingRequest[];
  contacts: Contact[];
  vouchers: Voucher[];
  invoices?: Invoice[];
  payments?: Payment[];
  lpos?: LocalPurchaseOrder[];
  tripExpenses?: TripExpense[];
  adjustments?: LedgerAdjustment[];
  canDelete: boolean;
  focusBookingId?: string | null;
  onClearFocus?: () => void;
  onIssueVoucher: (booking: Booking) => void;
  onIssueInvoice: (booking: Booking) => void;
  onIssueLpo?: (booking: Booking) => void;
  onRefresh: () => Promise<void>;
}

type DateOperationFilter =
  | 'all'
  | 'check_ins'
  | 'check_outs'
  | 'pending_confirmations'
  | 'payment_due'
  | 'active_trips';

export const BookingsWorkspace: React.FC<BookingsWorkspaceProps> = ({
  tenant,
  activeBranchCode,
  userUid,
  bookings,
  bookingRequests = [],
  contacts,
  vouchers,
  invoices = [],
  payments = [],
  lpos = [],
  tripExpenses = [],
  adjustments = [],
  canDelete,
  focusBookingId,
  onClearFocus,
  onIssueVoucher,
  onIssueInvoice,
  onIssueLpo,
  onRefresh,
}) => {
  const [viewMode, setViewMode] = useState<'table' | 'calendar'>('table');
  const [statusFilter, setStatusFilter] = useState<'all' | BookingStatus>('all');
  const [dateOpsFilter, setDateOpsFilter] = useState<DateOperationFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [calendarMonth, setCalendarMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [showForm, setShowForm] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [marginBooking, setMarginBooking] = useState<Booking | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [feedbackIsError, setFeedbackIsError] = useState(false);
  const [requestNotesMap, setRequestNotesMap] = useState<Record<string, string>>({});
  const [resolvingReqId, setResolvingReqId] = useState<string | null>(null);

  useEffect(() => {
    if (!focusBookingId) return;
    const found = bookings.find((b) => b.id === focusBookingId);
    if (found) {
      setSearchTerm(found.bookingRef);
      setMarginBooking(found);
    }
    onClearFocus?.();
  }, [focusBookingId, bookings, onClearFocus]);

  const clientContacts = useMemo(() => contacts.filter((c) => c.type === 'client'), [contacts]);
  const supplierContacts = useMemo(() => contacts.filter((c) => c.type === 'supplier'), [contacts]);
  const dispatchEnabled = tenant.enabledModules?.fleetDispatch !== false;
  const monthPrefix = new Date().toISOString().slice(0, 7);
  const monthlyDocsUsed = useMemo(() => {
    const mBookings = bookings.filter((b) => String(b.createdAt || b.startDate || '').startsWith(monthPrefix)).length;
    const mInvoices = invoices.filter((i) => String(i.createdAt || i.issueDate || '').startsWith(monthPrefix)).length;
    return mBookings + mInvoices;
  }, [bookings, invoices, monthPrefix]);
  const docQuotaReached = tenant.monthlyDocLimit > 0 && monthlyDocsUsed >= tenant.monthlyDocLimit;

  const [form, setForm] = useState({
    branchCode: activeBranchCode || tenant.businessUnits[0]?.code || 'HQ',
    bookingRef: formatDocumentNumber({
      docType: 'booking',
      tenant,
      existingNumbers: bookings.map((b) => b.bookingRef),
      branchCode: activeBranchCode || tenant.businessUnits[0]?.code || 'HQ',
    }),
    clientId: '',
    clientName: '',
    clientEmail: '',
    favourOf: '',
    adults: 2,
    children: 0,
    startDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10),
    balanceDueDate: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
    status: 'Confirmed' as BookingStatus,
    notes: '',
    dispatch: { ...DEFAULT_DISPATCH } as BookingDispatch,
    amendmentSummary: '',
    cancellationFee: 0,
    refundAmount: 0,
  });

  // Inline Trip Expense form state inside Margin Inspector
  const [expForm, setExpForm] = useState({
    category: 'Transport / Fuel' as TripExpenseCategory,
    supplierId: '',
    supplierName: '',
    voucherId: '',
    description: '',
    currency: tenant.currency as CurrencyCode,
    amount: 0,
    fxRateToBase: 1,
    expenseDate: new Date().toISOString().slice(0, 10),
    paymentStatus: 'unpaid' as 'unpaid' | 'paid',
    reference: '',
  });
  const [savingExpense, setSavingExpense] = useState(false);

  const openCreate = () => {
    setEditingBooking(null);
    setFeedback(null);
    const br = activeBranchCode || tenant.businessUnits[0]?.code || 'HQ';
    setForm({
      branchCode: br,
      bookingRef: formatDocumentNumber({
        docType: 'booking',
        tenant,
        existingNumbers: bookings.map((b) => b.bookingRef),
        branchCode: br,
      }),
      clientId: clientContacts[0]?.id || '',
      clientName: clientContacts[0]?.name || '',
      clientEmail: clientContacts[0]?.email || '',
      favourOf: '',
      adults: 2,
      children: 0,
      startDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
      endDate: new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10),
      balanceDueDate: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
      status: 'Confirmed',
      notes: '',
      dispatch: { ...DEFAULT_DISPATCH },
      amendmentSummary: '',
      cancellationFee: 0,
      refundAmount: 0,
    });
    setShowForm(true);
  };

  const openEdit = (b: Booking) => {
    setEditingBooking(b);
    setFeedback(null);
    setForm({
      branchCode: b.branchCode,
      bookingRef: b.bookingRef,
      clientId: b.clientId,
      clientName: b.clientName,
      clientEmail: b.clientEmail,
      favourOf: b.favourOf,
      adults: b.adults,
      children: b.children,
      startDate: b.startDate,
      endDate: b.endDate,
      balanceDueDate: b.balanceDueDate,
      status: b.status,
      notes: b.notes,
      dispatch: b.dispatch ? { ...DEFAULT_DISPATCH, ...b.dispatch } : { ...DEFAULT_DISPATCH },
      amendmentSummary: '',
      cancellationFee: b.cancellationFee || 0,
      refundAmount: b.refundAmount || 0,
    });
    setShowForm(true);
  };

  const handleSelectClient = (clientId: string) => {
    const c = clientContacts.find((x) => x.id === clientId);
    if (!c) {
      setForm((p) => ({ ...p, clientId: '' }));
      return;
    }
    setForm((p) => ({
      ...p,
      clientId: c.id,
      clientName: c.name,
      clientEmail: c.email,
    }));
  };

  const computeBookingEconomics = useMemo(() => {
    const map = new Map<
      string,
      {
        billedBase: number;
        collectedBase: number;
        voucherCostsBase: number;
        directExpensesBase: number;
        adjustmentsNetBase: number;
        totalCostBase: number;
        marginBase: number;
        marginPct: number;
        linkedInvoices: Invoice[];
        linkedVouchers: Voucher[];
        linkedExpenses: TripExpense[];
        linkedAdjustments: LedgerAdjustment[];
      }
    >();

    for (const b of bookings) {
      const linkedInvoices = invoices.filter((i) => i.bookingId === b.id && i.status !== 'cancelled');
      const linkedVouchers = vouchers.filter((v) => v.bookingId === b.id && v.requestStatus !== 'CANCELLED');
      const linkedExpenses = tripExpenses.filter((e) => e.bookingId === b.id);
      const linkedAdjustments = adjustments.filter((a) => a.bookingId === b.id);

      const billedBase = linkedInvoices.reduce(
        (s, i) => s + i.totalDue * (i.fxRateToBase || getDefaultFxRate(i.currency, tenant.currency)),
        0
      );
      const collectedBase = linkedInvoices.reduce(
        (s, i) => s + i.paidAmount * (i.fxRateToBase || getDefaultFxRate(i.currency, tenant.currency)),
        0
      );
      const voucherCostsBase = linkedVouchers.reduce((s, v) => {
        const cost = v.supplierCost || 0;
        const rate = v.fxRateToBase || getDefaultFxRate(v.supplierCurrency || tenant.currency, tenant.currency);
        return s + cost * rate;
      }, 0);
      const directExpensesBase = linkedExpenses.reduce(
        (s, e) => s + e.amount * (e.fxRateToBase || getDefaultFxRate(e.currency, tenant.currency)),
        0
      );

      let adjustmentsNetBase = 0;
      for (const a of linkedAdjustments) {
        const baseAmt = a.amount * (a.fxRateToBase || 1);
        if (a.adjustmentType === 'credit_note' || a.adjustmentType === 'refund') {
          adjustmentsNetBase -= baseAmt;
        } else if (a.adjustmentType === 'amendment_fee' || a.adjustmentType === 'cancellation_fee') {
          adjustmentsNetBase += baseAmt;
        }
      }
      if (b.cancellationFee) adjustmentsNetBase += b.cancellationFee;
      if (b.refundAmount) adjustmentsNetBase -= b.refundAmount;

      const netRevenue = Math.max(0, billedBase + adjustmentsNetBase);
      const totalCostBase = voucherCostsBase + directExpensesBase;
      const marginBase = netRevenue - totalCostBase;
      const marginPct = netRevenue > 0 ? (marginBase / netRevenue) * 100 : 0;

      map.set(b.id, {
        billedBase: Number(billedBase.toFixed(2)),
        collectedBase: Number(collectedBase.toFixed(2)),
        voucherCostsBase: Number(voucherCostsBase.toFixed(2)),
        directExpensesBase: Number(directExpensesBase.toFixed(2)),
        adjustmentsNetBase: Number(adjustmentsNetBase.toFixed(2)),
        totalCostBase: Number(totalCostBase.toFixed(2)),
        marginBase: Number(marginBase.toFixed(2)),
        marginPct: Number(marginPct.toFixed(1)),
        linkedInvoices,
        linkedVouchers,
        linkedExpenses,
        linkedAdjustments,
      });
    }
    return map;
  }, [bookings, invoices, vouchers, tripExpenses, adjustments, tenant.currency]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.bookingRef.trim() || !form.favourOf.trim() || !form.clientName.trim()) return;
    setSaving(true);
    setFeedback(null);

    const isNew = !editingBooking;
    const docId = editingBooking?.id || generateSafeId(`bk_${form.bookingRef}`);

    let nextHistory: AmendmentHistoryEntry[] = editingBooking?.amendmentHistory
      ? [...editingBooking.amendmentHistory]
      : [];

    if (
      editingBooking &&
      (editingBooking.startDate !== form.startDate ||
        editingBooking.endDate !== form.endDate ||
        form.status === 'Amended' ||
        form.status === 'Cancelled' ||
        form.amendmentSummary.trim().length > 0)
    ) {
      nextHistory = [
        {
          date: new Date().toISOString().slice(0, 10),
          summary:
            form.amendmentSummary.trim() ||
            `Status ${form.status}: dates ${editingBooking.startDate}→${editingBooking.endDate} updated to ${form.startDate}→${form.endDate}`,
          oldDates: `${editingBooking.startDate} to ${editingBooking.endDate}`,
          newDates: `${form.startDate} to ${form.endDate}`,
          oldRooms: `${editingBooking.adults}A/${editingBooking.children}C`,
          newRooms: `${form.adults}A/${form.children}C`,
          feeAmount: Math.max(0, Number(form.cancellationFee) || 0),
          feeCurrency: tenant.currency,
        },
        ...nextHistory,
      ].slice(0, 15);
    }

    const payload: Record<string, unknown> = {
      tenantId: tenant.id,
      branchCode: form.branchCode.slice(0, 20),
      bookingRef: form.bookingRef.trim().replace(/[^A-Za-z0-9_/-]/g, '-').slice(0, 40),
      clientId: form.clientId.slice(0, 128),
      clientName: form.clientName.trim().slice(0, 160),
      clientEmail: form.clientEmail.trim().toLowerCase().slice(0, 160),
      favourOf: form.favourOf.trim().slice(0, 160),
      adults: Math.max(0, Number(form.adults) || 0),
      children: Math.max(0, Number(form.children) || 0),
      startDate: form.startDate.slice(0, 20),
      endDate: form.endDate.slice(0, 20),
      balanceDueDate: form.balanceDueDate.slice(0, 20),
      status: form.status,
      notes: form.notes.trim().slice(0, 1000),
      dispatch: {
        driverName: form.dispatch.driverName.trim().slice(0, 120),
        driverPhone: form.dispatch.driverPhone.trim().slice(0, 60),
        vehicleReg: form.dispatch.vehicleReg.trim().slice(0, 40),
        vehicleType: form.dispatch.vehicleType.trim().slice(0, 80),
        pickupTime: form.dispatch.pickupTime.trim().slice(0, 40),
        dropoffTime: form.dispatch.dropoffTime.trim().slice(0, 40),
        pickupLocation: form.dispatch.pickupLocation.trim().slice(0, 160),
        dispatchStatus: form.dispatch.dispatchStatus,
      },
      amendmentHistory: nextHistory,
      cancellationFee: Math.max(0, Number(form.cancellationFee) || 0),
      refundAmount: Math.max(0, Number(form.refundAmount) || 0),
      createdBy: editingBooking?.createdBy || userUid,
    };

    try {
      if (isNew) {
        await apiCreateDoc('bookings', { ...payload, id: docId });
      } else {
        const { tenantId: _t, createdBy: _c, ...updateFields } = payload;
        await apiUpdateDoc('bookings', docId, updateFields);
      }
      await onRefresh();
      setShowForm(false);
      setFeedbackIsError(false);
      setFeedback(`Booking ${payload.bookingRef} saved.`);
    } catch (error) {
      setFeedbackIsError(true);
      setFeedback(error instanceof Error ? error.message : 'Unable to save booking.');
    } finally {
      setSaving(false);
    }
  };

  const getBookingLinkedSummary = (b: Booking): string[] => {
    const parts: string[] = [];
    const invCount = invoices.filter((i) => i.bookingId === b.id).length;
    if (invCount) parts.push(`${invCount} invoice${invCount === 1 ? '' : 's'}`);
    const vchCount = vouchers.filter((v) => v.bookingId === b.id).length;
    if (vchCount) parts.push(`${vchCount} voucher${vchCount === 1 ? '' : 's'}`);
    const lpoCount = lpos.filter((l) => l.bookingId === b.id).length;
    if (lpoCount) parts.push(`${lpoCount} LPO${lpoCount === 1 ? '' : 's'}`);
    const expCount = tripExpenses.filter((ex) => ex.bookingId === b.id).length;
    if (expCount) parts.push(`${expCount} expense${expCount === 1 ? '' : 's'}`);
    const reqCount = bookingRequests.filter((r) => r.bookingId === b.id).length;
    if (reqCount) parts.push(`${reqCount} client request${reqCount === 1 ? '' : 's'}`);
    return parts;
  };

  const handleDelete = async (b: Booking) => {
    const linked = getBookingLinkedSummary(b);
    if (linked.length > 0) {
      setFeedbackIsError(true);
      setFeedback(`Cannot delete booking ${b.bookingRef}: still linked to ${linked.join(', ')}.`);
      return;
    }
    try {
      await apiDeleteDoc('bookings', b.id);
      await onRefresh();
      setFeedbackIsError(false);
      setFeedback(`Deleted booking ${b.bookingRef}.`);
    } catch (error) {
      setFeedbackIsError(true);
      setFeedback(error instanceof Error ? error.message : 'Unable to delete booking.');
    }
  };

  const handleAddTripExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!marginBooking || !expForm.description.trim()) return;
    setSavingExpense(true);
    const expId = generateSafeId('exp');

    const payload = {
      id: expId,
      tenantId: tenant.id,
      bookingId: marginBooking.id,
      bookingRef: marginBooking.bookingRef.slice(0, 40),
      supplierId: expForm.supplierId.slice(0, 128),
      supplierName: expForm.supplierName.trim().slice(0, 160),
      voucherId: expForm.voucherId.slice(0, 128),
      category: expForm.category,
      description: expForm.description.trim().slice(0, 240),
      currency: expForm.currency,
      amount: Math.max(0, Number(expForm.amount) || 0),
      fxRateToBase: Math.max(0.0001, Number(expForm.fxRateToBase) || 1),
      expenseDate: expForm.expenseDate.slice(0, 20),
      paymentStatus: expForm.paymentStatus,
      reference: expForm.reference.trim().slice(0, 80),
      createdBy: userUid,
    };

    try {
      await apiCreateDoc('tripExpenses', payload);
      await onRefresh();
      setExpForm((prev) => ({ ...prev, description: '', amount: 0, reference: '' }));
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Unable to save expense.');
    } finally {
      setSavingExpense(false);
    }
  };

  const handleToggleExpensePaid = async (exp: TripExpense) => {
    try {
      await apiUpdateDoc('tripExpenses', exp.id, {
        paymentStatus: exp.paymentStatus === 'paid' ? 'unpaid' : 'paid',
      });
      await onRefresh();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Unable to update expense.');
    }
  };

  const handleDeleteExpense = async (exp: TripExpense) => {
    try {
      await apiDeleteDoc('tripExpenses', exp.id);
      await onRefresh();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Unable to delete expense.');
    }
  };

  const pendingBookingRequests = useMemo(
    () => bookingRequests.filter((r) => r.status === 'pending'),
    [bookingRequests]
  );

  const handleResolveBookingRequest = async (
    req: BookingRequest,
    decision: 'approved' | 'declined'
  ) => {
    setResolvingReqId(req.id);
    const note = (requestNotesMap[req.id] || '').trim().slice(0, 500);
    try {
      await apiUpdateDoc('bookingRequests', req.id, {
        status: decision,
        staffNotes:
          note ||
          (decision === 'approved'
            ? `Approved for booking ${req.bookingRef}.`
            : `Declined by reservations desk.`),
        resolvedByUid: userUid,
      });
      await onRefresh();
      setFeedback(
        `Client ${req.requestType} request for ${req.bookingRef} marked ${decision}.`
      );
      if (decision === 'approved') {
        const target = bookings.find((b) => b.id === req.bookingId);
        if (target) {
          openEdit(target);
          setForm((prev) => ({
            ...prev,
            status: req.requestType === 'cancellation' ? 'Cancelled' : 'Amended',
            amendmentSummary: `${req.requestType.toUpperCase()} (Client Request): ${req.message}`.slice(0, 200),
          }));
        }
      }
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Unable to update client request.');
    } finally {
      setResolvingReqId(null);
    }
  };

  const today = new Date().toISOString().slice(0, 10);
  const next7Days = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;

      if (dateOpsFilter === 'check_ins') {
        if (!(b.startDate >= today && b.startDate <= next7Days)) return false;
      } else if (dateOpsFilter === 'check_outs') {
        if (!(b.endDate >= today && b.endDate <= next7Days)) return false;
      } else if (dateOpsFilter === 'active_trips') {
        if (!(b.startDate <= today && b.endDate >= today && b.status !== 'Cancelled')) return false;
      } else if (dateOpsFilter === 'payment_due') {
        const hasOpenInv = invoices.some(
          (i) => i.bookingId === b.id && i.status !== 'paid' && i.status !== 'cancelled'
        );
        if (!b.balanceDueDate && !hasOpenInv) return false;
      } else if (dateOpsFilter === 'pending_confirmations') {
        const hasPendingVch = vouchers.some(
          (v) =>
            v.bookingId === b.id &&
            (v.requestStatus === 'WAITLISTED' || v.requestStatus === 'PENDING')
        );
        if (!hasPendingVch) return false;
      }

      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return (
        b.bookingRef.toLowerCase().includes(q) ||
        b.favourOf.toLowerCase().includes(q) ||
        b.clientName.toLowerCase().includes(q) ||
        (b.dispatch?.driverName || '').toLowerCase().includes(q) ||
        (b.dispatch?.vehicleReg || '').toLowerCase().includes(q)
      );
    });
  }, [bookings, statusFilter, dateOpsFilter, searchTerm, today, next7Days, invoices, vouchers]);

  const calendarDays = useMemo(() => {
    const [yStr, mStr] = calendarMonth.split('-');
    const year = Number(yStr) || 2026;
    const month = (Number(mStr) || 12) - 1;
    const firstDay = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const startOffset = firstDay.getDay();
    const cells: Array<{ dateStr: string; dayNum: number | null }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ dateStr: `empty-${i}`, dayNum: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dd = String(d).padStart(2, '0');
      const mm = String(month + 1).padStart(2, '0');
      cells.push({ dateStr: `${year}-${mm}-${dd}`, dayNum: d });
    }
    return cells;
  }, [calendarMonth]);

  const waitlistedVouchersCount = useMemo(
    () => vouchers.filter((v) => v.requestStatus === 'WAITLISTED' || v.requestStatus === 'PENDING').length,
    [vouchers]
  );

  const upcomingArrivalsCount = useMemo(
    () => bookings.filter((b) => b.status === 'Confirmed' && b.startDate >= today).length,
    [bookings, today]
  );

  const unassignedDispatchCount = useMemo(
    () =>
      bookings.filter(
        (b) =>
          b.status !== 'Cancelled' &&
          b.status !== 'Completed' &&
          (!b.dispatch || b.dispatch.dispatchStatus === 'Unassigned')
      ).length,
    [bookings]
  );

  const activeMarginEcon = marginBooking ? computeBookingEconomics.get(marginBooking.id) : null;

  return (
    <div className="space-y-6">
      {/* Quick Date & Dispatch Operations Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Total Booking Files</div>
          <div className="text-2xl font-bold font-mono-nums text-slate-900 mt-1">{bookings.length}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Upcoming Confirmed Arrivals</div>
          <div className="text-2xl font-bold font-mono-nums text-emerald-800 mt-1">{upcomingArrivalsCount}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Pending / Waitlisted Vouchers</div>
          <div className="text-2xl font-bold font-mono-nums text-amber-700 mt-1">{waitlistedVouchersCount}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-medium text-slate-500">Unassigned Vehicle Dispatch</div>
          <div className="text-2xl font-bold font-mono-nums text-slate-900 mt-1">{unassignedDispatchCount}</div>
        </div>
      </div>

      {/* Client Portal Amendment / Cancellation Requests Queue */}
      {pendingBookingRequests.length > 0 && (
        <div className="bg-amber-50/60 border border-amber-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-amber-200 flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-amber-950">
                Client Portal Change Requests ({pendingBookingRequests.length} Pending Staff Approval)
              </h3>
              <p className="text-xs text-amber-900/80 mt-0.5">
                Requests submitted by clients from the read-only portal await staff approval before modifying booking files.
              </p>
            </div>
          </div>
          <div className="divide-y divide-amber-200/70 bg-white">
            {pendingBookingRequests.map((req) => (
              <div key={req.id} className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono-nums font-bold text-slate-900">{req.bookingRef}</span>
                    <span className="text-slate-400">·</span>
                    <span className="font-semibold text-slate-800">{req.clientName}</span>
                    <span className="text-slate-400">·</span>
                    <span className={`font-semibold uppercase ${req.requestType === 'cancellation' ? 'text-rose-700' : 'text-amber-800'}`}>
                      {req.requestType}
                    </span>
                    {req.preferredDates && (
                      <>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono-nums text-slate-600">Requested: {req.preferredDates}</span>
                      </>
                    )}
                  </div>
                  <p className="text-xs text-slate-700">{req.message}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <input
                    type="text"
                    value={requestNotesMap[req.id] || ''}
                    onChange={(e) =>
                      setRequestNotesMap((prev) => ({ ...prev, [req.id]: e.target.value }))
                    }
                    placeholder="Optional staff response note..."
                    className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md w-56"
                  />
                  <button
                    type="button"
                    disabled={resolvingReqId === req.id}
                    onClick={() => void handleResolveBookingRequest(req, 'approved')}
                    className="px-3 py-1.5 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
                  >
                    Approve &amp; Edit
                  </button>
                  <button
                    type="button"
                    disabled={resolvingReqId === req.id}
                    onClick={() => void handleResolveBookingRequest(req, 'declined')}
                    className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 bg-white rounded-md hover:bg-slate-50 disabled:opacity-50"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Container */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search ref, guest, driver, reg..."
                  className="pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-md w-60"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
                {(['all', 'Confirmed', 'Inquiry', 'Amended', 'Completed', 'Cancelled'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      statusFilter === st ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap ${
                    viewMode === 'table' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  Operations List
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('calendar')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap ${
                    viewMode === 'calendar' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" />
                  Date Calendar
                </button>
              </div>
              <button
                type="button"
                disabled={docQuotaReached}
                onClick={openCreate}
                title={docQuotaReached ? `Monthly limit (${tenant.monthlyDocLimit}) reached` : 'New Booking'}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                {docQuotaReached ? 'Doc Quota Reached' : 'New Booking'}
              </button>
            </div>
          </div>

          {/* Unified Date & Operations Filter Bar */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-[11px] font-medium text-slate-500">Operations View:</span>
            {(
              [
                { id: 'all', label: 'All Files' },
                { id: 'check_ins', label: 'Check-Ins (Next 7d)' },
                { id: 'check_outs', label: 'Check-Outs (Next 7d)' },
                { id: 'active_trips', label: 'Active Trips Today' },
                { id: 'pending_confirmations', label: 'Pending Confirmations' },
                { id: 'payment_due', label: 'Balance Due Dates' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setDateOpsFilter(f.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                  dateOpsFilter === f.id
                    ? 'border-emerald-800 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {feedback && (
          <div
            className={`px-5 py-2.5 border-b text-xs font-medium ${
              feedbackIsError
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            {feedback}
          </div>
        )}

        {viewMode === 'table' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-slate-50/70 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="text-left py-2.5 px-4">Booking Ref</th>
                  <th className="text-left py-2.5 px-4">In Favour Of / Pax</th>
                  <th className="text-left py-2.5 px-4">Check-In / Out</th>
                  <th className="text-left py-2.5 px-4">Vehicle &amp; Driver Dispatch</th>
                  <th className="text-right py-2.5 px-4">Trip Margin ({tenant.currency})</th>
                  <th className="text-left py-2.5 px-4">Status</th>
                  <th className="text-right py-2.5 px-4">Workflows</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBookings.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                      No booking files match your filter. Click &ldquo;New Booking&rdquo; to open a tour file.
                    </td>
                  </tr>
                ) : (
                  filteredBookings.map((b) => {
                    const nights = calculateNights(b.startDate, b.endDate);
                    const econ = computeBookingEconomics.get(b.id);
                    const disp = b.dispatch;
                    return (
                      <tr
                        key={b.id}
                        onClick={() => openEdit(b)}
                        className="hover:bg-slate-50 cursor-pointer transition-colors"
                      >
                        <td className="py-2.5 px-4 font-mono-nums font-medium text-slate-900 whitespace-nowrap">
                          {b.bookingRef}
                          <div className="text-[11px] text-slate-400">
                            {b.clientName} · {b.branchCode}
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{b.favourOf}</div>
                          <div className="text-xs text-slate-500">
                            {b.adults} Ad{b.children > 0 ? `, ${b.children} Ch` : ''} · Due {b.balanceDueDate || '-'}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 font-mono-nums text-xs text-slate-700 whitespace-nowrap">
                          {b.startDate} → {b.endDate}
                          <div className="text-slate-400">{nights} Nights</div>
                        </td>
                        <td className="py-2.5 px-4 text-xs">
                          {!dispatchEnabled ? (
                            <span className="text-slate-400">Upgrade for Dispatch</span>
                          ) : disp && (disp.driverName || disp.vehicleReg) ? (
                            <div>
                              <div className="font-medium text-slate-800">
                                {disp.driverName || 'Driver TBD'}{' '}
                                <span className="font-mono-nums text-slate-500">{disp.vehicleReg}</span>
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {disp.dispatchStatus}
                                {disp.pickupTime ? ` · Pickup ${disp.pickupTime}` : ''}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400">Unassigned</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-nums whitespace-nowrap">
                          {econ && (econ.billedBase > 0 || econ.totalCostBase > 0) ? (
                            <div>
                              <div
                                className={`text-xs font-semibold ${
                                  econ.marginBase >= 0 ? 'text-emerald-800' : 'text-rose-700'
                                }`}
                              >
                                {formatMoney(econ.marginBase, tenant.currency)} ({econ.marginPct}%)
                              </div>
                              <div className="text-[11px] text-slate-400">
                                Billed {formatMoney(econ.billedBase, tenant.currency)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                          {b.status === 'Confirmed' || b.status === 'Completed' ? (
                            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-800">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              {b.status}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                              <Clock className="w-3.5 h-3.5 text-amber-600" />
                              {b.status}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setMarginBooking(b)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-800 border border-slate-200 rounded hover:bg-slate-100"
                            >
                              <DollarSign className="w-3 h-3" />
                              Margin
                            </button>
                            <button
                              type="button"
                              onClick={() => onIssueVoucher(b)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded hover:bg-slate-50"
                            >
                              <FileText className="w-3 h-3" />
                              Voucher
                            </button>
                            {onIssueLpo && (
                              <button
                                type="button"
                                onClick={() => onIssueLpo(b)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded hover:bg-slate-50"
                              >
                                <ClipboardList className="w-3 h-3" />
                                LPO
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onIssueInvoice(b)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-emerald-800 border border-emerald-200 rounded hover:bg-emerald-50"
                            >
                              <Receipt className="w-3 h-3" />
                              Invoice
                            </button>
                            {canDelete && (() => {
                              const linked = getBookingLinkedSummary(b);
                              return (
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(b)}
                                  title={
                                    linked.length > 0
                                      ? `Delete blocked: linked to ${linked.join(', ')}`
                                      : 'Delete Booking'
                                  }
                                  className={`p-1.5 rounded ${
                                    linked.length > 0
                                      ? 'text-slate-300 hover:text-amber-700 hover:bg-amber-50'
                                      : 'text-slate-400 hover:text-rose-700 hover:bg-rose-50'
                                  }`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              );
                            })()}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Arrivals, Check-Outs &amp; Balance Due Schedule
              </h3>
              <input
                type="month"
                value={calendarMonth}
                onChange={(e) => setCalendarMonth(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
              />
            </div>
            <div className="grid grid-cols-7 gap-2 text-xs font-medium text-slate-500 text-center">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-2">
              {calendarDays.map((cell) => {
                if (cell.dayNum === null) {
                  return <div key={cell.dateStr} className="min-h-[88px] bg-slate-50/50 rounded-md" />;
                }
                const dayBookings = bookings.filter(
                  (b) => cell.dateStr >= b.startDate && cell.dateStr <= b.endDate
                );
                const dueBookings = bookings.filter((b) => b.balanceDueDate === cell.dateStr);
                return (
                  <div
                    key={cell.dateStr}
                    className="min-h-[88px] border border-slate-200 rounded-md p-1.5 bg-white space-y-1"
                  >
                    <div className="text-[11px] font-mono-nums font-semibold text-slate-500">
                      {cell.dayNum}
                    </div>
                    {dayBookings.slice(0, 2).map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => openEdit(b)}
                        className="w-full text-left px-1.5 py-0.5 text-[10px] font-medium bg-emerald-50 text-emerald-900 rounded truncate hover:bg-emerald-100"
                      >
                        {b.startDate === cell.dateStr
                          ? 'IN: '
                          : b.endDate === cell.dateStr
                          ? 'OUT: '
                          : ''}
                        {b.favourOf}
                      </button>
                    ))}
                    {dueBookings.slice(0, 1).map((b) => (
                      <button
                        key={`due-${b.id}`}
                        type="button"
                        onClick={() => setMarginBooking(b)}
                        className="w-full text-left px-1.5 py-0.5 text-[10px] font-medium bg-amber-50 text-amber-900 rounded truncate hover:bg-amber-100"
                      >
                        DUE: {b.bookingRef}
                      </button>
                    ))}
                    {dayBookings.length > 2 && (
                      <div className="text-[10px] text-slate-400">+{dayBookings.length - 2} more</div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Edit / Create Booking + Dispatch Modal */}
      {showForm && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-4 shadow-lg my-8"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                {editingBooking ? `Edit Booking ${form.bookingRef}` : 'Open New Tour Booking File'}
              </h3>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Booking Reference</label>
                <input
                  type="text"
                  required
                  value={form.bookingRef}
                  onChange={(e) => setForm({ ...form, bookingRef: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as BookingStatus })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  <option value="Inquiry">Inquiry</option>
                  <option value="Confirmed">Confirmed</option>
                  <option value="Amended">Amended</option>
                  <option value="Completed">Completed</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Client / Tour Agent</label>
                <select
                  value={form.clientId}
                  onChange={(e) => handleSelectClient(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  <option value="">Custom Client</option>
                  {clientContacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Client Name</label>
                <input
                  type="text"
                  required
                  value={form.clientName}
                  onChange={(e) => setForm({ ...form, clientName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Lead Guest (&ldquo;In Favour Of&rdquo;)</label>
                <input
                  type="text"
                  required
                  value={form.favourOf}
                  onChange={(e) => setForm({ ...form, favourOf: e.target.value })}
                  placeholder="e.g. Mr. & Mrs. Sterling"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Adults</label>
                  <input
                    type="number"
                    min={0}
                    value={form.adults}
                    onChange={(e) => setForm({ ...form, adults: Number(e.target.value) || 0 })}
                    className="w-full px-2.5 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Children</label>
                  <input
                    type="number"
                    min={0}
                    value={form.children}
                    onChange={(e) => setForm({ ...form, children: Number(e.target.value) || 0 })}
                    className="w-full px-2.5 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Travel Start</label>
                <input
                  type="date"
                  required
                  value={form.startDate}
                  onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                  className="w-full px-2.5 py-2 text-xs font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Travel End</label>
                <input
                  type="date"
                  required
                  value={form.endDate}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                  className="w-full px-2.5 py-2 text-xs font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Balance Due</label>
                <input
                  type="date"
                  value={form.balanceDueDate}
                  onChange={(e) => setForm({ ...form, balanceDueDate: e.target.value })}
                  className="w-full px-2.5 py-2 text-xs font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
            </div>

            {/* Vehicle & Driver Dispatch Section */}
            {!dispatchEnabled ? (
              <div className="bg-stone-50 border border-slate-200 rounded-lg p-3.5 text-xs text-slate-600">
                <span className="font-semibold text-slate-800">Fleet &amp; Driver Dispatch</span> is not included in your{' '}
                {tenant.packageName} package. Upgrade in Settings &amp; Plans to assign vehicles and driver-guides.
              </div>
            ) : (
              <div className="bg-stone-50 border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Car className="w-3.5 h-3.5 text-emerald-700" />
                  Vehicle, Driver &amp; Transfer Dispatch
                </span>
                <select
                  value={form.dispatch.dispatchStatus}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      dispatch: { ...form.dispatch, dispatchStatus: e.target.value as DispatchStatus },
                    })
                  }
                  className="px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                >
                  <option value="Unassigned">Unassigned</option>
                  <option value="Assigned">Assigned</option>
                  <option value="En Route">En Route</option>
                  <option value="Completed">Completed</option>
                </select>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Driver-Guide Name</label>
                  <input
                    type="text"
                    value={form.dispatch.driverName}
                    onChange={(e) =>
                      setForm({ ...form, dispatch: { ...form.dispatch, driverName: e.target.value } })
                    }
                    placeholder="e.g. Samuel Karanja"
                    className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Driver Phone</label>
                  <input
                    type="text"
                    value={form.dispatch.driverPhone}
                    onChange={(e) =>
                      setForm({ ...form, dispatch: { ...form.dispatch, driverPhone: e.target.value } })
                    }
                    placeholder="+2547..."
                    className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Vehicle Reg</label>
                  <input
                    type="text"
                    value={form.dispatch.vehicleReg}
                    onChange={(e) =>
                      setForm({ ...form, dispatch: { ...form.dispatch, vehicleReg: e.target.value } })
                    }
                    placeholder="KDK 412M"
                    className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Vehicle Type</label>
                  <input
                    type="text"
                    value={form.dispatch.vehicleType}
                    onChange={(e) =>
                      setForm({ ...form, dispatch: { ...form.dispatch, vehicleType: e.target.value } })
                    }
                    className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Pickup Time</label>
                  <input
                    type="text"
                    value={form.dispatch.pickupTime}
                    onChange={(e) =>
                      setForm({ ...form, dispatch: { ...form.dispatch, pickupTime: e.target.value } })
                    }
                    placeholder="07:30 EAT"
                    className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Drop-Off Time</label>
                  <input
                    type="text"
                    value={form.dispatch.dropoffTime}
                    onChange={(e) =>
                      setForm({ ...form, dispatch: { ...form.dispatch, dropoffTime: e.target.value } })
                    }
                    placeholder="16:00 EAT"
                    className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Pickup / Airport</label>
                  <input
                    type="text"
                    value={form.dispatch.pickupLocation}
                    onChange={(e) =>
                      setForm({ ...form, dispatch: { ...form.dispatch, pickupLocation: e.target.value } })
                    }
                    placeholder="JKIA / Hotel Lobby"
                    className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded bg-white"
                  />
                </div>
              </div>
            </div>
            )}

            {editingBooking && (form.status === 'Amended' || form.status === 'Cancelled' || editingBooking.amendmentHistory?.length) && (
              <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-4 space-y-2.5">
                <div className="text-xs font-semibold text-amber-950">
                  Amendment / Cancellation Terms &amp; Audit History
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-1">
                    <label className="block text-[11px] text-slate-700 mb-1">
                      Cancel/Amend Fee ({tenant.currency})
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.cancellationFee}
                      onChange={(e) => setForm({ ...form, cancellationFee: Number(e.target.value) || 0 })}
                      className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                    />
                  </div>
                  <div className="col-span-1">
                    <label className="block text-[11px] text-slate-700 mb-1">
                      Client Refund ({tenant.currency})
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.refundAmount}
                      onChange={(e) => setForm({ ...form, refundAmount: Number(e.target.value) || 0 })}
                      className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                    />
                  </div>
                  <div className="col-span-1">
                    <label className="block text-[11px] text-slate-700 mb-1">Amendment Note</label>
                    <input
                      type="text"
                      value={form.amendmentSummary}
                      onChange={(e) => setForm({ ...form, amendmentSummary: e.target.value })}
                      placeholder="Reason for change"
                      className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded bg-white"
                    />
                  </div>
                </div>
                {editingBooking.amendmentHistory && editingBooking.amendmentHistory.length > 0 && (
                  <div className="space-y-1 pt-1">
                    {editingBooking.amendmentHistory.map((h, i) => (
                      <div key={i} className="text-[11px] text-amber-900 font-mono-nums">
                        {h.date}: {h.summary} ({h.oldDates} → {h.newDates})
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Operational Notes</label>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Flight times, park gate permits, dietary notes..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Booking'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Booking Costing & Trip Margin Engine Modal */}
      {marginBooking && activeMarginEcon && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full p-6 space-y-5 shadow-xl my-8">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Trip Margin &amp; Costing Engine — {marginBooking.bookingRef}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {marginBooking.favourOf} · {marginBooking.clientName} · {marginBooking.startDate} to{' '}
                  {marginBooking.endDate} (Base Currency: {tenant.currency})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMarginBooking(null)}
                className="text-xs font-medium text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            {/* 4-Box Profitability Summary */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="bg-stone-50 border border-slate-200 rounded-lg p-3.5">
                <div className="text-[11px] font-medium text-slate-500">Total Client Billed</div>
                <div className="text-lg font-bold font-mono-nums text-slate-950 mt-1">
                  {formatMoney(activeMarginEcon.billedBase, tenant.currency)}
                </div>
                <div className="text-[11px] font-mono-nums text-emerald-700">
                  Paid: {formatMoney(activeMarginEcon.collectedBase, tenant.currency)}
                </div>
              </div>
              <div className="bg-stone-50 border border-slate-200 rounded-lg p-3.5">
                <div className="text-[11px] font-medium text-slate-500">Supplier &amp; Direct Costs</div>
                <div className="text-lg font-bold font-mono-nums text-slate-900 mt-1">
                  {formatMoney(activeMarginEcon.totalCostBase, tenant.currency)}
                </div>
                <div className="text-[11px] font-mono-nums text-slate-500">
                  Vouchers {formatMoney(activeMarginEcon.voucherCostsBase, tenant.currency)} · Exp{' '}
                  {formatMoney(activeMarginEcon.directExpensesBase, tenant.currency)}
                </div>
              </div>
              <div className="bg-stone-50 border border-slate-200 rounded-lg p-3.5">
                <div className="text-[11px] font-medium text-slate-500">Adjustments / Refunds</div>
                <div className="text-lg font-bold font-mono-nums text-slate-900 mt-1">
                  {formatMoney(activeMarginEcon.adjustmentsNetBase, tenant.currency)}
                </div>
                <div className="text-[11px] text-slate-500">
                  {activeMarginEcon.linkedAdjustments.length} ledger adjustments
                </div>
              </div>
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-3.5">
                <div className="text-[11px] font-medium text-emerald-900">Gross Trip Margin</div>
                <div
                  className={`text-lg font-bold font-mono-nums mt-1 ${
                    activeMarginEcon.marginBase >= 0 ? 'text-emerald-900' : 'text-rose-700'
                  }`}
                >
                  {formatMoney(activeMarginEcon.marginBase, tenant.currency)}
                </div>
                <div className="text-[11px] font-mono-nums font-semibold text-emerald-800">
                  {activeMarginEcon.marginPct}% margin
                </div>
              </div>
            </div>

            {/* Linked Invoices, Vouchers & Payments Quick Audit */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="border border-slate-200 rounded-lg p-4 space-y-2">
                <div className="font-semibold text-slate-900">Linked Client Invoices &amp; Receipts</div>
                {activeMarginEcon.linkedInvoices.length === 0 ? (
                  <p className="text-slate-500">No invoices linked to this booking file yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {activeMarginEcon.linkedInvoices.map((inv) => {
                      const invPays = payments.filter((p) => p.invoiceId === inv.id);
                      return (
                        <div key={inv.id} className="flex items-center justify-between py-1 border-b border-slate-100">
                          <div>
                            <span className="font-mono-nums font-semibold text-slate-900">{inv.invoiceNo}</span>
                            <span className="text-slate-500 ml-2">({inv.invoiceType})</span>
                            {invPays.length > 0 && (
                              <div className="text-[11px] text-emerald-700">
                                {invPays.length} payment(s) received
                              </div>
                            )}
                          </div>
                          <div className="text-right font-mono-nums">
                            <div className="font-medium text-slate-900">
                              {formatMoney(inv.totalDue, inv.currency)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Paid {formatMoney(inv.paidAmount, inv.currency)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="border border-slate-200 rounded-lg p-4 space-y-2">
                <div className="font-semibold text-slate-900">Linked Hotel / Supplier Vouchers</div>
                {activeMarginEcon.linkedVouchers.length === 0 ? (
                  <p className="text-slate-500">No supplier vouchers linked to this booking yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {activeMarginEcon.linkedVouchers.map((v) => (
                      <div key={v.id} className="flex items-center justify-between py-1 border-b border-slate-100">
                        <div>
                          <span className="font-mono-nums font-semibold text-slate-900">#{v.voucherNo}</span>
                          <span className="text-slate-600 ml-2">{v.toRecipient.split('\n')[0]}</span>
                          <div className="text-[11px] text-slate-500">
                            {v.requestStatus}
                            {v.confirmationRef ? ` · Ref: ${v.confirmationRef}` : ''}
                          </div>
                        </div>
                        <div className="text-right font-mono-nums font-medium text-slate-900">
                          {v.supplierCost
                            ? formatMoney(v.supplierCost, v.supplierCurrency || tenant.currency)
                            : 'Cost not set'}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Direct Trip Expenses Table & Form */}
            <div className="border border-slate-200 rounded-lg p-4 space-y-4">
              <div className="text-xs font-semibold text-slate-900">
                Direct Trip Expenses (Transport, Park Fees, Guides, Flights, Misc)
              </div>

              {activeMarginEcon.linkedExpenses.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                        <th className="text-left py-2 px-2">Date</th>
                        <th className="text-left py-2 px-2">Category</th>
                        <th className="text-left py-2 px-2">Description / Supplier</th>
                        <th className="text-right py-2 px-2">Amount</th>
                        <th className="text-left py-2 px-2">Status</th>
                        <th className="text-right py-2 px-2">Remove</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeMarginEcon.linkedExpenses.map((exp) => (
                        <tr key={exp.id}>
                          <td className="py-2 px-2 font-mono-nums text-slate-600">{exp.expenseDate}</td>
                          <td className="py-2 px-2 text-slate-800 font-medium">{exp.category}</td>
                          <td className="py-2 px-2 text-slate-700">
                            {exp.description}
                            {exp.supplierName ? ` · ${exp.supplierName}` : ''}
                          </td>
                          <td className="py-2 px-2 text-right font-mono-nums font-medium text-slate-900">
                            {formatMoney(exp.amount, exp.currency)}
                          </td>
                          <td className="py-2 px-2">
                            <button
                              type="button"
                              onClick={() => void handleToggleExpensePaid(exp)}
                              className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                                exp.paymentStatus === 'paid'
                                  ? 'bg-emerald-50 text-emerald-800'
                                  : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              {exp.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}
                            </button>
                          </td>
                          <td className="py-2 px-2 text-right">
                            <button
                              type="button"
                              onClick={() => void handleDeleteExpense(exp)}
                              className="p-1 text-slate-400 hover:text-rose-700"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <form onSubmit={handleAddTripExpense} className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Category</label>
                  <select
                    value={expForm.category}
                    onChange={(e) => setExpForm({ ...expForm, category: e.target.value as TripExpenseCategory })}
                    className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded bg-white"
                  >
                    <option value="Transport / Fuel">Transport / Fuel</option>
                    <option value="Park Fees">Park Fees</option>
                    <option value="Guide / Driver">Guide / Driver</option>
                    <option value="Flights / Transfers">Flights / Transfers</option>
                    <option value="Accommodation">Accommodation</option>
                    <option value="Misc">Misc</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Supplier (Optional)</label>
                  <select
                    value={expForm.supplierId}
                    onChange={(e) => {
                      const sup = supplierContacts.find((s) => s.id === e.target.value);
                      setExpForm({
                        ...expForm,
                        supplierId: sup?.id || '',
                        supplierName: sup?.name || '',
                      });
                    }}
                    className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded bg-white"
                  >
                    <option value="">Direct / Cash</option>
                    {supplierContacts.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">Description</label>
                  <input
                    type="text"
                    required
                    value={expForm.description}
                    onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
                    placeholder="e.g. KWS Maasai Mara Gate Fees (4 Pax)"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Amount ({expForm.currency})
                  </label>
                  <div className="flex gap-1">
                    <select
                      value={expForm.currency}
                      onChange={(e) => {
                        const nextCur = e.target.value as CurrencyCode;
                        setExpForm((prev) => {
                          if (prev.currency === nextCur) return prev;
                          return {
                            ...prev,
                            currency: nextCur,
                            fxRateToBase: getDefaultFxRate(nextCur, tenant.currency),
                            amount: convertCurrencyAmount(prev.amount, prev.currency, nextCur),
                          };
                        });
                      }}
                      className="px-1.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                    >
                      <option value="USD">USD</option>
                      <option value="KES">KES</option>
                      <option value="EUR">EUR</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      required
                      value={expForm.amount || ''}
                      onChange={(e) => setExpForm({ ...expForm, amount: Number(e.target.value) || 0 })}
                      className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded"
                    />
                  </div>
                </div>
                <div>
                  <button
                    type="submit"
                    disabled={savingExpense}
                    className="w-full py-1.5 px-3 text-xs font-medium bg-emerald-800 text-white rounded hover:bg-emerald-900 disabled:opacity-50 whitespace-nowrap"
                  >
                    {savingExpense ? 'Adding...' : '+ Add Expense'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
