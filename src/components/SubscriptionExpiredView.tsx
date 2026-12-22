import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CreditCard,
  LogOut,
  Phone,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Undo2,
  XCircle,
} from 'lucide-react';
import { apiRenewSubscription, SubscriptionStateInfo } from '../api/client';
import {
  ErpUser,
  formatMoney,
  PackageModules,
  PlatformSettings,
  SubscriptionPackage,
  Tenant,
} from '../types';

interface SubscriptionExpiredViewProps {
  tenant: Tenant;
  currentUser: ErpUser;
  impersonatedBy?: ErpUser | null;
  subscriptionState: SubscriptionStateInfo;
  availablePackages: SubscriptionPackage[];
  platformSettings: PlatformSettings;
  onRefresh: () => Promise<void>;
  onStopImpersonation?: () => Promise<void>;
  onSuperadminActivate?: () => Promise<void>;
  onSignOut: () => void;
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

export const SubscriptionExpiredView: React.FC<SubscriptionExpiredViewProps> = ({
  tenant,
  currentUser,
  impersonatedBy,
  subscriptionState,
  availablePackages,
  platformSettings,
  onRefresh,
  onStopImpersonation,
  onSuperadminActivate,
  onSignOut,
}) => {
  const canManageBilling = currentUser.role === 'admin' || currentUser.permissions?.includes('settings');
  const isDeactivated = !tenant.isActive || subscriptionState.effectiveStatus === 'Inactive';

  const defaultPkg = useMemo(() => {
    return (
      availablePackages.find((p) => p.id === tenant.packageId) ||
      availablePackages.find((p) => p.isPopular) ||
      availablePackages[0] ||
      null
    );
  }, [availablePackages, tenant.packageId]);

  const [selectedPkgId, setSelectedPkgId] = useState<string>(defaultPkg?.id || tenant.packageId);
  const [paidVia, setPaidVia] = useState<'Card' | 'M-Pesa' | 'Bank Transfer'>(() => {
    if (platformSettings.enabledGateways?.card) return 'Card';
    if (platformSettings.enabledGateways?.mpesa) return 'M-Pesa';
    return 'Bank Transfer';
  });
  const [txRef, setTxRef] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvc, setCardCvc] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const selectedPkg =
    availablePackages.find((p) => p.id === selectedPkgId) || defaultPkg || availablePackages[0];

  const handleRenew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPkg) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiRenewSubscription({
        packageId: selectedPkg.id,
        paidVia,
        paymentTransactionRef: paidVia !== 'Card' ? txRef.trim() : undefined,
        cardNumber: paidVia === 'Card' ? cardNumber.trim() : undefined,
        cardExpiry: paidVia === 'Card' ? cardExpiry.trim() : undefined,
        cardCvc: paidVia === 'Card' ? cardCvc.trim() : undefined,
      });
      if (res.approvedImmediately) {
        setFeedback({
          type: 'ok',
          text: `${selectedPkg.name} activated immediately! Restoring your ERP workspace...`,
        });
      } else {
        setFeedback({
          type: 'ok',
          text: `Payment reference ${res.transaction.paymentTransactionRef} submitted for Platform Superadmin approval.`,
        });
        setTxRef('');
      }
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to process renewal right now.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckStatus = async () => {
    setRefreshing(true);
    setFeedback(null);
    try {
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to refresh status.',
      });
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="min-h-screen bg-stone-50 flex flex-col">
      {impersonatedBy && onStopImpersonation && (
        <div className="bg-slate-950 text-white px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs border-b border-slate-800">
          <div>
            Impersonating <span className="font-semibold text-emerald-400">{tenant.name}</span> as{' '}
            <span className="font-mono-nums">@{currentUser.username}</span> (Admin: @{impersonatedBy.username})
          </div>
          <button
            type="button"
            onClick={() => void onStopImpersonation()}
            className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-700 hover:bg-emerald-600 text-white rounded font-medium"
          >
            <Undo2 className="w-3.5 h-3.5" />
            Return to Superadmin
          </button>
        </div>
      )}

      <header className="bg-white border-b border-slate-200 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-md bg-slate-950 text-white flex items-center justify-center shrink-0">
            <Building2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-950 font-display truncate">{tenant.name}</div>
            <div className="text-xs text-slate-500 font-mono-nums truncate">
              {tenant.id} · @{currentUser.username}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {!impersonatedBy && onStopImpersonation && (
            <button
              type="button"
              onClick={() => void onStopImpersonation()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-emerald-200 bg-emerald-50 text-emerald-900 rounded-md hover:bg-emerald-100 whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Superadmin
            </button>
          )}
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleCheckStatus()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh Status
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto p-6 space-y-6">
        {/* Lockout Status Banner */}
        <div className="bg-white border border-rose-200 rounded-xl p-6 space-y-3 shadow-2xs">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="text-xs font-semibold uppercase tracking-wider text-rose-700">
                Subscription {subscriptionState.effectiveStatus}
              </div>
              <h1 className="text-xl font-bold text-slate-950 font-display">
                {isDeactivated
                  ? 'Business Account Deactivated'
                  : subscriptionState.effectiveStatus === 'Waiting Approval'
                  ? 'Renewal Payment Pending Superadmin Verification'
                  : 'Subscription Expired — Renew Plan to Resume Operations'}
              </h1>
              <p className="text-sm text-slate-600">
                {subscriptionState.lockReason ||
                  'Access to bookings, vouchers, invoices, and statements is temporarily paused until your subscription is renewed.'}
              </p>
              <div className="text-xs font-mono-nums text-slate-500 pt-1">
                Current Package: <span className="font-semibold text-slate-800">{tenant.packageName || tenant.plan || 'Unassigned'}</span> ·
                Status: <span className="font-semibold text-slate-800">{tenant.subscriptionStatus || 'Unset'}</span> ·
                Enabled: <span className="font-semibold text-slate-800">{tenant.isActive ? 'Yes' : 'No'}</span> ·
                Period End: <span className="font-semibold text-slate-800">{tenant.currentPeriodEnd || '—'}</span> ·
                Grace Period: {platformSettings.gracePeriodDays} day(s)
              </div>
              {onSuperadminActivate && isDeactivated && (
                <div className="pt-2">
                  <button
                    type="button"
                    disabled={refreshing}
                    onClick={async () => {
                      setRefreshing(true);
                      setFeedback(null);
                      try {
                        await onSuperadminActivate();
                      } catch (err) {
                        setFeedback({
                          type: 'err',
                          text: err instanceof Error ? err.message : 'Unable to activate workspace.',
                        });
                      } finally {
                        setRefreshing(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Activate Workspace Now
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              Platform Support: <span className="font-medium text-slate-900">{platformSettings.supportEmail}</span>
            </span>
            {platformSettings.supportPhone && (
              <span className="inline-flex items-center gap-1.5 font-mono-nums">
                <Phone className="w-3.5 h-3.5 text-slate-500" />
                {platformSettings.supportPhone}
              </span>
            )}
          </div>
        </div>

        {feedback && (
          <div
            className={`px-4 py-3 rounded-lg border text-xs font-medium ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {!canManageBilling || isDeactivated ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-700">
            {isDeactivated
              ? `This business account has been deactivated by the platform administrator. Contact ${platformSettings.supportEmail} to reactivate your workspace.`
              : `Your user role (@${currentUser.username}) does not have billing permissions. Please ask your Tenant Administrator to sign in and renew your subscription package.`}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Select Package */}
            <div className="lg:col-span-7 space-y-3">
              <h2 className="text-sm font-bold text-slate-950 font-display">
                1. Choose Subscription Package
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {availablePackages.map((pkg) => {
                  const selected = selectedPkg?.id === pkg.id;
                  return (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => setSelectedPkgId(pkg.id)}
                      className={`text-left bg-white border rounded-lg p-4 space-y-2.5 transition-colors ${
                        selected ? 'border-emerald-800 bg-emerald-50/25' : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-slate-950">{pkg.name}</div>
                          <div className="text-[11px] text-slate-500">{pkg.interval}</div>
                        </div>
                        {pkg.isPopular && (
                          <span className="text-[10px] font-semibold uppercase text-emerald-800">
                            Popular
                          </span>
                        )}
                      </div>

                      <div className="text-xl font-bold font-mono-nums text-emerald-800">
                        {formatMoney(pkg.price, pkg.currency)}
                        <span className="text-xs font-sans font-normal text-slate-500"> / {pkg.interval}</span>
                      </div>

                      <div className="text-[11px] text-slate-600 space-y-1 pt-2 border-t border-slate-100">
                        <div>
                          Branches:{' '}
                          <span className="font-mono-nums font-semibold">
                            {pkg.maxBusinessUnits === 0 ? 'Unlimited' : pkg.maxBusinessUnits}
                          </span>{' '}
                          · Users:{' '}
                          <span className="font-mono-nums font-semibold">
                            {pkg.maxUsers === 0 ? 'Unlimited' : pkg.maxUsers}
                          </span>
                        </div>
                        <div>
                          Monthly Docs:{' '}
                          <span className="font-mono-nums font-semibold">
                            {pkg.maxMonthlyDocs === 0 ? 'Unlimited' : pkg.maxMonthlyDocs}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-1 pt-1">
                        {MODULE_LABELS.slice(0, 5).map((m) => (
                          <div key={m.key} className="flex items-center gap-1.5 text-[11px]">
                            {pkg.modules[m.key] ? (
                              <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                            ) : (
                              <XCircle className="w-3 h-3 text-slate-300 shrink-0" />
                            )}
                            <span className={pkg.modules[m.key] ? 'text-slate-700' : 'text-slate-400'}>
                              {m.label}
                            </span>
                          </div>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Renewal Payment Checkout */}
            <form
              onSubmit={handleRenew}
              className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <div className="pb-3 border-b border-slate-200">
                <h2 className="text-sm font-bold text-slate-950 font-display">
                  2. Submit Renewal Payment
                </h2>
                {selectedPkg && (
                  <p className="text-xs text-slate-600 mt-0.5">
                    Selected: <span className="font-semibold text-slate-900">{selectedPkg.name}</span> ·{' '}
                    <span className="font-mono-nums font-bold text-emerald-800">
                      {formatMoney(selectedPkg.price, selectedPkg.currency)}
                    </span>
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">Payment Method</label>
                <div className="grid grid-cols-3 gap-2">
                  {platformSettings.enabledGateways?.card !== false && (
                    <button
                      type="button"
                      onClick={() => setPaidVia('Card')}
                      className={`flex flex-col items-center gap-1 py-2.5 px-2 text-xs font-medium border rounded-md ${
                        paidVia === 'Card'
                          ? 'border-emerald-800 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <CreditCard className="w-4 h-4" />
                      Card (Instant)
                    </button>
                  )}
                  {platformSettings.enabledGateways?.mpesa !== false && (
                    <button
                      type="button"
                      onClick={() => setPaidVia('M-Pesa')}
                      className={`flex flex-col items-center gap-1 py-2.5 px-2 text-xs font-medium border rounded-md ${
                        paidVia === 'M-Pesa'
                          ? 'border-emerald-800 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Smartphone className="w-4 h-4" />
                      M-Pesa
                    </button>
                  )}
                  {platformSettings.enabledGateways?.bankTransfer !== false && (
                    <button
                      type="button"
                      onClick={() => setPaidVia('Bank Transfer')}
                      className={`flex flex-col items-center gap-1 py-2.5 px-2 text-xs font-medium border rounded-md ${
                        paidVia === 'Bank Transfer'
                          ? 'border-emerald-800 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Building2 className="w-4 h-4" />
                      Bank EFT
                    </button>
                  )}
                </div>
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
                  <div className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded p-2.5">
                    Card payments unlock your business workspace immediately upon authorization.
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {platformSettings.paymentInstructions && (
                    <div className="text-[11px] text-slate-700 bg-stone-50 border border-slate-200 rounded p-3 leading-relaxed">
                      {platformSettings.paymentInstructions}
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {paidVia} Transaction / Receipt Reference *
                    </label>
                    <input
                      type="text"
                      required
                      value={txRef}
                      onChange={(e) => setTxRef(e.target.value)}
                      placeholder={paidVia === 'M-Pesa' ? 'e.g. SLQ904K22B' : 'e.g. EFT-KCB-9821'}
                      className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                    />
                  </div>
                  <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded p-2.5">
                    Offline {paidVia} payments enter the Superadmin verification queue and unlock your account once approved.
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !selectedPkg}
                className="w-full py-2.5 px-4 text-xs font-semibold bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
              >
                {submitting
                  ? 'Processing...'
                  : paidVia === 'Card'
                  ? `Pay ${selectedPkg ? formatMoney(selectedPkg.price, selectedPkg.currency) : ''} & Unlock Workspace`
                  : `Submit ${paidVia} Receipt for Approval`}
              </button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
};
