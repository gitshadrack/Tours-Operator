import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  CreditCard,
  History,
  ImagePlus,
  RefreshCw,
  Shield,
  Smartphone,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import {
  apiFetchAuditLogs,
  apiRenewSubscription,
  apiUpdateTenant,
  SubscriptionStateInfo,
} from '../api/client';
import {
  AuditLogEntry,
  BusinessUnit,
  CurrencyCode,
  deriveCompanyInitials,
  DocumentNumberingPreferences,
  ErpUser,
  formatDocumentNumber,
  formatMoney,
  getEffectiveDocumentNumbering,
  InitialsPlacement,
  MAX_LOGO_DATA_URL_LENGTH,
  PackageModules,
  PlatformSettings,
  ROLE_LABELS,
  sanitizeLogoUrl,
  SubscriptionPackage,
  SubscriptionTransaction,
  Tenant,
} from '../types';
import { getTenantLogoPath } from '../utils/pdfExport';
import { WorkspaceAppearancePanel } from './WorkspaceAppearancePanel';

interface SubscriptionAndAgencyViewProps {
  tenant: Tenant;
  users: ErpUser[];
  monthlyDocsUsed: number;
  subscriptionState?: SubscriptionStateInfo | null;
  availablePackages?: SubscriptionPackage[];
  platformSettings?: PlatformSettings | null;
  myTransactions?: SubscriptionTransaction[];
  onOpenUsersManagement: () => void;
  onRefresh: () => Promise<void>;
}

const MODULE_LABELS: Array<{ key: keyof PackageModules; label: string }> = [
  { key: 'vouchers', label: 'Hotel Vouchers' },
  { key: 'advanceInvoices', label: 'Advance & Tax Invoices' },
  { key: 'statements', label: 'Customer & Supplier Statements' },
  { key: 'clientPortal', label: 'Client Portal' },
  { key: 'fleetDispatch', label: 'Fleet & Dispatch' },
  { key: 'multiCurrency', label: 'Multi-Currency & FX' },
  { key: 'automatedOverdueEmails', label: 'Automated Overdue Emails' },
];

export const SubscriptionAndAgencyView: React.FC<SubscriptionAndAgencyViewProps> = ({
  tenant,
  users,
  monthlyDocsUsed,
  subscriptionState,
  availablePackages = [],
  platformSettings,
  myTransactions = [],
  onOpenUsersManagement,
  onRefresh,
}) => {
  const [brandForm, setBrandForm] = useState({
    name: tenant.name,
    legalName: tenant.legalName,
    logoUrl: tenant.logoUrl || '',
    poBoxAddress: tenant.poBoxAddress,
    voucherAddress: tenant.voucherAddress,
    phone: tenant.phone,
    email: tenant.email,
    taxPin: tenant.taxPin,
    defaultClause: tenant.defaultClause,
    currency: tenant.currency as CurrencyCode,
    businessUnits: tenant.businessUnits,
  });
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditActionFilter, setAuditActionFilter] = useState<string>('all');
  const [auditSearch, setAuditSearch] = useState<string>('');
  const [numberingForm, setNumberingForm] = useState<DocumentNumberingPreferences>(() =>
    getEffectiveDocumentNumbering(tenant)
  );
  const [newUnit, setNewUnit] = useState<BusinessUnit>({
    code: '',
    name: '',
    city: '',
    invoicePrefix: '',
    voucherPrefix: '',
  });
  const [savingBrand, setSavingBrand] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadAuditLogs = useCallback(async () => {
    setAuditLoading(true);
    try {
      const res = await apiFetchAuditLogs({
        action: auditActionFilter,
        search: auditSearch,
      });
      setAuditLogs(res.logs || []);
    } catch {
      // Keep current list on transient fetch error
    } finally {
      setAuditLoading(false);
    }
  }, [auditActionFilter, auditSearch]);

  useEffect(() => {
    void loadAuditLogs();
  }, [loadAuditLogs]);

  const handleLogoFileSelected = (file: File | undefined) => {
    setLogoError(null);
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
      setLogoError('Please choose a PNG, JPEG, or WebP logo image.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) {
        setLogoError('Could not read the selected image file.');
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxSide = 256;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const targetW = Math.max(1, Math.round((img.width || 128) * scale));
        const targetH = Math.max(1, Math.round((img.height || 128) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setLogoError('Browser canvas is unavailable for resizing.');
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const preferredType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        let compressed = canvas.toDataURL(preferredType, 0.88);
        if (compressed.length > MAX_LOGO_DATA_URL_LENGTH) {
          compressed = canvas.toDataURL('image/jpeg', 0.72);
        }
        if (compressed.length > MAX_LOGO_DATA_URL_LENGTH) {
          setLogoError('Logo image is too large even after resizing. Try a simpler image.');
          return;
        }
        setBrandForm((prev) => ({ ...prev, logoUrl: compressed }));
      };
      img.onerror = () => setLogoError('The selected file is not a valid image.');
      img.src = rawDataUrl;
    };
    reader.onerror = () => setLogoError('Unable to read image file.');
    reader.readAsDataURL(file);
  };

  // Renew / Upgrade Package Modal
  const [checkoutPkg, setCheckoutPkg] = useState<SubscriptionPackage | null>(null);
  const [paidVia, setPaidVia] = useState<'Card' | 'M-Pesa' | 'Bank Transfer'>('Card');
  const [txRef, setTxRef] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvc, setCardCvc] = useState('');
  const [submittingRenew, setSubmittingRenew] = useState(false);

  const activeUsersCount = useMemo(() => users.filter((u) => u.isActive).length, [users]);
  const unitQuotaReached =
    tenant.maxBusinessUnits > 0 && brandForm.businessUnits.length >= tenant.maxBusinessUnits;

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBrand(true);
    setFeedback(null);
    setLogoError(null);
    const cleanLogo = sanitizeLogoUrl(brandForm.logoUrl);
    if (cleanLogo === null) {
      setSavingBrand(false);
      setLogoError('Enter a valid http/https image URL or upload a PNG, JPEG, or WebP file.');
      return;
    }
    try {
      await apiUpdateTenant({
        name: brandForm.name.trim().slice(0, 140),
        legalName: brandForm.legalName.trim().slice(0, 160),
        logoUrl: cleanLogo,
        poBoxAddress: brandForm.poBoxAddress.trim().slice(0, 240),
        voucherAddress: brandForm.voucherAddress.trim().slice(0, 240),
        phone: brandForm.phone.trim().slice(0, 100),
        email: brandForm.email.trim().slice(0, 160),
        taxPin: brandForm.taxPin.trim().slice(0, 60),
        defaultClause: brandForm.defaultClause.trim().slice(0, 240),
        currency: brandForm.currency,
        businessUnits: brandForm.businessUnits,
        documentNumbering: numberingForm,
      });
      await onRefresh();
      await loadAuditLogs();
      setFeedback({
        type: 'ok',
        text: 'Agency logo, letterhead, document numbering preferences, and branch units saved.',
      });
    } catch (error) {
      setFeedback({
        type: 'err',
        text: error instanceof Error ? error.message : 'Unable to save settings.',
      });
    } finally {
      setSavingBrand(false);
    }
  };

  const handleAddBranch = () => {
    if (unitQuotaReached) {
      setFeedback({
        type: 'err',
        text: `Business unit limit (${tenant.maxBusinessUnits}) reached on ${tenant.packageName}. Upgrade your package to add another branch.`,
      });
      return;
    }
    const code = newUnit.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (!code || !newUnit.name.trim()) return;
    if (brandForm.businessUnits.some((u) => u.code === code)) return;
    setBrandForm((prev) => ({
      ...prev,
      businessUnits: [
        ...prev.businessUnits,
        {
          code,
          name: newUnit.name.trim(),
          city: newUnit.city.trim() || 'Nairobi',
          invoicePrefix: newUnit.invoicePrefix.trim() || `${code}-INV-`,
          voucherPrefix: newUnit.voucherPrefix.trim() || `${code}-VCH-`,
        },
      ],
    }));
    setNewUnit({ code: '', name: '', city: '', invoicePrefix: '', voucherPrefix: '' });
  };

  const openRenewModal = (pkg: SubscriptionPackage) => {
    setCheckoutPkg(pkg);
    setPaidVia(
      platformSettings?.enabledGateways?.card !== false
        ? 'Card'
        : platformSettings?.enabledGateways?.mpesa !== false
        ? 'M-Pesa'
        : 'Bank Transfer'
    );
    setTxRef('');
    setCardNumber('');
    setCardExpiry('');
    setCardCvc('');
  };

  const handleCommitRenew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutPkg) return;
    setSubmittingRenew(true);
    setFeedback(null);
    try {
      const res = await apiRenewSubscription({
        packageId: checkoutPkg.id,
        paidVia,
        paymentTransactionRef: paidVia !== 'Card' ? txRef.trim() : undefined,
        cardNumber: paidVia === 'Card' ? cardNumber.trim() : undefined,
        cardExpiry: paidVia === 'Card' ? cardExpiry.trim() : undefined,
        cardCvc: paidVia === 'Card' ? cardCvc.trim() : undefined,
      });
      setCheckoutPkg(null);
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: res.approvedImmediately
          ? `Subscription updated to ${checkoutPkg.name} until ${res.tenant.currentPeriodEnd}.`
          : `Renewal payment (${res.transaction.paymentTransactionRef}) submitted for Superadmin approval.`,
      });
    } catch (error) {
      setFeedback({
        type: 'err',
        text: error instanceof Error ? error.message : 'Unable to process renewal.',
      });
    } finally {
      setSubmittingRenew(false);
    }
  };

  const effectiveStatus = subscriptionState?.effectiveStatus || tenant.subscriptionStatus;
  const userCap = tenant.maxUsers === 0 ? 'Unlimited' : String(tenant.maxUsers);
  const unitCap = tenant.maxBusinessUnits === 0 ? 'Unlimited' : String(tenant.maxBusinessUnits);
  const docCap = tenant.monthlyDocLimit === 0 ? 'Unlimited' : String(tenant.monthlyDocLimit);

  return (
    <div className="space-y-8">
      {feedback && (
        <div
          className={`border rounded-lg px-4 py-3 text-xs font-medium ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* MY SUBSCRIPTION (UltimatePOS Tenant Subscription Page) */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <h3 className="text-base font-bold text-slate-950 font-display">
                My Subscription — {tenant.packageName}
              </h3>
              <span
                className={`text-xs font-semibold ${
                  effectiveStatus === 'Active'
                    ? 'text-emerald-700'
                    : effectiveStatus === 'Trial'
                    ? 'text-sky-700'
                    : effectiveStatus === 'Waiting Approval'
                    ? 'text-amber-700'
                    : 'text-rose-700'
                }`}
              >
                · {effectiveStatus}
              </span>
            </div>
            <p className="text-xs text-slate-600">
              Business ID: <span className="font-mono-nums font-semibold text-slate-800">{tenant.id}</span> ·
              Valid Through:{' '}
              <span className="font-mono-nums font-semibold text-slate-800">
                {effectiveStatus === 'Trial' ? tenant.trialEndsAt : tenant.currentPeriodEnd}
              </span>{' '}
              · Grace Period: <span className="font-mono-nums">{platformSettings?.gracePeriodDays ?? 3}d</span>
            </p>
          </div>

          {availablePackages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const current =
                  availablePackages.find((p) => p.id === tenant.packageId) || availablePackages[0];
                if (current) openRenewModal(current);
              }}
              className="px-4 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 whitespace-nowrap"
            >
              Renew / Upgrade Plan
            </button>
          )}
        </div>

        {/* Live Usage vs Plan Limits */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-stone-50 border border-slate-200 rounded-lg p-4 space-y-1.5">
            <div className="text-xs text-slate-500">Active Staff &amp; Client Logins</div>
            <div className="text-xl font-bold font-mono-nums text-slate-950">
              {activeUsersCount} / {userCap}
            </div>
            {tenant.maxUsers > 0 && (
              <div className="h-1.5 bg-slate-200 rounded-xs overflow-hidden">
                <div
                  className={`h-full ${
                    activeUsersCount >= tenant.maxUsers ? 'bg-amber-600' : 'bg-emerald-700'
                  }`}
                  style={{ width: `${Math.min(100, Math.round((activeUsersCount / tenant.maxUsers) * 100))}%` }}
                />
              </div>
            )}
          </div>

          <div className="bg-stone-50 border border-slate-200 rounded-lg p-4 space-y-1.5">
            <div className="text-xs text-slate-500">Business Units / Branches</div>
            <div className="text-xl font-bold font-mono-nums text-slate-950">
              {brandForm.businessUnits.length} / {unitCap}
            </div>
            {tenant.maxBusinessUnits > 0 && (
              <div className="h-1.5 bg-slate-200 rounded-xs overflow-hidden">
                <div
                  className={`h-full ${
                    brandForm.businessUnits.length >= tenant.maxBusinessUnits
                      ? 'bg-amber-600'
                      : 'bg-emerald-700'
                  }`}
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((brandForm.businessUnits.length / tenant.maxBusinessUnits) * 100)
                    )}%`,
                  }}
                />
              </div>
            )}
          </div>

          <div className="bg-stone-50 border border-slate-200 rounded-lg p-4 space-y-1.5">
            <div className="text-xs text-slate-500">Monthly Bookings &amp; Invoices</div>
            <div className="text-xl font-bold font-mono-nums text-slate-950">
              {monthlyDocsUsed} / {docCap}
            </div>
            {tenant.monthlyDocLimit > 0 && (
              <div className="h-1.5 bg-slate-200 rounded-xs overflow-hidden">
                <div
                  className={`h-full ${
                    monthlyDocsUsed >= tenant.monthlyDocLimit ? 'bg-amber-600' : 'bg-emerald-700'
                  }`}
                  style={{
                    width: `${Math.min(100, Math.round((monthlyDocsUsed / tenant.monthlyDocLimit) * 100))}%`,
                  }}
                />
              </div>
            )}
          </div>
        </div>

        {/* Enabled Modules Strip */}
        <div className="pt-2">
          <div className="text-xs font-semibold text-slate-700 mb-2">Included Package Modules</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            {MODULE_LABELS.map((m) => {
              const enabled = tenant.enabledModules ? tenant.enabledModules[m.key] : true;
              return (
                <div
                  key={m.key}
                  className={`flex items-center gap-2 px-3 py-2 border rounded-md ${
                    enabled
                      ? 'bg-emerald-50/40 border-emerald-200 text-slate-800'
                      : 'bg-slate-50 border-slate-200 text-slate-400'
                  }`}
                >
                  {enabled ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                  )}
                  <span className="truncate">{m.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Available Packages Comparison */}
        {availablePackages.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-slate-100">
            {availablePackages.map((pkg) => {
              const isCurrent = tenant.packageId === pkg.id;
              return (
                <div
                  key={pkg.id}
                  className={`border rounded-lg p-4 flex flex-col justify-between space-y-3 ${
                    isCurrent ? 'border-emerald-800 bg-emerald-50/20' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-950">{pkg.name}</h4>
                      {pkg.isPopular && (
                        <span className="text-[10px] font-semibold uppercase text-emerald-800 shrink-0">
                          Popular
                        </span>
                      )}
                    </div>
                    <div className="text-lg font-bold font-mono-nums text-slate-950">
                      {formatMoney(pkg.price, pkg.currency)}
                      <span className="text-xs font-sans font-normal text-slate-500"> / {pkg.interval}</span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{pkg.description}</p>
                    <div className="pt-2 border-t border-slate-100 space-y-1 text-xs text-slate-700">
                      <div className="flex justify-between">
                        <span>Branches</span>
                        <span className="font-mono-nums font-semibold">
                          {pkg.maxBusinessUnits === 0 ? 'Unlimited' : pkg.maxBusinessUnits}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Users</span>
                        <span className="font-mono-nums font-semibold">
                          {pkg.maxUsers === 0 ? 'Unlimited' : pkg.maxUsers}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>Monthly Docs</span>
                        <span className="font-mono-nums font-semibold">
                          {pkg.maxMonthlyDocs === 0 ? 'Unlimited' : pkg.maxMonthlyDocs}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => openRenewModal(pkg)}
                    className={`w-full py-2 px-3 text-xs font-medium rounded-md transition-colors ${
                      isCurrent
                        ? 'border border-emerald-800 text-emerald-900 hover:bg-emerald-50'
                        : 'bg-slate-900 text-white hover:bg-slate-800'
                    }`}
                  >
                    {isCurrent ? 'Renew Current Plan' : `Switch to ${pkg.name}`}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Tenant Subscription Transaction History */}
        {myTransactions.length > 0 && (
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Subscription Billing &amp; Renewal History
            </h4>
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                    <th className="text-left py-2 px-3">Package</th>
                    <th className="text-left py-2 px-3">Period</th>
                    <th className="text-left py-2 px-3">Paid Via &amp; Ref</th>
                    <th className="text-right py-2 px-3">Amount</th>
                    <th className="text-left py-2 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {myTransactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-2 px-3 font-medium text-slate-900">{tx.packageName}</td>
                      <td className="py-2 px-3 font-mono-nums text-slate-600">
                        {tx.startDate} → {tx.endDate}
                      </td>
                      <td className="py-2 px-3 font-mono-nums text-slate-700">
                        {tx.paidVia} · {tx.paymentTransactionRef}
                      </td>
                      <td className="py-2 px-3 text-right font-mono-nums font-semibold text-slate-900">
                        {formatMoney(tx.amountPaid, tx.currency)}
                      </td>
                      <td className="py-2 px-3 font-semibold">
                        <span
                          className={
                            tx.status === 'Approved'
                              ? 'text-emerald-700'
                              : tx.status === 'Waiting'
                              ? 'text-amber-700'
                              : 'text-rose-700'
                          }
                        >
                          {tx.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Tenant Settings & Business Units + Team Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSaveSettings}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-4"
        >
          <div className="pb-3 border-b border-slate-200">
            <h3 className="text-base font-semibold text-slate-900">
              Tenant Branding, Logo, Tax PIN &amp; Business Units
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Printed on your invoices, hotel vouchers, LPOs, PDFs, sidebar, and customer portal.
            </p>
          </div>

          {/* Company Logo Upload / URL */}
          <div className="flex flex-wrap items-center gap-4 p-3.5 bg-stone-50 border border-slate-200 rounded-lg">
            <div className="w-16 h-16 rounded-md border border-slate-200 bg-white flex items-center justify-center overflow-hidden shrink-0">
              <img
                src={getTenantLogoPath(tenant.id, brandForm.logoUrl)}
                alt={`${brandForm.name || tenant.name} logo preview`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain p-1"
              />
            </div>
            <div className="flex-1 min-w-[200px] space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    handleLogoFileSelected(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-800 rounded-md hover:bg-slate-50 whitespace-nowrap"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  Upload Logo
                </button>
                {brandForm.logoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setLogoError(null);
                      setBrandForm((prev) => ({ ...prev, logoUrl: '' }));
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 rounded-md whitespace-nowrap"
                  >
                    Remove Custom Logo
                  </button>
                )}
                <span className="text-[11px] text-slate-500">PNG, JPEG, or WebP · auto-resized</span>
              </div>
              <input
                type="text"
                placeholder="Or paste https://... logo URL"
                value={brandForm.logoUrl.startsWith('data:') ? '' : brandForm.logoUrl}
                onChange={(e) => {
                  setLogoError(null);
                  setBrandForm((prev) => ({ ...prev, logoUrl: e.target.value }));
                }}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              />
              {logoError && <p className="text-[11px] font-medium text-rose-700">{logoError}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Trading Name</label>
              <input
                type="text"
                required
                value={brandForm.name}
                onChange={(e) => setBrandForm({ ...brandForm, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Legal Name (Signature)</label>
              <input
                type="text"
                required
                value={brandForm.legalName}
                onChange={(e) => setBrandForm({ ...brandForm, legalName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tax / KRA PIN</label>
              <input
                type="text"
                value={brandForm.taxPin}
                onChange={(e) => setBrandForm({ ...brandForm, taxPin: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Default Currency</label>
              <select
                value={brandForm.currency}
                onChange={(e) => setBrandForm({ ...brandForm, currency: e.target.value as CurrencyCode })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
              >
                <option value="USD">USD</option>
                <option value="KES">KES</option>
                <option value="EUR">EUR</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Telephone</label>
              <input
                type="text"
                value={brandForm.phone}
                onChange={(e) => setBrandForm({ ...brandForm, phone: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Official Email</label>
              <input
                type="email"
                value={brandForm.email}
                onChange={(e) => setBrandForm({ ...brandForm, email: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Invoice P.O. Box / Address</label>
            <input
              type="text"
              value={brandForm.poBoxAddress}
              onChange={(e) => setBrandForm({ ...brandForm, poBoxAddress: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Standard Voucher Billing Clause</label>
            <input
              type="text"
              value={brandForm.defaultClause}
              onChange={(e) => setBrandForm({ ...brandForm, defaultClause: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
          </div>

          {/* Document Numbering & Company Initials Preferences */}
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-800">
                  Invoice, LPO &amp; Document Numbering Preferences
                </div>
                <p className="text-[11px] text-slate-500">
                  Append or prepend your company initials automatically on Invoices, LPOs, Vouchers, and Bookings.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setNumberingForm((prev) => ({
                    ...prev,
                    companyInitials: deriveCompanyInitials(brandForm.name),
                  }))
                }
                className="text-[11px] font-medium text-emerald-800 hover:underline"
              >
                Auto-derive initials from Trading Name
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Company Initials</label>
                <input
                  type="text"
                  maxLength={8}
                  value={numberingForm.companyInitials}
                  onChange={(e) =>
                    setNumberingForm((prev) => ({
                      ...prev,
                      companyInitials: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8),
                    }))
                  }
                  placeholder="e.g. ATS"
                  className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Initials Position</label>
                <select
                  value={numberingForm.initialsPlacement}
                  onChange={(e) =>
                    setNumberingForm((prev) => ({
                      ...prev,
                      initialsPlacement: e.target.value as InitialsPlacement,
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                >
                  <option value="suffix">Append at End (INV-0001-ATS)</option>
                  <option value="prefix">Prepend at Start (ATS-INV-0001)</option>
                  <option value="none">No Initials (INV-0001)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Separator</label>
                <select
                  value={numberingForm.separator}
                  onChange={(e) =>
                    setNumberingForm((prev) => ({
                      ...prev,
                      separator: e.target.value === '/' ? '/' : '-',
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md bg-white"
                >
                  <option value="-">Hyphen (-)</option>
                  <option value="/">Slash (/)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Number Padding</label>
                <select
                  value={numberingForm.zeroPadDigits}
                  onChange={(e) =>
                    setNumberingForm((prev) => ({
                      ...prev,
                      zeroPadDigits: Number(e.target.value) || 0,
                    }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md bg-white"
                >
                  <option value={4}>4 digits (0001)</option>
                  <option value={3}>3 digits (001)</option>
                  <option value={5}>5 digits (00001)</option>
                  <option value={0}>No padding (1)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Invoice Prefix &amp; Start</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    maxLength={10}
                    value={numberingForm.invoicePrefix}
                    onChange={(e) =>
                      setNumberingForm((prev) => ({ ...prev, invoicePrefix: e.target.value.toUpperCase() }))
                    }
                    className="w-1/2 px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
                  />
                  <input
                    type="number"
                    min={1}
                    value={numberingForm.invoiceNextNumber}
                    onChange={(e) =>
                      setNumberingForm((prev) => ({
                        ...prev,
                        invoiceNextNumber: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="w-1/2 px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">LPO Prefix &amp; Start</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    maxLength={10}
                    value={numberingForm.lpoPrefix}
                    onChange={(e) =>
                      setNumberingForm((prev) => ({ ...prev, lpoPrefix: e.target.value.toUpperCase() }))
                    }
                    className="w-1/2 px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
                  />
                  <input
                    type="number"
                    min={1}
                    value={numberingForm.lpoNextNumber}
                    onChange={(e) =>
                      setNumberingForm((prev) => ({
                        ...prev,
                        lpoNextNumber: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="w-1/2 px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Voucher Prefix &amp; Start</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    maxLength={10}
                    value={numberingForm.voucherPrefix}
                    onChange={(e) =>
                      setNumberingForm((prev) => ({ ...prev, voucherPrefix: e.target.value.toUpperCase() }))
                    }
                    className="w-1/2 px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
                  />
                  <input
                    type="number"
                    min={1}
                    value={numberingForm.voucherNextNumber}
                    onChange={(e) =>
                      setNumberingForm((prev) => ({
                        ...prev,
                        voucherNextNumber: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="w-1/2 px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Booking Prefix &amp; Start</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    maxLength={10}
                    value={numberingForm.bookingPrefix}
                    onChange={(e) =>
                      setNumberingForm((prev) => ({ ...prev, bookingPrefix: e.target.value.toUpperCase() }))
                    }
                    className="w-1/2 px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
                  />
                  <input
                    type="number"
                    min={1}
                    value={numberingForm.bookingNextNumber}
                    onChange={(e) =>
                      setNumberingForm((prev) => ({
                        ...prev,
                        bookingNextNumber: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="w-1/2 px-2 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={numberingForm.includeBranchCode}
                  onChange={(e) =>
                    setNumberingForm((prev) => ({ ...prev, includeBranchCode: e.target.checked }))
                  }
                />
                Include active branch code (e.g. {brandForm.businessUnits[0]?.code || 'HQ'}) in numbers
              </label>

              <div className="text-[11px] font-mono-nums text-slate-600 bg-stone-50 border border-slate-200 rounded px-2.5 py-1">
                Preview:{' '}
                <span className="font-semibold text-slate-900">
                  {formatDocumentNumber({
                    docType: 'invoice',
                    tenant: { name: brandForm.name, documentNumbering: numberingForm },
                    branchCode: brandForm.businessUnits[0]?.code,
                    sequenceOverride: numberingForm.invoiceNextNumber,
                  })}
                </span>
                {' · '}
                <span className="font-semibold text-slate-900">
                  {formatDocumentNumber({
                    docType: 'lpo',
                    tenant: { name: brandForm.name, documentNumbering: numberingForm },
                    branchCode: brandForm.businessUnits[0]?.code,
                    sequenceOverride: numberingForm.lpoNextNumber,
                  })}
                </span>
              </div>
            </div>
          </div>

          {/* Business Units with Quota Enforcement */}
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800">
                Business Units / Branches ({brandForm.businessUnits.length} / {unitCap})
              </span>
              {unitQuotaReached && (
                <span className="inline-flex items-center gap-1 text-amber-800 font-medium">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Branch quota reached
                </span>
              )}
            </div>
            <div className="space-y-2">
              {brandForm.businessUnits.map((u, idx) => (
                <div
                  key={u.code}
                  className="flex items-center justify-between px-3 py-2 bg-slate-50 border border-slate-200 rounded-md text-xs"
                >
                  <div>
                    <span className="font-mono-nums font-bold text-slate-900">{u.code}</span> · {u.name} ({u.city})
                  </div>
                  {brandForm.businessUnits.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setBrandForm((p) => ({
                          ...p,
                          businessUnits: p.businessUnits.filter((_, i) => i !== idx),
                        }))
                      }
                      className="text-slate-400 hover:text-rose-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-12 gap-2">
              <input
                type="text"
                placeholder="Code (MBA)"
                disabled={unitQuotaReached}
                value={newUnit.code}
                onChange={(e) => setNewUnit({ ...newUnit, code: e.target.value })}
                className="col-span-3 px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md disabled:bg-slate-100"
              />
              <input
                type="text"
                placeholder="Branch Name (Mombasa Desk)"
                disabled={unitQuotaReached}
                value={newUnit.name}
                onChange={(e) => setNewUnit({ ...newUnit, name: e.target.value })}
                className="col-span-6 px-2.5 py-1.5 text-xs border border-slate-200 rounded-md disabled:bg-slate-100"
              />
              <button
                type="button"
                disabled={unitQuotaReached}
                onClick={handleAddBranch}
                className="col-span-3 px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50"
              >
                Add Branch
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={savingBrand}
            className="px-4 py-2.5 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
          >
            {savingBrand ? 'Saving...' : 'Save Tenant Settings'}
          </button>
        </form>

        {/* Provisioned Staff & Client Logins Summary */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="pb-3 border-b border-slate-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-800" />
              <h3 className="text-base font-semibold text-slate-900">
                Provisioned Logins ({activeUsersCount}/{userCap})
              </h3>
            </div>
            <button
              type="button"
              onClick={onOpenUsersManagement}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:underline"
            >
              Manage Users
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2.5">
            {users.map((u) => (
              <div key={u.id} className="flex items-center justify-between py-2 border-b border-slate-100 text-xs">
                <div>
                  <div className="font-medium text-slate-900">
                    {u.displayName}{' '}
                    <span className="font-mono-nums text-slate-500">({u.username})</span>
                  </div>
                  <div className="text-slate-500">
                    {u.email || 'No email'} ·{' '}
                    {!Array.isArray(u.allowedUnitCodes) || u.allowedUnitCodes.length === 0 || u.allowedUnitCodes.includes('ALL')
                      ? 'All Units'
                      : u.allowedUnitCodes.join(', ')}
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 font-medium text-emerald-800 shrink-0">
                  <Shield className="w-3.5 h-3.5" />
                  {u.role === 'custom' && u.customRoleName ? u.customRoleName : ROLE_LABELS[u.role]}
                </span>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={onOpenUsersManagement}
            className="w-full py-2 px-4 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
          >
            Open User Management -&gt; Users
          </button>
        </div>
      </div>

      {/* Individual Workspace Appearance & Typography Customization */}
      <WorkspaceAppearancePanel tenant={tenant} onSaved={onRefresh} />

      {/* Workspace Activity & Audit Log */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-emerald-800" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Workspace Audit Log</h3>
              <p className="text-[11px] text-slate-500">
                Tracks creates, updates, deletes, payment receipts, overdue reminders, and settings changes.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              placeholder="Search user, ref, summary..."
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white w-48"
            />
            <select
              value={auditActionFilter}
              onChange={(e) => setAuditActionFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="all">All Actions</option>
              <option value="create">Creates</option>
              <option value="update">Updates</option>
              <option value="delete">Deletes</option>
              <option value="payment">Payments</option>
              <option value="email">Reminders</option>
              <option value="settings">Settings</option>
              <option value="reset">Resets</option>
            </select>
            <button
              type="button"
              onClick={() => void loadAuditLogs()}
              disabled={auditLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${auditLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
              <tr>
                <th className="text-left py-2.5 px-4 whitespace-nowrap">Date &amp; Time</th>
                <th className="text-left py-2.5 px-4">User</th>
                <th className="text-left py-2.5 px-4">Action</th>
                <th className="text-left py-2.5 px-4">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-500">
                    {auditLoading ? 'Loading audit entries...' : 'No audit events recorded matching your filter.'}
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="py-2 px-4 font-mono-nums text-slate-600 whitespace-nowrap">
                      {log.createdAt.slice(0, 10)} {log.createdAt.slice(11, 16)}
                    </td>
                    <td className="py-2 px-4 whitespace-nowrap">
                      <span className="font-medium text-slate-900">{log.actorName}</span>
                      <span className="text-slate-400 ml-1">({log.actorRole})</span>
                    </td>
                    <td className="py-2 px-4 uppercase tracking-wide font-semibold text-[11px] whitespace-nowrap">
                      <span
                        className={
                          log.action === 'delete' || log.action === 'reset'
                            ? 'text-rose-700'
                            : log.action === 'payment'
                            ? 'text-emerald-800'
                            : log.action === 'email'
                            ? 'text-amber-700'
                            : 'text-slate-700'
                        }
                      >
                        {log.action}
                      </span>
                    </td>
                    <td className="py-2 px-4 text-slate-700">{log.summary}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Renew / Upgrade Package Checkout Modal */}
      {checkoutPkg && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCommitRenew}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-slate-950 font-display">{checkoutPkg.name}</h3>
                <div className="text-xs font-mono-nums text-emerald-800 font-semibold">
                  {formatMoney(checkoutPkg.price, checkoutPkg.currency)} / {checkoutPkg.interval}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutPkg(null)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {platformSettings?.enabledGateways?.card !== false && (
                <button
                  type="button"
                  onClick={() => setPaidVia('Card')}
                  className={`flex flex-col items-center gap-1 py-2 px-2 text-xs font-medium border rounded-md ${
                    paidVia === 'Card'
                      ? 'border-emerald-800 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <CreditCard className="w-4 h-4" />
                  Card
                </button>
              )}
              {platformSettings?.enabledGateways?.mpesa !== false && (
                <button
                  type="button"
                  onClick={() => setPaidVia('M-Pesa')}
                  className={`flex flex-col items-center gap-1 py-2 px-2 text-xs font-medium border rounded-md ${
                    paidVia === 'M-Pesa'
                      ? 'border-emerald-800 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <Smartphone className="w-4 h-4" />
                  M-Pesa
                </button>
              )}
              {platformSettings?.enabledGateways?.bankTransfer !== false && (
                <button
                  type="button"
                  onClick={() => setPaidVia('Bank Transfer')}
                  className={`flex flex-col items-center gap-1 py-2 px-2 text-xs font-medium border rounded-md ${
                    paidVia === 'Bank Transfer'
                      ? 'border-emerald-800 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <Building2 className="w-4 h-4" />
                  Bank EFT
                </button>
              )}
            </div>

            {paidVia === 'Card' ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Card Number</label>
                  <input
                    type="text"
                    required
                    value={cardNumber}
                    onChange={(e) => setCardNumber(e.target.value)}
                    placeholder="4242 4242 4242 4242"
                    className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Expiry (MM/YY)</label>
                    <input
                      type="text"
                      required
                      value={cardExpiry}
                      onChange={(e) => setCardExpiry(e.target.value)}
                      placeholder="08/28"
                      className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">CVC</label>
                    <input
                      type="text"
                      required
                      value={cardCvc}
                      onChange={(e) => setCardCvc(e.target.value)}
                      placeholder="424"
                      className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {platformSettings?.paymentInstructions && (
                  <div className="text-[11px] text-slate-600 bg-stone-50 border border-slate-200 rounded p-2.5">
                    {platformSettings.paymentInstructions}
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {paidVia} Transaction Ref *
                  </label>
                  <input
                    type="text"
                    required
                    value={txRef}
                    onChange={(e) => setTxRef(e.target.value)}
                    placeholder="Enter M-Pesa / EFT receipt reference"
                    className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setCheckoutPkg(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingRenew}
                className="px-4 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
              >
                {submittingRenew ? 'Submitting...' : 'Confirm Renewal'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
