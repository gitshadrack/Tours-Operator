import React, { useMemo, useState } from 'react';
import { Building2, FileSpreadsheet, Plus, Search, Trash2, Users } from 'lucide-react';
import { apiCreateDoc, apiDeleteDoc, apiUpdateDoc } from '../api/client';
import {
  Booking,
  Contact,
  ContactType,
  convertCurrencyAmount,
  CurrencyCode,
  formatMoney,
  generateSafeId,
  Invoice,
  LedgerAdjustment,
  LocalPurchaseOrder,
  MealPlan,
  Payment,
  SupplierBillingMode,
  SupplierRates,
  Tenant,
  TripExpense,
  Voucher,
} from '../types';

interface ContactsWorkspaceProps {
  tenant: Tenant;
  userUid: string;
  contacts: Contact[];
  bookings?: Booking[];
  lpos?: LocalPurchaseOrder[];
  invoices: Invoice[];
  payments: Payment[];
  vouchers?: Voucher[];
  tripExpenses?: TripExpense[];
  adjustments?: LedgerAdjustment[];
  canDelete: boolean;
  onViewStatement: (contact: Contact) => void;
  onRefresh: () => Promise<void>;
}

const DEFAULT_SUPPLIER_RATES: SupplierRates = {
  singleRate: 0,
  twinRate: 0,
  doubleRate: 0,
  tripleRate: 0,
  defaultMealPlan: 'FB',
  defaultBillingMode: 'charge_company',
  paymentTermsDays: 14,
};

export const ContactsWorkspace: React.FC<ContactsWorkspaceProps> = ({
  tenant,
  userUid,
  contacts,
  bookings = [],
  lpos = [],
  invoices,
  payments,
  vouchers = [],
  tripExpenses = [],
  adjustments = [],
  canDelete,
  onViewStatement,
  onRefresh,
}) => {
  const [typeFilter, setTypeFilter] = useState<'all' | ContactType>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [feedbackIsError, setFeedbackIsError] = useState(false);

  const [form, setForm] = useState({
    type: 'client' as ContactType,
    category: 'Tour Agent',
    name: '',
    email: '',
    phone: '',
    address: '',
    taxPin: '',
    currency: tenant.currency as CurrencyCode,
    openingBalance: 0,
    creditLimit: 10000,
    notes: '',
    supplierRates: { ...DEFAULT_SUPPLIER_RATES },
  });

  const openCreate = (defaultType: ContactType) => {
    setEditingId(null);
    setFeedback(null);
    setForm({
      type: defaultType,
      category: defaultType === 'client' ? 'Tour Agent' : 'Hotel / Lodge',
      name: '',
      email: '',
      phone: '',
      address: '',
      taxPin: '',
      currency: tenant.currency,
      openingBalance: 0,
      creditLimit: defaultType === 'client' ? 15000 : 0,
      notes: '',
      supplierRates: { ...DEFAULT_SUPPLIER_RATES },
    });
    setShowForm(true);
  };

  const openEdit = (c: Contact) => {
    setEditingId(c.id);
    setFeedback(null);
    setForm({
      type: c.type,
      category: c.category,
      name: c.name,
      email: c.email,
      phone: c.phone,
      address: c.address,
      taxPin: c.taxPin,
      currency: c.currency,
      openingBalance: c.openingBalance,
      creditLimit: c.creditLimit,
      notes: c.notes,
      supplierRates: c.supplierRates ? { ...c.supplierRates } : { ...DEFAULT_SUPPLIER_RATES },
    });
    setShowForm(true);
  };

  // Multi-currency balances per contact (never mix USD, KES, EUR into one number)
  const contactBalancesMap = useMemo(() => {
    const map = new Map<string, Partial<Record<CurrencyCode, number>>>();
    for (const c of contacts) {
      const byCur: Partial<Record<CurrencyCode, number>> = {};
      const addBal = (cur: CurrencyCode, delta: number) => {
        byCur[cur] = Number(((byCur[cur] || 0) + delta).toFixed(2));
      };

      if (c.openingBalance !== 0) {
        addBal(c.currency, Number(c.openingBalance) || 0);
      }

      if (c.type === 'client') {
        const clientInvs = invoices.filter(
          (i) =>
            i.status !== 'cancelled' &&
            (i.clientId === c.id || (c.email && i.customerEmail.toLowerCase() === c.email.toLowerCase()))
        );
        for (const inv of clientInvs) {
          addBal(inv.currency, inv.totalDue);
        }

        const clientPays = payments.filter(
          (p) =>
            (c.email && p.customerEmail.toLowerCase() === c.email.toLowerCase()) ||
            clientInvs.some((inv) => inv.id === p.invoiceId)
        );
        for (const p of clientPays) {
          const pCur = p.currency || clientInvs.find((i) => i.id === p.invoiceId)?.currency || c.currency;
          addBal(pCur, -p.amount);
        }

        const clientAdjs = adjustments.filter((a) => a.contactId === c.id);
        for (const a of clientAdjs) {
          if (a.adjustmentType === 'credit_note' || a.adjustmentType === 'refund') {
            addBal(a.currency, -a.amount);
          } else {
            addBal(a.currency, a.amount);
          }
        }
      } else {
        // Supplier payable balances per currency
        const supVouchers = vouchers.filter(
          (v) =>
            v.requestStatus !== 'CANCELLED' &&
            (v.supplierId === c.id || v.toRecipient.toLowerCase().includes(c.name.toLowerCase()))
        );
        for (const v of supVouchers) {
          if (v.supplierCost && v.supplierCost > 0) {
            const vCur = v.supplierCurrency || c.currency;
            addBal(vCur, v.supplierCost - (v.supplierPaidAmount || 0));
          }
        }

        const supExp = tripExpenses.filter((e) => e.supplierId === c.id && e.paymentStatus === 'unpaid');
        for (const e of supExp) {
          addBal(e.currency, e.amount);
        }

        const supAdjs = adjustments.filter((a) => a.contactId === c.id);
        for (const a of supAdjs) {
          if (a.adjustmentType === 'supplier_settlement' || a.adjustmentType === 'credit_note') {
            addBal(a.currency, -a.amount);
          } else {
            addBal(a.currency, a.amount);
          }
        }
      }

      if (byCur[c.currency] === undefined) {
        byCur[c.currency] = 0;
      }
      map.set(c.id, byCur);
    }
    return map;
  }, [contacts, invoices, payments, vouchers, tripExpenses, adjustments]);

  const filtered = useMemo(() => {
    return contacts.filter((c) => {
      if (typeFilter !== 'all' && c.type !== typeFilter) return false;
      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
      );
    });
  }, [contacts, typeFilter, searchTerm]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    setFeedback(null);

    const isNew = !editingId;
    const docId = editingId || generateSafeId(form.type === 'client' ? 'cli' : 'sup');

    const basePayload: Record<string, unknown> = {
      id: docId,
      tenantId: tenant.id,
      type: form.type,
      category: form.category.trim().slice(0, 60) || 'General',
      name: form.name.trim().slice(0, 160),
      email: form.email.trim().toLowerCase().slice(0, 160),
      phone: form.phone.trim().slice(0, 80),
      address: form.address.trim().slice(0, 400),
      taxPin: form.taxPin.trim().slice(0, 60),
      currency: form.currency,
      openingBalance: Number(form.openingBalance) || 0,
      creditLimit: Math.max(0, Number(form.creditLimit) || 0),
      notes: form.notes.trim().slice(0, 600),
      createdBy: userUid,
    };

    if (form.type === 'supplier') {
      basePayload.supplierRates = {
        singleRate: Math.max(0, Number(form.supplierRates.singleRate) || 0),
        twinRate: Math.max(0, Number(form.supplierRates.twinRate) || 0),
        doubleRate: Math.max(0, Number(form.supplierRates.doubleRate) || 0),
        tripleRate: Math.max(0, Number(form.supplierRates.tripleRate) || 0),
        defaultMealPlan: form.supplierRates.defaultMealPlan,
        defaultBillingMode: form.supplierRates.defaultBillingMode,
        paymentTermsDays: Math.max(0, Number(form.supplierRates.paymentTermsDays) || 0),
      };
    }

    try {
      if (isNew) {
        await apiCreateDoc('contacts', basePayload);
      } else {
        const { tenantId: _t, createdBy: _c, id: _id, ...updateFields } = basePayload;
        await apiUpdateDoc('contacts', docId, updateFields);
      }
      await onRefresh();
      setShowForm(false);
      setFeedbackIsError(false);
      setFeedback(`${form.name} saved.`);
    } catch (error) {
      setFeedbackIsError(true);
      setFeedback(error instanceof Error ? error.message : 'Unable to save contact.');
    } finally {
      setSaving(false);
    }
  };

  const getContactLinkedSummary = (c: Contact): string[] => {
    const parts: string[] = [];
    const bkCount = bookings.filter((b) => b.clientId === c.id).length;
    if (bkCount) parts.push(`${bkCount} booking${bkCount === 1 ? '' : 's'}`);
    const invCount = invoices.filter((i) => i.clientId === c.id).length;
    if (invCount) parts.push(`${invCount} invoice${invCount === 1 ? '' : 's'}`);
    const vchCount = vouchers.filter((v) => v.supplierId === c.id).length;
    if (vchCount) parts.push(`${vchCount} voucher${vchCount === 1 ? '' : 's'}`);
    const lpoCount = lpos.filter((l) => l.contactId === c.id).length;
    if (lpoCount) parts.push(`${lpoCount} LPO${lpoCount === 1 ? '' : 's'}`);
    const expCount = tripExpenses.filter((ex) => ex.supplierId === c.id).length;
    if (expCount) parts.push(`${expCount} expense${expCount === 1 ? '' : 's'}`);
    const adjCount = adjustments.filter((a) => a.contactId === c.id).length;
    if (adjCount) parts.push(`${adjCount} ledger adjustment${adjCount === 1 ? '' : 's'}`);
    return parts;
  };

  const handleDelete = async (c: Contact) => {
    const linked = getContactLinkedSummary(c);
    if (linked.length > 0) {
      setFeedbackIsError(true);
      setFeedback(`Cannot delete ${c.name}: still linked to ${linked.join(', ')}.`);
      return;
    }
    try {
      await apiDeleteDoc('contacts', c.id);
      await onRefresh();
      setFeedbackIsError(false);
      setFeedback(`Removed ${c.name}.`);
    } catch (error) {
      setFeedbackIsError(true);
      setFeedback(error instanceof Error ? error.message : 'Unable to delete contact.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search clients, lodges, airlines..."
                className="pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-md w-64 focus:outline-none focus:border-emerald-700"
              />
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {(['all', 'client', 'supplier'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`px-3 py-1 text-xs font-medium rounded capitalize transition-colors whitespace-nowrap shrink-0 ${
                    typeFilter === t ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t === 'all' ? 'All Contacts' : t === 'client' ? 'Clients & Agents' : 'Suppliers & Lodges'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openCreate('client')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Client / Agent
            </button>
            <button
              type="button"
              onClick={() => openCreate('supplier')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-800 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Supplier
            </button>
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

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50/70 border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="text-left py-2.5 px-4">Name</th>
                <th className="text-left py-2.5 px-4">Role / Rate Card</th>
                <th className="text-left py-2.5 px-4">Contact</th>
                <th className="text-left py-2.5 px-4">Primary Currency</th>
                <th className="text-right py-2.5 px-4">Opening Bal</th>
                <th className="text-right py-2.5 px-4">Running Balance(s)</th>
                <th className="text-right py-2.5 px-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                    No contacts found. Add tour agents, direct clients, safari lodges, or airlines.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => {
                  const balances = contactBalancesMap.get(c.id) || { [c.currency]: c.openingBalance };
                  const entries = Object.entries(balances).filter(
                    ([cur, val]) => cur === c.currency || Math.abs(val || 0) > 0.005
                  );
                  return (
                    <tr
                      key={c.id}
                      onClick={() => openEdit(c)}
                      className="hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{c.name}</div>
                        {c.taxPin && <div className="text-[11px] font-mono-nums text-slate-400">PIN: {c.taxPin}</div>}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1.5">
                          {c.type === 'client' ? (
                            <Users className="w-3.5 h-3.5 text-emerald-700" />
                          ) : (
                            <Building2 className="w-3.5 h-3.5 text-slate-500" />
                          )}
                          {c.type === 'client' ? 'Client' : 'Supplier'} · {c.category}
                        </span>
                        {c.type === 'supplier' && c.supplierRates && (
                          <div className="text-[11px] font-mono-nums text-slate-400 mt-0.5">
                            {c.supplierRates.defaultMealPlan} ·{' '}
                            {c.supplierRates.defaultBillingMode === 'charge_company' ? 'Charge Agency' : 'Client Direct'}
                            {c.supplierRates.twinRate > 0 ? ` · TWN ${formatMoney(c.supplierRates.twinRate, c.currency)}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">
                        <div>{c.email || '-'}</div>
                        <div className="font-mono-nums text-slate-400">{c.phone}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono-nums text-xs text-slate-700">{c.currency}</td>
                      <td className="py-2.5 px-4 text-right font-mono-nums text-slate-600">
                        {formatMoney(c.openingBalance, c.currency)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-nums font-semibold text-slate-900">
                        <div className="space-y-0.5">
                          {entries.map(([cur, val]) => (
                            <div key={cur}>{formatMoney(val || 0, cur as CurrencyCode)}</div>
                          ))}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-2">
                          {tenant.enabledModules?.statements !== false && (
                            <button
                              type="button"
                              onClick={() => onViewStatement(c)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-50 rounded whitespace-nowrap"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5" />
                              Statement
                            </button>
                          )}
                          {canDelete && (() => {
                            const linked = getContactLinkedSummary(c);
                            return (
                              <button
                                type="button"
                                onClick={() => void handleDelete(c)}
                                title={
                                  linked.length > 0
                                    ? `Delete blocked: linked to ${linked.join(', ')}`
                                    : 'Delete Contact'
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
      </div>

      {/* Modal Form */}
      {showForm && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-xl max-w-xl w-full p-6 space-y-4 shadow-lg my-8"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                {editingId ? `Edit ${form.name}` : `New ${form.type === 'client' ? 'Client / Tour Agent' : 'Supplier / Lodge'}`}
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
                <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
                <select
                  value={form.type}
                  onChange={(e) => setForm({ ...form, type: e.target.value as ContactType })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  <option value="client">Client / Tour Agent</option>
                  <option value="supplier">Supplier (Hotel / Camp / Transport)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  {form.type === 'client' ? (
                    <>
                      <option value="Tour Agent">Tour Agent</option>
                      <option value="Corporate">Corporate</option>
                      <option value="Direct Guest">Direct Guest</option>
                    </>
                  ) : (
                    <>
                      <option value="Hotel / Lodge">Hotel / Lodge</option>
                      <option value="Safari Camp">Safari Camp</option>
                      <option value="Airline">Airline</option>
                      <option value="Transport / Park">Transport / Park</option>
                    </>
                  )}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Business / Contact Name</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                <input
                  type="text"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Primary Currency</label>
                <select
                  value={form.currency}
                  onChange={(e) => {
                    const nextCur = e.target.value as CurrencyCode;
                    setForm((prev) => {
                      if (prev.currency === nextCur) return prev;
                      const prevCur = prev.currency;
                      return {
                        ...prev,
                        currency: nextCur,
                        openingBalance: convertCurrencyAmount(prev.openingBalance, prevCur, nextCur),
                        creditLimit: convertCurrencyAmount(prev.creditLimit, prevCur, nextCur),
                        supplierRates: {
                          ...prev.supplierRates,
                          singleRate: convertCurrencyAmount(prev.supplierRates.singleRate, prevCur, nextCur),
                          twinRate: convertCurrencyAmount(prev.supplierRates.twinRate, prevCur, nextCur),
                          doubleRate: convertCurrencyAmount(prev.supplierRates.doubleRate, prevCur, nextCur),
                          tripleRate: convertCurrencyAmount(prev.supplierRates.tripleRate, prevCur, nextCur),
                        },
                      };
                    });
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  <option value="USD">USD</option>
                  <option value="KES">KES</option>
                  <option value="EUR">EUR</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Opening Balance</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.openingBalance}
                  onChange={(e) => setForm({ ...form, openingBalance: Number(e.target.value) || 0 })}
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Credit Limit</label>
                <input
                  type="number"
                  min={0}
                  step="100"
                  value={form.creditLimit}
                  onChange={(e) => setForm({ ...form, creditLimit: Number(e.target.value) || 0 })}
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tax / KRA PIN</label>
                <input
                  type="text"
                  value={form.taxPin}
                  onChange={(e) => setForm({ ...form, taxPin: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Billing Address</label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
            </div>

            {form.type === 'supplier' && (
              <div className="bg-stone-50 border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="text-xs font-semibold text-slate-800">
                  Supplier Default Rate Card & Billing Terms ({form.currency} / Night or Service)
                </div>
                <div className="grid grid-cols-4 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Single (SGL)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.supplierRates.singleRate}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          supplierRates: { ...form.supplierRates, singleRate: Number(e.target.value) || 0 },
                        })
                      }
                      className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Twin (TWN)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.supplierRates.twinRate}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          supplierRates: { ...form.supplierRates, twinRate: Number(e.target.value) || 0 },
                        })
                      }
                      className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Double (DBL)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.supplierRates.doubleRate}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          supplierRates: { ...form.supplierRates, doubleRate: Number(e.target.value) || 0 },
                        })
                      }
                      className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Triple (TRP)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={form.supplierRates.tripleRate}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          supplierRates: { ...form.supplierRates, tripleRate: Number(e.target.value) || 0 },
                        })
                      }
                      className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Default Meal Plan</label>
                    <select
                      value={form.supplierRates.defaultMealPlan}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          supplierRates: { ...form.supplierRates, defaultMealPlan: e.target.value as MealPlan },
                        })
                      }
                      className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded bg-white"
                    >
                      <option value="BB">BB</option>
                      <option value="HB">HB</option>
                      <option value="FB">FB</option>
                      <option value="AI">AI</option>
                      <option value="NONE">NONE</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Default Billing Mode</label>
                    <select
                      value={form.supplierRates.defaultBillingMode}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          supplierRates: {
                            ...form.supplierRates,
                            defaultBillingMode: e.target.value as SupplierBillingMode,
                          },
                        })
                      }
                      className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded bg-white"
                    >
                      <option value="charge_company">Charge Company</option>
                      <option value="client_direct">Client Direct</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Terms (Days)</label>
                    <input
                      type="number"
                      min={0}
                      value={form.supplierRates.paymentTermsDays}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          supplierRates: {
                            ...form.supplierRates,
                            paymentTermsDays: Math.max(0, Number(e.target.value) || 0),
                          },
                        })
                      }
                      className="w-full px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded bg-white"
                    />
                  </div>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Contact'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
