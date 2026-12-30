import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  BarChart3,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import {
  apiFetchSuperadminOverview,
  apiSuperadminAssignSubscription,
  apiSuperadminCreatePackage,
  apiSuperadminCreateTenant,
  apiSuperadminCreateTransaction,
  apiSuperadminDeletePackage,
  apiSuperadminDeleteTenant,
  apiSuperadminImpersonateTenant,
  apiSuperadminResetTenant,
  apiSuperadminReviewTransaction,
  apiSuperadminUpdatePackage,
  apiSuperadminUpdateSettings,
  apiSuperadminUpdateTenantAdmin,
  apiSuperadminUpdateTenantStatus,
  AuthResponse,
} from '../api/client';
import {
  convertCurrencyAmount,
  CurrencyCode,
  DEFAULT_PACKAGE_MODULES,
  formatMoney,
  PackageInterval,
  PackageModules,
  PlatformSettings,
  SubscriptionPackage,
  SubscriptionPaymentMethod,
  SubscriptionStatus,
  SubscriptionTransaction,
  SuperadminOverviewResponse,
  SuperadminTenantSummary,
} from '../types';

type SuperadminNavSection = 'dashboard' | 'businesses' | 'packages' | 'subscriptions' | 'settings';

interface SuperadminConsoleViewProps {
  currentUserDisplayName: string;
  currentUsername: string;
  onImpersonateSuccess: (auth: AuthResponse) => Promise<void>;
  onSignOut: () => void;
}

const STATUS_STYLE: Record<
  SubscriptionStatus,
  { text: string; icon: React.ReactNode }
> = {
  Active: { text: 'text-emerald-700', icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> },
  Trial: { text: 'text-sky-700', icon: <Clock className="w-3.5 h-3.5 text-sky-600" /> },
  Expired: { text: 'text-rose-700', icon: <AlertTriangle className="w-3.5 h-3.5 text-rose-600" /> },
  'Waiting Approval': { text: 'text-amber-700', icon: <Clock className="w-3.5 h-3.5 text-amber-600" /> },
  Inactive: { text: 'text-slate-500', icon: <Ban className="w-3.5 h-3.5 text-slate-400" /> },
};

const MODULE_LABELS: Array<{ key: keyof PackageModules; label: string }> = [
  { key: 'vouchers', label: 'Hotel Vouchers' },
  { key: 'advanceInvoices', label: 'Advance & Tax Invoices' },
  { key: 'statements', label: 'Customer & Supplier Statements' },
  { key: 'clientPortal', label: 'Client Portal' },
  { key: 'fleetDispatch', label: 'Fleet & Dispatch' },
  { key: 'multiCurrency', label: 'Multi-Currency & FX' },
  { key: 'automatedOverdueEmails', label: 'Automated Overdue Emails' },
];

export const SuperadminConsoleView: React.FC<SuperadminConsoleViewProps> = ({
  currentUserDisplayName,
  currentUsername,
  onImpersonateSuccess,
  onSignOut,
}) => {
  const [overview, setOverview] = useState<SuperadminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [section, setSection] = useState<SuperadminNavSection>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [chartCurrency, setChartCurrency] = useState<CurrencyCode>('USD');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Filters
  const [bizSearch, setBizSearch] = useState('');
  const [bizStatusFilter, setBizStatusFilter] = useState<'all' | SubscriptionStatus>('all');
  const [bizPkgFilter, setBizPkgFilter] = useState<string>('all');
  const [txStatusFilter, setTxStatusFilter] = useState<'all' | SubscriptionTransaction['status']>('all');

  // Modals
  const [showCreateBiz, setShowCreateBiz] = useState(false);
  const [creatingBiz, setCreatingBiz] = useState(false);
  const [showBizPass, setShowBizPass] = useState(false);
  const [bizForm, setBizForm] = useState({
    name: '',
    legalName: '',
    branchCode: 'HQ',
    currency: 'USD' as CurrencyCode,
    email: '',
    phone: '',
    taxPin: '',
    poBoxAddress: '',
    packageId: 'growth',
    subscriptionStatus: 'Active' as SubscriptionStatus,
    paidVia: 'Manual/Admin' as SubscriptionPaymentMethod,
    paymentTransactionRef: '',
    amountPaid: 99,
    seedSampleData: false,
    adminPrefix: 'Mr.',
    adminFirstName: '',
    adminLastName: '',
    adminUsername: '',
    adminPassword: '',
    adminConfirmPassword: '',
  });

  const [detailTarget, setDetailTarget] = useState<SuperadminTenantSummary | null>(null);
  const [assignTarget, setAssignTarget] = useState<SuperadminTenantSummary | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [assignForm, setAssignForm] = useState({
    packageId: 'growth',
    status: 'Active' as SubscriptionStatus,
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    paidVia: 'Manual/Admin' as SubscriptionPaymentMethod,
    paymentTransactionRef: '',
    amountPaid: 99,
    notes: '',
  });

  const [resetTarget, setResetTarget] = useState<SuperadminTenantSummary | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resettingPass, setResettingPass] = useState(false);

  const [deleteBizTarget, setDeleteBizTarget] = useState<SuperadminTenantSummary | null>(null);
  const [deletingBiz, setDeletingBiz] = useState(false);

  const [wipeTarget, setWipeTarget] = useState<SuperadminTenantSummary | null>(null);
  const [wipingTenant, setWipingTenant] = useState(false);
  const [wipeForm, setWipeForm] = useState({
    removeSecondaryUsers: true,
    resetAdminPassword: '',
    resetDocumentCounters: true,
    clearSubscriptionHistory: false,
    seedSampleData: false,
    confirmed: false,
  });

  // Package Modal
  const [pkgModalOpen, setPkgModalOpen] = useState(false);
  const [editingPkg, setEditingPkg] = useState<SubscriptionPackage | null>(null);
  const [savingPkg, setSavingPkg] = useState(false);
  const [pkgForm, setPkgForm] = useState({
    name: '',
    description: '',
    price: 99,
    currency: 'USD' as CurrencyCode,
    interval: 'Monthly' as PackageInterval,
    trialDays: 14,
    maxBusinessUnits: 3,
    maxUsers: 12,
    maxMonthlyDocs: 300,
    modules: { ...DEFAULT_PACKAGE_MODULES },
    isActive: true,
    isPopular: false,
  });

  // Add Manual Subscription Payment Modal
  const [showAddTxModal, setShowAddTxModal] = useState(false);
  const [savingTx, setSavingTx] = useState(false);
  const [txForm, setTxForm] = useState({
    tenantId: '',
    packageId: 'growth',
    paidVia: 'Bank Transfer' as SubscriptionPaymentMethod,
    paymentTransactionRef: '',
    amountPaid: 99,
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    status: 'Approved' as 'Approved' | 'Waiting',
    notes: '',
  });

  // Platform Settings Form
  const [settingsForm, setSettingsForm] = useState<PlatformSettings | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetchSuperadminOverview();
      setOverview(data);
      setSettingsForm(data.platformSettings);
    } catch (err) {
      let text = err instanceof Error ? err.message : 'Unable to load Superadmin control plane.';
      try {
        const parsed = JSON.parse(text) as { error?: string; operationType?: string; path?: string; authInfo?: { email?: string } };
        if (parsed && typeof parsed.error === 'string') {
          text = parsed.authInfo?.email
            ? `${parsed.error} (${parsed.operationType || 'read'} on ${parsed.path || 'data'} as ${parsed.authInfo.email})`
            : 'Your sign-in session ended. Please sign in again to open the Superadmin console.';
        }
      } catch {
        // Plain text error message
      }
      setFeedback({ type: 'err', text });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const filteredBusinesses = useMemo(() => {
    if (!overview) return [];
    return overview.tenants.filter((item) => {
      if (bizStatusFilter !== 'all' && item.effectiveStatus !== bizStatusFilter) return false;
      if (bizPkgFilter !== 'all' && item.tenant.packageId !== bizPkgFilter) return false;
      if (!bizSearch.trim()) return true;
      const q = bizSearch.trim().toLowerCase();
      return (
        item.tenant.name.toLowerCase().includes(q) ||
        item.tenant.id.toLowerCase().includes(q) ||
        item.adminUsername.toLowerCase().includes(q) ||
        item.adminEmail.toLowerCase().includes(q)
      );
    });
  }, [overview, bizStatusFilter, bizPkgFilter, bizSearch]);

  const filteredTransactions = useMemo(() => {
    if (!overview) return [];
    return overview.transactions.filter((tx) =>
      txStatusFilter === 'all' ? true : tx.status === txStatusFilter
    );
  }, [overview, txStatusFilter]);

  const openCreateBiz = () => {
    const defaultPkg = overview?.packages[1] || overview?.packages[0];
    setShowBizPass(false);
    setBizForm({
      name: '',
      legalName: '',
      branchCode: 'HQ',
      currency: 'USD',
      email: '',
      phone: '',
      taxPin: '',
      poBoxAddress: '',
      packageId: defaultPkg?.id || 'growth',
      subscriptionStatus: 'Active',
      paidVia: 'Manual/Admin',
      paymentTransactionRef: '',
      amountPaid: defaultPkg?.price ?? 99,
      seedSampleData: false,
      adminPrefix: 'Mr.',
      adminFirstName: '',
      adminLastName: '',
      adminUsername: '',
      adminPassword: '',
      adminConfirmPassword: '',
    });
    setShowCreateBiz(true);
  };

  const handleCreateBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (bizForm.adminPassword !== bizForm.adminConfirmPassword) {
      setFeedback({ type: 'err', text: 'Passwords do not match.' });
      return;
    }
    setCreatingBiz(true);
    try {
      const res = await apiSuperadminCreateTenant({
        ...bizForm,
        name: bizForm.name.trim(),
        legalName: bizForm.legalName.trim() || `${bizForm.name.trim()} Ltd.`,
        voucherAddress: bizForm.poBoxAddress.trim(),
        branchCode: bizForm.branchCode.trim() || 'HQ',
        adminFirstName: bizForm.adminFirstName.trim() || 'Tenant',
        adminLastName: bizForm.adminLastName.trim() || 'Admin',
        adminUsername: bizForm.adminUsername.trim(),
      });
      setShowCreateBiz(false);
      setFeedback({
        type: 'ok',
        text: `Registered "${res.tenant.name}" (${res.tenant.id}) with Tenant Admin @${res.adminUser.username}.`,
      });
      await loadOverview();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to create business.' });
    } finally {
      setCreatingBiz(false);
    }
  };

  const handleToggleBusinessActive = async (item: SuperadminTenantSummary) => {
    setFeedback(null);
    try {
      const isCurrentlyActive = item.tenant.isActive && item.effectiveStatus !== 'Inactive';
      const nextActive = !isCurrentlyActive;
      await apiSuperadminUpdateTenantStatus(item.tenant.id, {
        isActive: nextActive,
        ...(nextActive ? { subscriptionStatus: 'Active' } : {}),
      });
      setFeedback({
        type: 'ok',
        text: `"${item.tenant.name}" has been ${nextActive ? 'Activated' : 'Deactivated'}.`,
      });
      await loadOverview();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to toggle business status.' });
    }
  };

  const openAssignModal = (item: SuperadminTenantSummary) => {
    const pkg = overview?.packages.find((p) => p.id === item.tenant.packageId) || overview?.packages[0];
    const today = new Date().toISOString().slice(0, 10);
    setAssignTarget(item);
    setAssignForm({
      packageId: pkg?.id || item.tenant.packageId,
      status: 'Active',
      startDate: today,
      endDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      paidVia: 'Manual/Admin',
      paymentTransactionRef: '',
      amountPaid: pkg?.price ?? 99,
      notes: '',
    });
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTarget) return;
    setAssigning(true);
    setFeedback(null);
    try {
      await apiSuperadminAssignSubscription(assignTarget.tenant.id, assignForm);
      setAssignTarget(null);
      setFeedback({
        type: 'ok',
        text: `Assigned subscription to "${assignTarget.tenant.name}" through ${assignForm.endDate}.`,
      });
      await loadOverview();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to assign subscription.' });
    } finally {
      setAssigning(false);
    }
  };

  const handleResetAdminPass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget || resetPassword.length < 6) return;
    setResettingPass(true);
    setFeedback(null);
    try {
      await apiSuperadminUpdateTenantAdmin(resetTarget.tenant.id, { newPassword: resetPassword });
      setFeedback({
        type: 'ok',
        text: `Reset password for @${resetTarget.adminUsername} (${resetTarget.tenant.name}).`,
      });
      setResetTarget(null);
      setResetPassword('');
      await loadOverview();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Password reset failed.' });
    } finally {
      setResettingPass(false);
    }
  };

  const handleImpersonate = async (item: SuperadminTenantSummary) => {
    setFeedback(null);
    try {
      const auth = await apiSuperadminImpersonateTenant(item.tenant.id);
      await onImpersonateSuccess(auth);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Impersonation failed.' });
    }
  };

  const handleDeleteBusiness = async () => {
    if (!deleteBizTarget) return;
    setDeletingBiz(true);
    setFeedback(null);
    try {
      await apiSuperadminDeleteTenant(deleteBizTarget.tenant.id);
      setFeedback({ type: 'ok', text: `Deleted "${deleteBizTarget.tenant.name}".` });
      setDeleteBizTarget(null);
      await loadOverview();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setDeletingBiz(false);
    }
  };

  const openWipeModal = (item: SuperadminTenantSummary) => {
    setWipeTarget(item);
    setWipeForm({
      removeSecondaryUsers: true,
      resetAdminPassword: '',
      resetDocumentCounters: true,
      clearSubscriptionHistory: false,
      seedSampleData: false,
      confirmed: false,
    });
  };

  const handleWipeTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wipeTarget || !wipeForm.confirmed) return;
    setWipingTenant(true);
    setFeedback(null);
    try {
      const res = await apiSuperadminResetTenant(wipeTarget.tenant.id, {
        removeSecondaryUsers: wipeForm.removeSecondaryUsers,
        resetAdminPassword: wipeForm.resetAdminPassword.trim() || undefined,
        resetDocumentCounters: wipeForm.resetDocumentCounters,
        clearSubscriptionHistory: wipeForm.clearSubscriptionHistory,
        seedSampleData: wipeForm.seedSampleData,
      });
      const counts = res.erasedCounts || {};
      const totalDocs =
        (counts.contacts || 0) +
        (counts.bookings || 0) +
        (counts.lpos || 0) +
        (counts.vouchers || 0) +
        (counts.invoices || 0) +
        (counts.payments || 0) +
        (counts.tripExpenses || 0) +
        (counts.adjustments || 0);
      setFeedback({
        type: 'ok',
        text: `Reset "${wipeTarget.tenant.name}": erased ${totalDocs} operational record(s) and ${
          counts.secondaryUsers || 0
        } secondary user(s). ${
          wipeForm.seedSampleData ? 'Clean demo dataset re-seeded.' : 'Workspace is blank and ready to start afresh.'
        }`,
      });
      setWipeTarget(null);
      await loadOverview();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to reset tenant workspace.',
      });
    } finally {
      setWipingTenant(false);
    }
  };

  const openPackageModal = (pkg?: SubscriptionPackage) => {
    if (pkg) {
      setEditingPkg(pkg);
      setPkgForm({
        name: pkg.name,
        description: pkg.description,
        price: pkg.price,
        currency: pkg.currency,
        interval: pkg.interval,
        trialDays: pkg.trialDays,
        maxBusinessUnits: pkg.maxBusinessUnits,
        maxUsers: pkg.maxUsers,
        maxMonthlyDocs: pkg.maxMonthlyDocs,
        modules: { ...pkg.modules },
        isActive: pkg.isActive,
        isPopular: pkg.isPopular,
      });
    } else {
      setEditingPkg(null);
      setPkgForm({
        name: '',
        description: '',
        price: 79,
        currency: 'USD',
        interval: 'Monthly',
        trialDays: 14,
        maxBusinessUnits: 2,
        maxUsers: 8,
        maxMonthlyDocs: 200,
        modules: { ...DEFAULT_PACKAGE_MODULES },
        isActive: true,
        isPopular: false,
      });
    }
    setPkgModalOpen(true);
  };

  const handleSavePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPkg(true);
    setFeedback(null);
    try {
      if (editingPkg) {
        await apiSuperadminUpdatePackage(editingPkg.id, pkgForm);
        setFeedback({ type: 'ok', text: `Updated package "${pkgForm.name}".` });
      } else {
        await apiSuperadminCreatePackage(pkgForm);
        setFeedback({ type: 'ok', text: `Created subscription package "${pkgForm.name}".` });
      }
      setPkgModalOpen(false);
      await loadOverview();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save package.' });
    } finally {
      setSavingPkg(false);
    }
  };

  const handleTogglePkgActive = async (pkg: SubscriptionPackage) => {
    setFeedback(null);
    try {
      await apiSuperadminUpdatePackage(pkg.id, { isActive: !pkg.isActive });
      await loadOverview();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update package.' });
    }
  };

  const handleDeletePackage = async (pkg: SubscriptionPackage) => {
    setFeedback(null);
    try {
      await apiSuperadminDeletePackage(pkg.id);
      setFeedback({ type: 'ok', text: `Deleted package "${pkg.name}".` });
      await loadOverview();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Cannot delete package.' });
    }
  };

  const handleReviewTx = async (tx: SubscriptionTransaction, action: 'approve' | 'decline') => {
    setFeedback(null);
    try {
      await apiSuperadminReviewTransaction(tx.id, action);
      setFeedback({
        type: 'ok',
        text: `${action === 'approve' ? 'Approved' : 'Declined'} payment ${tx.paymentTransactionRef} for ${tx.businessName}.`,
      });
      await loadOverview();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to review transaction.' });
    }
  };

  const handleCreateManualTx = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTx(true);
    setFeedback(null);
    try {
      await apiSuperadminCreateTransaction(txForm);
      setShowAddTxModal(false);
      setFeedback({ type: 'ok', text: 'Recorded subscription payment in SaaS earnings ledger.' });
      await loadOverview();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to record payment.' });
    } finally {
      setSavingTx(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsForm) return;
    setSavingSettings(true);
    setFeedback(null);
    try {
      await apiSuperadminUpdateSettings(settingsForm);
      setFeedback({ type: 'ok', text: 'Platform SaaS settings saved.' });
      await loadOverview();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save settings.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const navItems: Array<{ id: SuperadminNavSection; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: 'Superadmin Dashboard', icon: <LayoutDashboard className="w-4 h-4 shrink-0" /> },
    { id: 'businesses', label: 'All Businesses', icon: <Building2 className="w-4 h-4 shrink-0" /> },
    { id: 'packages', label: 'Subscription Packages', icon: <Package className="w-4 h-4 shrink-0" /> },
    { id: 'subscriptions', label: 'Subscriptions & Earnings', icon: <Receipt className="w-4 h-4 shrink-0" /> },
    { id: 'settings', label: 'Superadmin Settings', icon: <Settings className="w-4 h-4 shrink-0" /> },
  ];

  const chartData = overview?.stats.monthlyEarningsChart || [];
  const maxChartVal = Math.max(
    1,
    ...chartData.map((d) => d[chartCurrency] || 0)
  );

  const isSidebarCollapsed = sidebarCollapsed && !mobileMenuOpen;

  return (
    <div className="min-h-screen bg-stone-50 flex">
      {mobileMenuOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          className="md:hidden fixed inset-0 bg-slate-900/40 z-30"
          onClick={() => {
            setMobileMenuOpen(false);
            setSidebarCollapsed(false);
          }}
        />
      )}

      {/* Superadmin Dedicated Left Sidebar */}
      <aside
        className={`bg-slate-950 text-slate-200 flex flex-col border-r border-slate-900 transition-all shrink-0 ${
          isSidebarCollapsed ? 'w-[68px]' : 'w-64 max-w-[82vw]'
        } ${mobileMenuOpen ? 'fixed inset-y-0 left-0 z-40' : 'hidden md:flex'}`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-slate-800">
          {!isSidebarCollapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-md bg-emerald-700 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-white truncate font-display">
                  {overview?.platformSettings.appName || 'Tours & Travels Agency Operations'}
                </div>
                <div className="text-[10px] text-emerald-400 uppercase tracking-wider font-semibold">
                  Control Plane
                </div>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              if (mobileMenuOpen) {
                setMobileMenuOpen(false);
                setSidebarCollapsed(false);
              } else {
                setSidebarCollapsed((c) => !c);
              }
            }}
            className={`p-1.5 text-slate-400 hover:text-white rounded hover:bg-slate-800 ${
              isSidebarCollapsed ? 'mx-auto' : 'ml-auto'
            }`}
            title={mobileMenuOpen ? 'Close Menu' : isSidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            aria-label={mobileMenuOpen ? 'Close Menu' : isSidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
          >
            {isSidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {!isSidebarCollapsed && (
          <div className="p-3 border-b border-slate-800 space-y-1">
            <div className="text-xs font-semibold text-white truncate">{currentUserDisplayName}</div>
            <div className="text-[11px] font-mono-nums text-slate-400 truncate">
              @{currentUsername} · is_superadmin = true
            </div>
            <div className="text-[11px] font-mono-nums text-emerald-400 truncate">
              business_id = null (Platform)
            </div>
          </div>
        )}

        <nav className="flex-1 p-2.5 space-y-1 overflow-y-auto">
          {!isSidebarCollapsed && (
            <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Superadmin
            </div>
          )}
          {navItems.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={isSidebarCollapsed ? item.label : undefined}
                onClick={() => {
                  setSection(item.id);
                  setSidebarCollapsed(false);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-800 text-white'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                {item.icon}
                {!isSidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-800">
          <button
            type="button"
            title={isSidebarCollapsed ? 'Sign Out' : undefined}
            onClick={onSignOut}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-md text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-900"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!isSidebarCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div
        className="flex-1 flex flex-col min-w-0"
        onPointerDownCapture={() => {
          if (sidebarCollapsed) setSidebarCollapsed(false);
          if (mobileMenuOpen) setMobileMenuOpen(false);
        }}
      >
        <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-6 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setSidebarCollapsed(false);
                setMobileMenuOpen((o) => !o);
              }}
              className="md:hidden p-1.5 text-slate-600 hover:text-slate-900"
            >
              <Menu className="w-5 h-5" />
            </button>
            {sidebarCollapsed && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSidebarCollapsed(false);
                }}
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-100 bg-white shrink-0"
                title="Expand Sidebar"
              >
                <ChevronRight className="w-3.5 h-3.5" />
                <span>Menu</span>
              </button>
            )}
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="font-semibold text-slate-950">Superadmin</span>
              <span className="text-slate-300">/</span>
              <span className="text-slate-600 truncate">
                {navItems.find((n) => n.id === section)?.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => void loadOverview()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={openCreateBiz}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Register Business
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto space-y-6">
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

          {/* 1. SUPERADMIN DASHBOARD */}
          {section === 'dashboard' && (
            <div className="space-y-6">
              {/* KPI Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">New Subscriptions</div>
                  <div className="text-2xl font-bold font-mono-nums text-slate-950 mt-1">
                    {overview?.stats.newSubscriptionsThisMonth ?? 0}
                    <span className="text-xs font-normal text-slate-400 ml-1.5">this mo</span>
                  </div>
                  <div className="text-[11px] font-mono-nums text-slate-500 mt-1">
                    {overview?.stats.newSubscriptionsThisYear ?? 0} this year
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">Total SaaS Earnings</div>
                  <div className="mt-1 space-y-0.5">
                    {(['USD', 'KES', 'EUR'] as CurrencyCode[]).map((cur) => {
                      const val = overview?.stats.earningsByCurrency[cur] || 0;
                      if (val === 0 && cur !== 'USD') return null;
                      return (
                        <div key={cur} className="text-lg font-bold font-mono-nums text-emerald-800">
                          {formatMoney(val, cur)}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">Total Active Businesses</div>
                  <div className="text-2xl font-bold font-mono-nums text-emerald-700 mt-1">
                    {overview?.stats.activeBusinesses ?? 0}
                  </div>
                  <div className="text-[11px] font-mono-nums text-slate-500 mt-1">
                    +{overview?.stats.trialBusinesses ?? 0} in trial · {overview?.stats.totalBusinesses ?? 0} total
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">Expired / Suspended</div>
                  <div className="text-2xl font-bold font-mono-nums text-rose-700 mt-1">
                    {overview?.stats.expiredOrInactiveBusinesses ?? 0}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Blocked by lockout middleware
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">Pending Approvals</div>
                  <div className="text-2xl font-bold font-mono-nums text-amber-700 mt-1">
                    {overview?.stats.pendingPaymentsCount ?? 0}
                  </div>
                  <div className="text-[11px] font-mono-nums text-slate-500 mt-1">
                    {Object.entries(overview?.stats.pendingPaymentsByCurrency || {})
                      .map(([c, v]) => formatMoney(v || 0, c as CurrencyCode))
                      .join(' · ') || 'No pending receipts'}
                  </div>
                </div>
              </div>

              {/* Monthly Earnings Chart & Yearly Breakdown */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <BarChart3 className="w-4 h-4 text-emerald-800" />
                      <div>
                        <h3 className="text-sm font-bold text-slate-950 font-display">
                          Monthly SaaS Subscription Earnings
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          Approved subscription collections separated by currency (last 6 months)
                        </p>
                      </div>
                    </div>

                    <select
                      value={chartCurrency}
                      onChange={(e) => setChartCurrency(e.target.value as CurrencyCode)}
                      className="px-2.5 py-1 text-xs font-mono-nums border border-slate-200 rounded-md bg-white"
                    >
                      <option value="USD">USD ($)</option>
                      <option value="KES">KES (KSh)</option>
                      <option value="EUR">EUR (€)</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-6 gap-3 items-end h-44 pt-4 border-t border-slate-100">
                    {chartData.map((pt) => {
                      const val = pt[chartCurrency] || 0;
                      const heightPct = Math.max(4, Math.round((val / maxChartVal) * 100));
                      return (
                        <div key={pt.month} className="flex flex-col items-center justify-end h-full gap-1.5">
                          <div className="text-[11px] font-mono-nums text-slate-700 font-semibold">
                            {val > 0 ? formatMoney(val, chartCurrency) : '—'}
                          </div>
                          <div className="w-full max-w-[44px] bg-stone-100 rounded-t h-28 flex items-end overflow-hidden">
                            <div
                              className="w-full bg-emerald-700 rounded-t transition-all"
                              style={{ height: `${val > 0 ? heightPct : 3}%` }}
                            />
                          </div>
                          <div className="text-[11px] font-mono-nums text-slate-500">{pt.month}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="w-4 h-4 text-emerald-800" />
                    <h3 className="text-sm font-bold text-slate-950 font-display">Yearly Earnings Summary</h3>
                  </div>

                  <div className="space-y-2.5">
                    {(overview?.stats.yearlyEarningsSummary || []).length === 0 ? (
                      <div className="text-xs text-slate-500 py-6 text-center">No approved earnings yet.</div>
                    ) : (
                      overview?.stats.yearlyEarningsSummary.map((yr) => (
                        <div key={yr.year} className="p-3 bg-stone-50 border border-slate-200 rounded-md space-y-1">
                          <div className="flex items-center justify-between text-xs font-bold text-slate-900">
                            <span className="font-mono-nums">{yr.year}</span>
                            <span className="font-mono-nums text-slate-500">{yr.count} subscriptions</span>
                          </div>
                          <div className="flex flex-wrap gap-3 text-xs font-mono-nums text-emerald-800 font-semibold">
                            {yr.USD > 0 && <span>{formatMoney(yr.USD, 'USD')}</span>}
                            {yr.KES > 0 && <span>{formatMoney(yr.KES, 'KES')}</span>}
                            {yr.EUR > 0 && <span>{formatMoney(yr.EUR, 'EUR')}</span>}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Recent Subscription Transactions */}
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-950 font-display">
                    Recent Subscription Transactions
                  </h3>
                  <button
                    type="button"
                    onClick={() => setSection('subscriptions')}
                    className="text-xs font-semibold text-emerald-800 hover:underline"
                  >
                    Open Full Ledger
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                        <th className="text-left py-2.5 px-4">Business</th>
                        <th className="text-left py-2.5 px-4">Package</th>
                        <th className="text-left py-2.5 px-4">Period</th>
                        <th className="text-left py-2.5 px-4">Paid Via / Ref</th>
                        <th className="text-right py-2.5 px-4">Amount</th>
                        <th className="text-left py-2.5 px-4">Status</th>
                        <th className="text-right py-2.5 px-4">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(overview?.transactions || []).slice(0, 6).map((tx) => (
                        <tr key={tx.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-semibold text-slate-900">{tx.businessName}</td>
                          <td className="py-2.5 px-4 text-slate-700">{tx.packageName}</td>
                          <td className="py-2.5 px-4 font-mono-nums text-slate-600">
                            {tx.startDate} → {tx.endDate}
                          </td>
                          <td className="py-2.5 px-4 font-mono-nums text-slate-700">
                            {tx.paidVia} · {tx.paymentTransactionRef}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-nums font-semibold text-slate-900">
                            {formatMoney(tx.amountPaid, tx.currency)}
                          </td>
                          <td className="py-2.5 px-4 font-semibold">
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
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            {tx.status === 'Waiting' ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleReviewTx(tx, 'approve')}
                                  className="px-2 py-1 text-[11px] font-medium bg-emerald-800 text-white rounded hover:bg-emerald-900"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleReviewTx(tx, 'decline')}
                                  className="px-2 py-1 text-[11px] font-medium border border-rose-200 text-rose-700 rounded hover:bg-rose-50"
                                >
                                  Decline
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 2. ALL BUSINESSES (TENANT DIRECTORY & LIFECYCLE) */}
          {section === 'businesses' && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-slate-950 font-display">
                    All Tenant Businesses ({filteredBusinesses.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Every tour and travel agency is strictly isolated by business_id with independent subscriptions, staff accounts, and financial ledgers.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openCreateBiz}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Register New Business
                </button>
              </div>

              <div className="px-5 py-3 bg-stone-50 border-b border-slate-200 flex flex-wrap items-center gap-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={bizSearch}
                    onChange={(e) => setBizSearch(e.target.value)}
                    placeholder="Search business, ID, admin..."
                    className="pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white w-64"
                  />
                </div>
                <select
                  value={bizStatusFilter}
                  onChange={(e) => setBizStatusFilter(e.target.value as 'all' | SubscriptionStatus)}
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                >
                  <option value="all">All Statuses</option>
                  <option value="Active">Active</option>
                  <option value="Trial">Trial</option>
                  <option value="Expired">Expired</option>
                  <option value="Waiting Approval">Waiting Approval</option>
                  <option value="Inactive">Inactive</option>
                </select>
                <select
                  value={bizPkgFilter}
                  onChange={(e) => setBizPkgFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                >
                  <option value="all">All Packages</option>
                  {(overview?.packages || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-medium">
                      <th className="text-left py-2.5 px-4">Business Name / ID</th>
                      <th className="text-left py-2.5 px-4">Owner / Admin</th>
                      <th className="text-left py-2.5 px-4">Package</th>
                      <th className="text-left py-2.5 px-4">Status</th>
                      <th className="text-left py-2.5 px-4">Expiry Date</th>
                      <th className="text-right py-2.5 px-4">Usage (Users / Units / Docs)</th>
                      <th className="text-right py-2.5 px-4">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredBusinesses.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-slate-500">
                          No businesses match your filters.
                        </td>
                      </tr>
                    ) : (
                      filteredBusinesses.map((item) => {
                        const { tenant } = item;
                        const st = STATUS_STYLE[item.effectiveStatus] || STATUS_STYLE.Active;
                        const userCap = tenant.maxUsers === 0 ? '∞' : tenant.maxUsers;
                        const unitCap = tenant.maxBusinessUnits === 0 ? '∞' : tenant.maxBusinessUnits;
                        const docCap = tenant.monthlyDocLimit === 0 ? '∞' : tenant.monthlyDocLimit;
                        return (
                          <tr key={tenant.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-950">{tenant.name}</div>
                              <div className="font-mono-nums text-[11px] text-slate-500">
                                {tenant.id} · {tenant.currency}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-medium text-slate-900">{item.adminDisplayName}</div>
                              <div className="font-mono-nums text-[11px] text-slate-500">
                                @{item.adminUsername} · {tenant.email || item.adminEmail}
                              </div>
                            </td>
                            <td className="py-3 px-4 font-medium text-slate-800">{tenant.packageName}</td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span className={`inline-flex items-center gap-1.5 font-semibold ${st.text}`}>
                                {st.icon}
                                {item.effectiveStatus}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-mono-nums text-slate-700 whitespace-nowrap">
                              {item.effectiveStatus === 'Trial' ? tenant.trialEndsAt : tenant.currentPeriodEnd}
                            </td>
                            <td className="py-3 px-4 text-right font-mono-nums text-slate-700 whitespace-nowrap">
                              {item.activeUsersCount}/{userCap} users · {item.unitsCount}/{unitCap} units ·{' '}
                              {item.monthlyDocsUsed}/{docCap} docs
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setDetailTarget(item)}
                                  className="px-2 py-1 text-[11px] font-medium border border-slate-200 rounded text-slate-700 hover:bg-slate-50"
                                >
                                  Details
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openAssignModal(item)}
                                  className="px-2 py-1 text-[11px] font-medium border border-slate-200 rounded text-slate-700 hover:bg-slate-50"
                                >
                                  Extend Plan
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleImpersonate(item)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-slate-900 text-white rounded hover:bg-slate-800"
                                  title="Login as Business (Impersonate)"
                                >
                                  <LogIn className="w-3 h-3" />
                                  Login As
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleToggleBusinessActive(item)}
                                  className={`px-2 py-1 text-[11px] font-medium border rounded ${
                                    tenant.isActive && item.effectiveStatus !== 'Inactive'
                                      ? 'border-amber-200 text-amber-800 hover:bg-amber-50'
                                      : 'border-emerald-200 text-emerald-800 hover:bg-emerald-50'
                                  }`}
                                >
                                  {tenant.isActive && item.effectiveStatus !== 'Inactive' ? 'Deactivate' : 'Activate'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setResetTarget(item);
                                    setResetPassword('');
                                  }}
                                  className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100"
                                  title="Reset Tenant Admin Password"
                                >
                                  <KeyRound className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openWipeModal(item)}
                                  className="p-1.5 text-amber-700 hover:text-amber-900 rounded hover:bg-amber-50"
                                  title="Reset Account & Erase Tenant Data"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteBizTarget(item)}
                                  className="p-1.5 text-slate-400 hover:text-rose-700 rounded hover:bg-rose-50"
                                  title="Delete Business"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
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
          )}

          {/* 3. SUBSCRIPTION PACKAGES */}
          {section === 'packages' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-slate-950 font-display">
                    Subscription Packages &amp; Module Gates
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Define pricing intervals, resource quotas (0 = unlimited), and active ERP modules per tier.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openPackageModal()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create Package
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {(overview?.packages || []).map((pkg) => (
                  <div
                    key={pkg.id}
                    className={`bg-white border rounded-lg p-5 flex flex-col justify-between space-y-4 ${
                      pkg.isPopular ? 'border-emerald-700' : 'border-slate-200'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-slate-950">{pkg.name}</div>
                          <div className="text-[11px] font-mono-nums text-slate-400">{pkg.id}</div>
                        </div>
                        <div className="text-right text-[11px] font-semibold space-y-0.5">
                          {pkg.isPopular && <div className="text-emerald-700">Popular</div>}
                          <div className={pkg.isActive ? 'text-emerald-700' : 'text-slate-400'}>
                            {pkg.isActive ? 'Active' : 'Inactive'}
                          </div>
                        </div>
                      </div>

                      <div className="text-xl font-bold font-mono-nums text-slate-950">
                        {formatMoney(pkg.price, pkg.currency)}
                        <span className="text-xs font-sans font-normal text-slate-500"> / {pkg.interval}</span>
                      </div>

                      <p className="text-xs text-slate-600">{pkg.description}</p>

                      <div className="pt-2 border-t border-slate-100 space-y-1.5 text-xs">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Business Units</span>
                          <span className="font-mono-nums font-semibold">
                            {pkg.maxBusinessUnits === 0 ? 'Unlimited' : pkg.maxBusinessUnits}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Users Limit</span>
                          <span className="font-mono-nums font-semibold">
                            {pkg.maxUsers === 0 ? 'Unlimited' : pkg.maxUsers}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Monthly Bookings/Invoices</span>
                          <span className="font-mono-nums font-semibold">
                            {pkg.maxMonthlyDocs === 0 ? 'Unlimited' : pkg.maxMonthlyDocs}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Trial Days</span>
                          <span className="font-mono-nums font-semibold">{pkg.trialDays} days</span>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-100 space-y-1">
                        {MODULE_LABELS.map((m) => {
                          const enabled = pkg.modules[m.key];
                          return (
                            <div key={m.key} className="flex items-center justify-between text-[11px]">
                              <span className={enabled ? 'text-slate-800' : 'text-slate-400'}>{m.label}</span>
                              {enabled ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 text-slate-300" />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => openPackageModal(pkg)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded text-slate-700 hover:bg-slate-50"
                      >
                        <Edit3 className="w-3 h-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleTogglePkgActive(pkg)}
                        className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded text-slate-700 hover:bg-slate-50"
                      >
                        {pkg.isActive ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeletePackage(pkg)}
                        className="p-1.5 text-slate-400 hover:text-rose-700 rounded hover:bg-rose-50"
                        title="Delete Package"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 4. BUSINESS SUBSCRIPTIONS & EARNINGS LEDGER */}
          {section === 'subscriptions' && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-slate-950 font-display">
                    Business Subscriptions &amp; SaaS Earnings Ledger
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Approve/Decline pending M-Pesa or Bank Transfer receipts or add manual subscription payments.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const firstTenant = overview?.tenants[0]?.tenant;
                    const firstPkg = overview?.packages[0];
                    setTxForm({
                      tenantId: firstTenant?.id || '',
                      packageId: firstPkg?.id || 'growth',
                      paidVia: 'Bank Transfer',
                      paymentTransactionRef: '',
                      amountPaid: firstPkg?.price ?? 99,
                      startDate: new Date().toISOString().slice(0, 10),
                      endDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
                      status: 'Approved',
                      notes: '',
                    });
                    setShowAddTxModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Subscription Payment
                </button>
              </div>

              <div className="px-5 py-3 bg-stone-50 border-b border-slate-200 flex items-center gap-3">
                <select
                  value={txStatusFilter}
                  onChange={(e) =>
                    setTxStatusFilter(e.target.value as 'all' | SubscriptionTransaction['status'])
                  }
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                >
                  <option value="all">All Payment Statuses</option>
                  <option value="Approved">Approved</option>
                  <option value="Waiting">Waiting Approval</option>
                  <option value="Declined">Declined</option>
                  <option value="Expired">Expired</option>
                </select>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                      <th className="text-left py-2.5 px-4">Business Name</th>
                      <th className="text-left py-2.5 px-4">Package</th>
                      <th className="text-left py-2.5 px-4">Status</th>
                      <th className="text-left py-2.5 px-4">Start / Trial / End</th>
                      <th className="text-left py-2.5 px-4">Paid Via &amp; Ref</th>
                      <th className="text-right py-2.5 px-4">Amount Paid</th>
                      <th className="text-left py-2.5 px-4">Created By</th>
                      <th className="text-right py-2.5 px-4">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTransactions.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-10 text-center text-slate-500">
                          No subscription transactions match this filter.
                        </td>
                      </tr>
                    ) : (
                      filteredTransactions.map((tx) => (
                        <tr key={tx.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-semibold text-slate-900">{tx.businessName}</td>
                          <td className="py-3 px-4 text-slate-700">{tx.packageName}</td>
                          <td className="py-3 px-4 font-semibold whitespace-nowrap">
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
                          <td className="py-3 px-4 font-mono-nums text-slate-600 whitespace-nowrap">
                            {tx.startDate} / {tx.trialEndDate} / {tx.endDate}
                          </td>
                          <td className="py-3 px-4 font-mono-nums text-slate-700">
                            <div>{tx.paidVia}</div>
                            <div className="text-[11px] text-slate-500">{tx.paymentTransactionRef}</div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono-nums font-semibold text-slate-900 whitespace-nowrap">
                            {formatMoney(tx.amountPaid, tx.currency)}
                          </td>
                          <td className="py-3 px-4 text-slate-600">{tx.createdBy}</td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {tx.status === 'Waiting' ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleReviewTx(tx, 'approve')}
                                  className="px-2.5 py-1 text-[11px] font-medium bg-emerald-800 text-white rounded hover:bg-emerald-900"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleReviewTx(tx, 'decline')}
                                  className="px-2.5 py-1 text-[11px] font-medium border border-rose-200 text-rose-700 rounded hover:bg-rose-50"
                                >
                                  Decline
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 5. SUPERADMIN SETTINGS */}
          {section === 'settings' && settingsForm && (
            <form
              onSubmit={handleSaveSettings}
              className="bg-white border border-slate-200 rounded-lg p-6 max-w-3xl space-y-5"
            >
              <div className="pb-3 border-b border-slate-200">
                <h2 className="text-base font-bold text-slate-950 font-display">
                  SaaS Platform Branding, Payment Gateways &amp; Grace Period
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Applies across login, business registration, and expired-subscription renewal screens.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Platform App Name</label>
                  <input
                    type="text"
                    required
                    value={settingsForm.appName}
                    onChange={(e) => setSettingsForm({ ...settingsForm, appName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Default SaaS Currency</label>
                  <select
                    value={settingsForm.defaultCurrency}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, defaultCurrency: e.target.value as CurrencyCode })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="KES">KES (KSh)</option>
                    <option value="EUR">EUR (€)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Support Email</label>
                  <input
                    type="email"
                    value={settingsForm.supportEmail}
                    onChange={(e) => setSettingsForm({ ...settingsForm, supportEmail: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Support Phone</label>
                  <input
                    type="text"
                    value={settingsForm.supportPhone}
                    onChange={(e) => setSettingsForm({ ...settingsForm, supportPhone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Expiry Grace Period (Days)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={settingsForm.gracePeriodDays}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        gracePeriodDays: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Logo URL (Optional)</label>
                  <input
                    type="text"
                    value={settingsForm.logoUrl}
                    onChange={(e) => setSettingsForm({ ...settingsForm, logoUrl: e.target.value })}
                    placeholder="https://..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-700">Enabled Renewal Payment Gateways</label>
                <div className="flex flex-wrap gap-4 text-xs">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsForm.enabledGateways.bankTransfer}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          enabledGateways: {
                            ...settingsForm.enabledGateways,
                            bankTransfer: e.target.checked,
                          },
                        })
                      }
                    />
                    Bank Transfer / EFT (Requires Approval)
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsForm.enabledGateways.mpesa}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          enabledGateways: {
                            ...settingsForm.enabledGateways,
                            mpesa: e.target.checked,
                          },
                        })
                      }
                    />
                    M-Pesa Paybill (Requires Approval)
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsForm.enabledGateways.card}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          enabledGateways: {
                            ...settingsForm.enabledGateways,
                            card: e.target.checked,
                          },
                        })
                      }
                    />
                    Card Checkout (Instant Renewal)
                  </label>
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100">
                <label className="block text-xs font-medium text-slate-700">
                  Demo Access &amp; Onboarding Guide
                </label>
                <div className="flex flex-wrap gap-6 text-xs">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsForm.demoLoginEnabled !== false}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          demoLoginEnabled: e.target.checked,
                        })
                      }
                    />
                    Show &ldquo;Try Demo Account&rdquo; button on sign-in screen
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settingsForm.operationsGuideEnabled !== false}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          operationsGuideEnabled: e.target.checked,
                        })
                      }
                    />
                    Show hanging &ldquo;10-Step Guide&rdquo; button inside workspaces
                  </label>
                </div>
                <p className="text-[11px] text-slate-500">
                  Turn off either toggle anytime and click Save Settings to hide it immediately for all users.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tenant Renewal Payment Instructions
                </label>
                <textarea
                  rows={3}
                  value={settingsForm.paymentInstructions}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, paymentInstructions: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <button
                type="submit"
                disabled={savingSettings}
                className="px-4 py-2.5 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
              >
                {savingSettings ? 'Saving Settings...' : 'Save Platform Settings'}
              </button>
            </form>
          )}
        </main>
      </div>

      {/* Register New Business Modal */}
      {showCreateBiz && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleCreateBusiness}
            className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full p-6 space-y-5 shadow-xl my-8"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-950 font-display">
                Register New Tenant Tour Business
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateBiz(false)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Business Name *</label>
                <input
                  type="text"
                  required
                  value={bizForm.name}
                  onChange={(e) => setBizForm({ ...bizForm, name: e.target.value })}
                  placeholder="e.g. Mara Crown Safaris Ltd."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">HQ Branch Code *</label>
                <input
                  type="text"
                  required
                  maxLength={8}
                  value={bizForm.branchCode}
                  onChange={(e) => setBizForm({ ...bizForm, branchCode: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Subscription Package</label>
                <select
                  value={bizForm.packageId}
                  onChange={(e) => {
                    const pkg = overview?.packages.find((p) => p.id === e.target.value);
                    setBizForm({
                      ...bizForm,
                      packageId: e.target.value,
                      amountPaid: pkg?.price ?? bizForm.amountPaid,
                    });
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  {(overview?.packages || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.currency} {p.price}/{p.interval})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Initial Status</label>
                <select
                  value={bizForm.subscriptionStatus}
                  onChange={(e) =>
                    setBizForm({ ...bizForm, subscriptionStatus: e.target.value as SubscriptionStatus })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  <option value="Active">Active</option>
                  <option value="Trial">Trial</option>
                  <option value="Expired">Expired</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Base Currency</label>
                <select
                  value={bizForm.currency}
                  onChange={(e) => setBizForm({ ...bizForm, currency: e.target.value as CurrencyCode })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  <option value="USD">USD</option>
                  <option value="KES">KES</option>
                  <option value="EUR">EUR</option>
                </select>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-6 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Admin First Name *</label>
                <input
                  type="text"
                  required
                  value={bizForm.adminFirstName}
                  onChange={(e) => setBizForm({ ...bizForm, adminFirstName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Admin Last Name</label>
                <input
                  type="text"
                  value={bizForm.adminLastName}
                  onChange={(e) => setBizForm({ ...bizForm, adminLastName: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Admin Username *</label>
                <input
                  type="text"
                  required
                  value={bizForm.adminUsername}
                  onChange={(e) => setBizForm({ ...bizForm, adminUsername: e.target.value })}
                  placeholder="e.g. mara_admin"
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Password *</label>
                <div className="relative">
                  <input
                    type={showBizPass ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={bizForm.adminPassword}
                    onChange={(e) => setBizForm({ ...bizForm, adminPassword: e.target.value })}
                    className="w-full px-3 py-2 pr-9 text-sm border border-slate-200 rounded-md"
                  />
                  <button
                    type="button"
                    onClick={() => setShowBizPass((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                    tabIndex={-1}
                  >
                    {showBizPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Confirm Password *</label>
                <input
                  type={showBizPass ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={bizForm.adminConfirmPassword}
                  onChange={(e) => setBizForm({ ...bizForm, adminConfirmPassword: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={bizForm.seedSampleData}
                onChange={(e) => setBizForm({ ...bizForm, seedSampleData: e.target.checked })}
              />
              Seed sample tour bookings, vouchers, and invoices
            </label>

            <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowCreateBiz(false)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingBiz}
                className="px-4 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
              >
                {creatingBiz ? 'Creating...' : 'Create Business'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Business View Details Modal */}
      {detailTarget && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-slate-950 font-display">{detailTarget.tenant.name}</h3>
                <div className="text-xs font-mono-nums text-slate-500">{detailTarget.tenant.id}</div>
              </div>
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-slate-500">Package:</span>{' '}
                <span className="font-semibold text-slate-900">{detailTarget.tenant.packageName}</span>
              </div>
              <div>
                <span className="text-slate-500">Status:</span>{' '}
                <span className="font-semibold text-slate-900">{detailTarget.effectiveStatus}</span>
              </div>
              <div>
                <span className="text-slate-500">Admin:</span>{' '}
                <span className="font-mono-nums font-semibold">@{detailTarget.adminUsername}</span>
              </div>
              <div>
                <span className="text-slate-500">Period End:</span>{' '}
                <span className="font-mono-nums">{detailTarget.tenant.currentPeriodEnd}</span>
              </div>
              <div>
                <span className="text-slate-500">Active Users:</span>{' '}
                <span className="font-mono-nums">
                  {detailTarget.activeUsersCount} /{' '}
                  {detailTarget.tenant.maxUsers === 0 ? 'Unlimited' : detailTarget.tenant.maxUsers}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Business Units:</span>{' '}
                <span className="font-mono-nums">
                  {detailTarget.unitsCount} /{' '}
                  {detailTarget.tenant.maxBusinessUnits === 0
                    ? 'Unlimited'
                    : detailTarget.tenant.maxBusinessUnits}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Bookings / Invoices:</span>{' '}
                <span className="font-mono-nums">
                  {detailTarget.bookingsCount} / {detailTarget.invoicesCount}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Vouchers / Contacts:</span>{' '}
                <span className="font-mono-nums">
                  {detailTarget.vouchersCount} / {detailTarget.contactsCount}
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <div className="text-xs font-semibold text-slate-700 mb-2">Enabled Package Modules</div>
              <div className="grid grid-cols-2 gap-1.5 text-xs">
                {MODULE_LABELS.map((m) => (
                  <div key={m.key} className="flex items-center gap-1.5">
                    {detailTarget.tenant.enabledModules?.[m.key] ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-slate-300" />
                    )}
                    <span>{m.label}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  const target = detailTarget;
                  setDetailTarget(null);
                  openWipeModal(target);
                }}
                className="px-3.5 py-2 text-xs font-medium border border-amber-300 text-amber-900 rounded-md hover:bg-amber-50"
              >
                Reset Account &amp; Erase Data
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = detailTarget;
                  setDetailTarget(null);
                  void handleImpersonate(target);
                }}
                className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800"
              >
                Login as Business
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Assign / Extend Subscription Modal */}
      {assignTarget && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleAssignSubmit}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-950 font-display">
                Assign / Extend Subscription — {assignTarget.tenant.name}
              </h3>
              <button
                type="button"
                onClick={() => setAssignTarget(null)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Package</label>
                <select
                  value={assignForm.packageId}
                  onChange={(e) => {
                    const pkg = overview?.packages.find((p) => p.id === e.target.value);
                    setAssignForm({
                      ...assignForm,
                      packageId: e.target.value,
                      amountPaid: pkg?.price ?? assignForm.amountPaid,
                    });
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  {(overview?.packages || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.currency} {p.price} / {p.interval})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                <select
                  value={assignForm.status}
                  onChange={(e) =>
                    setAssignForm({ ...assignForm, status: e.target.value as SubscriptionStatus })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  <option value="Active">Active</option>
                  <option value="Trial">Trial</option>
                  <option value="Expired">Expired</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Paid Via</label>
                <select
                  value={assignForm.paidVia}
                  onChange={(e) =>
                    setAssignForm({ ...assignForm, paidVia: e.target.value as SubscriptionPaymentMethod })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  <option value="Manual/Admin">Manual/Admin</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="M-Pesa">M-Pesa</option>
                  <option value="Card">Card</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Start Date</label>
                <input
                  type="date"
                  value={assignForm.startDate}
                  onChange={(e) => setAssignForm({ ...assignForm, startDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Expiry / End Date</label>
                <input
                  type="date"
                  value={assignForm.endDate}
                  onChange={(e) => setAssignForm({ ...assignForm, endDate: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Amount Paid</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={assignForm.amountPaid}
                  onChange={(e) => setAssignForm({ ...assignForm, amountPaid: Number(e.target.value) || 0 })}
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Transaction Ref</label>
                <input
                  type="text"
                  value={assignForm.paymentTransactionRef}
                  onChange={(e) => setAssignForm({ ...assignForm, paymentTransactionRef: e.target.value })}
                  placeholder="Optional reference"
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setAssignTarget(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={assigning}
                className="px-4 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
              >
                {assigning ? 'Saving...' : 'Save Subscription'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create / Edit Package Modal */}
      {pkgModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSavePackage}
            className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-4 shadow-xl my-8"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-950 font-display">
                {editingPkg ? `Edit Package: ${editingPkg.name}` : 'Create Subscription Package'}
              </h3>
              <button
                type="button"
                onClick={() => setPkgModalOpen(false)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Package Name *</label>
                <input
                  type="text"
                  required
                  value={pkgForm.name}
                  onChange={(e) => setPkgForm({ ...pkgForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Billing Interval</label>
                <select
                  value={pkgForm.interval}
                  onChange={(e) => setPkgForm({ ...pkgForm, interval: e.target.value as PackageInterval })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  <option value="Monthly">Monthly</option>
                  <option value="Quarterly">Quarterly</option>
                  <option value="Yearly">Yearly</option>
                  <option value="Lifetime">Lifetime</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Price</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={pkgForm.price}
                  onChange={(e) => setPkgForm({ ...pkgForm, price: Number(e.target.value) || 0 })}
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Currency</label>
                <select
                  value={pkgForm.currency}
                  onChange={(e) => {
                    const nextCur = e.target.value as CurrencyCode;
                    setPkgForm((prev) => {
                      if (prev.currency === nextCur) return prev;
                      return {
                        ...prev,
                        currency: nextCur,
                        price: convertCurrencyAmount(prev.price, prev.currency, nextCur),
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
                <label className="block text-xs font-medium text-slate-700 mb-1">Trial Days</label>
                <input
                  type="number"
                  min={0}
                  value={pkgForm.trialDays}
                  onChange={(e) => setPkgForm({ ...pkgForm, trialDays: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Max Business Units (0 = unlimited)
                </label>
                <input
                  type="number"
                  min={0}
                  value={pkgForm.maxBusinessUnits}
                  onChange={(e) =>
                    setPkgForm({ ...pkgForm, maxBusinessUnits: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Max Users (0 = unlimited)
                </label>
                <input
                  type="number"
                  min={0}
                  value={pkgForm.maxUsers}
                  onChange={(e) =>
                    setPkgForm({ ...pkgForm, maxUsers: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Max Bookings/Invoices (0 = unlimited)
                </label>
                <input
                  type="number"
                  min={0}
                  value={pkgForm.maxMonthlyDocs}
                  onChange={(e) =>
                    setPkgForm({ ...pkgForm, maxMonthlyDocs: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <input
                  type="text"
                  value={pkgForm.description}
                  onChange={(e) => setPkgForm({ ...pkgForm, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
            </div>

            <div className="bg-stone-50 border border-slate-200 rounded-lg p-3.5 space-y-2">
              <div className="text-xs font-semibold text-slate-800">Included ERP Modules</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                {MODULE_LABELS.map((m) => (
                  <label key={m.key} className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pkgForm.modules[m.key]}
                      onChange={(e) =>
                        setPkgForm({
                          ...pkgForm,
                          modules: { ...pkgForm.modules, [m.key]: e.target.checked },
                        })
                      }
                    />
                    {m.label}
                  </label>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pkgForm.isActive}
                  onChange={(e) => setPkgForm({ ...pkgForm, isActive: e.target.checked })}
                />
                Is Active (Visible to tenants)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pkgForm.isPopular}
                  onChange={(e) => setPkgForm({ ...pkgForm, isPopular: e.target.checked })}
                />
                Mark as Popular / Featured
              </label>
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setPkgModalOpen(false)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPkg}
                className="px-4 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
              >
                {savingPkg ? 'Saving...' : 'Save Package'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Manual Subscription Payment Modal */}
      {showAddTxModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateManualTx}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-950 font-display">Add Subscription Payment</h3>
              <button
                type="button"
                onClick={() => setShowAddTxModal(false)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Business Tenant</label>
                <select
                  value={txForm.tenantId}
                  onChange={(e) => setTxForm({ ...txForm, tenantId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  {(overview?.tenants || []).map((t) => (
                    <option key={t.tenant.id} value={t.tenant.id}>
                      {t.tenant.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Package</label>
                <select
                  value={txForm.packageId}
                  onChange={(e) => {
                    const p = overview?.packages.find((x) => x.id === e.target.value);
                    setTxForm({
                      ...txForm,
                      packageId: e.target.value,
                      amountPaid: p?.price ?? txForm.amountPaid,
                    });
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  {(overview?.packages || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.currency} {p.price})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Paid Via</label>
                <select
                  value={txForm.paidVia}
                  onChange={(e) =>
                    setTxForm({ ...txForm, paidVia: e.target.value as SubscriptionPaymentMethod })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="M-Pesa">M-Pesa</option>
                  <option value="Card">Card</option>
                  <option value="Manual/Admin">Manual/Admin</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                <select
                  value={txForm.status}
                  onChange={(e) => setTxForm({ ...txForm, status: e.target.value as 'Approved' | 'Waiting' })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  <option value="Approved">Approved</option>
                  <option value="Waiting">Waiting Approval</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Amount Paid</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={txForm.amountPaid}
                  onChange={(e) => setTxForm({ ...txForm, amountPaid: Number(e.target.value) || 0 })}
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Payment Ref</label>
                <input
                  type="text"
                  value={txForm.paymentTransactionRef}
                  onChange={(e) => setTxForm({ ...txForm, paymentTransactionRef: e.target.value })}
                  placeholder="EFT / M-Pesa code"
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowAddTxModal(false)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingTx}
                className="px-4 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
              >
                {savingTx ? 'Saving...' : 'Save Payment'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Tenant Admin Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleResetAdminPass}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-950 font-display">
              Reset Tenant Admin Password (@{resetTarget.adminUsername})
            </h3>
            <input
              type="text"
              required
              minLength={6}
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              placeholder="New password (min 6 characters)"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
            />
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resettingPass}
                className="px-4 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md"
              >
                {resettingPass ? 'Updating...' : 'Reset Password'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Account & Erase Tenant Data Modal */}
      {wipeTarget && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleWipeTenant}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl my-8"
          >
            <div className="flex items-start gap-3 pb-3 border-b border-slate-200">
              <RotateCcw className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-bold text-slate-950 font-display">
                  Reset Account &amp; Erase Data — {wipeTarget.tenant.name}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Clear demo bookings, LPOs, vouchers, invoices, payments, and contacts so this tenant can start afresh.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWipeTarget(null)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            <div className="bg-stone-50 border border-slate-200 rounded-md px-3.5 py-2.5 text-xs font-mono-nums text-slate-700">
              Current data: {wipeTarget.bookingsCount} bookings · {wipeTarget.invoicesCount} invoices ·{' '}
              {wipeTarget.vouchersCount} vouchers · {wipeTarget.contactsCount} contacts ·{' '}
              {wipeTarget.usersCount} user(s)
            </div>

            <div className="space-y-2.5 text-xs text-slate-800">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={wipeForm.removeSecondaryUsers}
                  onChange={(e) =>
                    setWipeForm((prev) => ({ ...prev, removeSecondaryUsers: e.target.checked }))
                  }
                  className="mt-0.5"
                />
                <span>
                  <span className="font-semibold">Remove secondary staff &amp; client logins</span>
                  <span className="block text-[11px] text-slate-500">
                    Keeps the primary Tenant Admin (@{wipeTarget.adminUsername}) active and removes extra demo accounts.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={wipeForm.resetDocumentCounters}
                  onChange={(e) =>
                    setWipeForm((prev) => ({ ...prev, resetDocumentCounters: e.target.checked }))
                  }
                  className="mt-0.5"
                />
                <span>
                  <span className="font-semibold">Reset Invoice, LPO, Voucher &amp; Booking sequences to #1</span>
                  <span className="block text-[11px] text-slate-500">
                    Preserves company initials and format preferences while restarting document numbering at 1.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={wipeForm.clearSubscriptionHistory}
                  onChange={(e) =>
                    setWipeForm((prev) => ({ ...prev, clearSubscriptionHistory: e.target.checked }))
                  }
                  className="mt-0.5"
                />
                <span>
                  <span className="font-semibold">Clear tenant subscription transaction history</span>
                  <span className="block text-[11px] text-slate-500">
                    Optional: removes past subscription payment logs for this tenant.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={wipeForm.seedSampleData}
                  onChange={(e) => setWipeForm((prev) => ({ ...prev, seedSampleData: e.target.checked }))}
                  className="mt-0.5"
                />
                <span>
                  <span className="font-semibold">Re-seed clean demo dataset after erasing</span>
                  <span className="block text-[11px] text-slate-500">
                    Leave unchecked to start completely empty for live client onboarding.
                  </span>
                </span>
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                New Primary Admin Password (Optional — leave blank to keep current)
              </label>
              <input
                type="text"
                minLength={6}
                value={wipeForm.resetAdminPassword}
                onChange={(e) => setWipeForm((prev) => ({ ...prev, resetAdminPassword: e.target.value }))}
                placeholder="Min 6 characters (e.g. 123456)"
                className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
              />
            </div>

            <label className="flex items-center gap-2 p-3 rounded-md bg-amber-50 border border-amber-200 text-xs font-medium text-amber-950 cursor-pointer">
              <input
                type="checkbox"
                checked={wipeForm.confirmed}
                onChange={(e) => setWipeForm((prev) => ({ ...prev, confirmed: e.target.checked }))}
              />
              I understand this permanently erases all operational data for {wipeTarget.tenant.name}.
            </label>

            <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setWipeTarget(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={wipingTenant || !wipeForm.confirmed}
                className="px-4 py-2 text-xs font-medium bg-amber-700 text-white rounded-md hover:bg-amber-800 disabled:opacity-50"
              >
                {wipingTenant ? 'Resetting Workspace...' : 'Reset Account & Erase Data'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Business Modal */}
      {deleteBizTarget && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-bold text-slate-950 font-display">Delete Business Tenant?</h3>
                <p className="text-xs text-slate-600 mt-1">
                  Permanently deletes <span className="font-semibold">{deleteBizTarget.tenant.name}</span> (
                  <span className="font-mono-nums text-slate-900">{deleteBizTarget.tenant.id}</span>) and all of its isolated data.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteBizTarget(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingBiz}
                onClick={() => void handleDeleteBusiness()}
                className="px-4 py-2 text-xs font-medium bg-rose-700 text-white rounded-md hover:bg-rose-800"
              >
                {deletingBiz ? 'Deleting...' : 'Delete Business'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
