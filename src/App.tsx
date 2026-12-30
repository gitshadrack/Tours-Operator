import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  LogOut,
  MailWarning,
  Menu,
  Receipt,
  RefreshCw,
  Settings,
  ShieldCheck,
  Undo2,
  Users,
  WifiOff,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  apiFetchBootstrap,
  apiFetchLiveFxRates,
  apiRestoreSession,
  apiSendOverdueEmail,
  apiSignOut,
  apiStopImpersonation,
  apiSuperadminUpdateTenantStatus,
  AuthResponse,
  clearOfflineSnapshot,
  isDemoMode,
  LiveFxRatesResponse,
  loadOfflineSnapshot,
  setAuthToken,
  setOnUnauthorizedHandler,
  SUPERADMIN_EMAIL,
  SubscriptionStateInfo,
} from './api/client';
import { auth } from './firebase';
import { AppLaunchLoader } from './components/AppLaunchLoader';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OperationsGuideWidget } from './components/OperationsGuideWidget';
import { PWAInstallButton } from './components/PWAInstallButton';
import { REPORT_MENU_ITEMS, ReportId } from './components/reports/reportTypes';
import { WorkspaceOnboarding } from './components/WorkspaceOnboarding';

import {
  AppPermission,
  Booking,
  BookingRequest,
  canAccessSection,
  Contact,
  EmailLog,
  ErpUser,
  formatMoney,
  Invoice,
  LedgerAdjustment,
  LocalPurchaseOrder,
  Payment,
  PaymentMethod,
  PlatformSettings,
  ROLE_LABELS,
  setLiveFxRates,
  SubscriptionPackage,
  SubscriptionTransaction,
  Tenant,
  TripExpense,
  UserRole,
  Voucher,
} from './types';
import { getTenantLogoPath } from './utils/pdfExport';
import { applyTenantAppearance } from './utils/theme';

const BookingsWorkspace = React.lazy(() =>
  import('./components/BookingsWorkspace').then((m) => ({ default: m.BookingsWorkspace }))
);
const ContactsWorkspace = React.lazy(() =>
  import('./components/ContactsWorkspace').then((m) => ({ default: m.ContactsWorkspace }))
);
const CustomerPortalView = React.lazy(() =>
  import('./components/CustomerPortalView').then((m) => ({ default: m.CustomerPortalView }))
);
const InvoicesWorkspace = React.lazy(() =>
  import('./components/InvoicesWorkspace').then((m) => ({ default: m.InvoicesWorkspace }))
);
const LposWorkspace = React.lazy(() =>
  import('./components/LposWorkspace').then((m) => ({ default: m.LposWorkspace }))
);
const OverdueNotificationsView = React.lazy(() =>
  import('./components/OverdueNotificationsView').then((m) => ({
    default: m.OverdueNotificationsView,
  }))
);
const ReportsHubView = React.lazy(() =>
  import('./components/ReportsHubView').then((m) => ({ default: m.ReportsHubView }))
);
const SubscriptionAndAgencyView = React.lazy(() =>
  import('./components/SubscriptionAndAgencyView').then((m) => ({
    default: m.SubscriptionAndAgencyView,
  }))
);
const SubscriptionExpiredView = React.lazy(() =>
  import('./components/SubscriptionExpiredView').then((m) => ({
    default: m.SubscriptionExpiredView,
  }))
);
const SuperadminConsoleView = React.lazy(() =>
  import('./components/SuperadminConsoleView').then((m) => ({ default: m.SuperadminConsoleView }))
);
const UsersManagementView = React.lazy(() =>
  import('./components/UsersManagementView').then((m) => ({ default: m.UsersManagementView }))
);
const VouchersWorkspace = React.lazy(() =>
  import('./components/VouchersWorkspace').then((m) => ({ default: m.VouchersWorkspace }))
);

const WorkspaceSuspenseFallback = () => (
  <div className="bg-white border border-slate-200 rounded-lg p-10 flex items-center justify-center gap-3 text-xs text-slate-600">
    <RefreshCw className="w-4 h-4 animate-spin text-emerald-700" />
    <span>Loading workspace module...</span>
  </div>
);

type NavSection =
  | 'dashboard'
  | 'contacts'
  | 'bookings'
  | 'lpos'
  | 'vouchers'
  | 'invoices'
  | 'reports'
  | 'overdue'
  | 'users'
  | 'portal'
  | 'settings';

function AppShell() {
  const [currentUser, setCurrentUser] = useState<ErpUser | null>(null);
  const [activeTenant, setActiveTenant] = useState<Tenant | null>(null);
  const [impersonatedBy, setImpersonatedBy] = useState<ErpUser | null>(null);
  const [subscriptionState, setSubscriptionState] = useState<SubscriptionStateInfo | null>(null);
  const [availablePackages, setAvailablePackages] = useState<SubscriptionPackage[]>([]);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings | null>(null);
  const [myTransactions, setMyTransactions] = useState<SubscriptionTransaction[]>([]);
  const [liveFxInfo, setLiveFxInfo] = useState<LiveFxRatesResponse | null>(null);
  const [fxRefreshing, setFxRefreshing] = useState(false);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [restoringSession, setRestoringSession] = useState<boolean>(true);
  const [bootLoaderActive, setBootLoaderActive] = useState(true);
  const [bootLoaderExiting, setBootLoaderExiting] = useState(false);
  const [loginLoaderActive, setLoginLoaderActive] = useState(false);
  const [loginLoaderExiting, setLoginLoaderExiting] = useState(false);
  const [loginBrandName, setLoginBrandName] = useState('Tours & Travels Agency Operations');
  const loginLoaderTimerRef = useRef<number | null>(null);
  const loginExitTimerRef = useRef<number | null>(null);
  const manualSignOutRef = useRef(false);
  const hasActiveUserRef = useRef(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [loadWarnings, setLoadWarnings] = useState<string[]>([]);
  const [offlineCachedAt, setOfflineCachedAt] = useState<string | null>(null);
  const [registeringNewBusiness, setRegisteringNewBusiness] = useState(false);

  const [activeBranchCode, setActiveBranchCode] = useState<string>('ATS');

  // Tenant-scoped datasets
  const [tenantUsers, setTenantUsers] = useState<ErpUser[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [bookingRequests, setBookingRequests] = useState<BookingRequest[]>([]);
  const [lpos, setLpos] = useState<LocalPurchaseOrder[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [tripExpenses, setTripExpenses] = useState<TripExpense[]>([]);
  const [adjustments, setAdjustments] = useState<LedgerAdjustment[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailLog[]>([]);

  // Navigation & Cross-Module Prefills
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [portalInvoiceId, setPortalInvoiceId] = useState<string | null>(null);
  const [reportsMenuOpen, setReportsMenuOpen] = useState(false);
  const [usersMenuOpen, setUsersMenuOpen] = useState(false);
  const [activeReportId, setActiveReportId] = useState<ReportId>('hub');
  const [statementContactId, setStatementContactId] = useState<string | null>(null);
  const [reportPaymentMethodFilter, setReportPaymentMethodFilter] = useState<'ALL' | PaymentMethod>('ALL');
  const [focusInvoiceId, setFocusInvoiceId] = useState<string | null>(null);
  const [focusVoucherId, setFocusVoucherId] = useState<string | null>(null);
  const [focusBookingId, setFocusBookingId] = useState<string | null>(null);
  const [focusLpoId, setFocusLpoId] = useState<string | null>(null);
  const [prefillVoucherBooking, setPrefillVoucherBooking] = useState<Booking | null>(null);
  const [prefillInvoiceBooking, setPrefillInvoiceBooking] = useState<Booking | null>(null);
  const [prefillLpoBooking, setPrefillLpoBooking] = useState<Booking | null>(null);
  const [prefillLpoForVoucher, setPrefillLpoForVoucher] = useState<LocalPurchaseOrder | null>(null);
  const [prefillLpoForInvoice, setPrefillLpoForInvoice] = useState<LocalPurchaseOrder | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const invId = params.get('invoice');
    if (invId) setPortalInvoiceId(invId);
  }, []);

  useEffect(() => {
    const exitTimer = window.setTimeout(() => {
      setBootLoaderExiting(true);
    }, 2700);
    const bootTimer = window.setTimeout(() => {
      setBootLoaderActive(false);
    }, 3020);
    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(bootTimer);
      if (loginLoaderTimerRef.current !== null) {
        window.clearTimeout(loginLoaderTimerRef.current);
      }
      if (loginExitTimerRef.current !== null) {
        window.clearTimeout(loginExitTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    applyTenantAppearance(activeTenant?.appearance || null);
  }, [
    activeTenant?.id,
    activeTenant?.appearance?.palette,
    activeTenant?.appearance?.fontFamily,
    activeTenant?.appearance?.fontSize,
    activeTenant?.appearance?.fontStyle,
    activeTenant?.appearance?.iconStyle,
  ]);

  const applyBootstrapData = useCallback((data: Awaited<ReturnType<typeof apiFetchBootstrap>>) => {
    setCurrentUser(data.user);
    setActiveTenant(data.tenant);
    setImpersonatedBy(data.impersonatedBy || null);
    setSubscriptionState(data.subscriptionState);
    setAvailablePackages(data.availablePackages || []);
    setPlatformSettings(data.platformSettings || null);
    setMyTransactions(data.myTransactions || []);
    setContacts(data.contacts);
    setBookings(data.bookings);
    setBookingRequests(data.bookingRequests);
    setLpos(data.lpos || []);
    setInvoices(data.invoices);
    setVouchers(data.vouchers);
    setPayments(data.payments);
    setTripExpenses(data.tripExpenses);
    setAdjustments(data.adjustments);
    setEmailLogs(data.emailLogs);
    setTenantUsers(data.users);
    setLoadWarnings(data.loadWarnings || []);
  }, []);

  const refreshBootstrap = useCallback(async () => {
    try {
      const data = await apiFetchBootstrap();
      setOfflineCachedAt(null);
      applyBootstrapData(data);
    } catch (err) {
      const isOfflineErr =
        (typeof navigator !== 'undefined' && !navigator.onLine) || err instanceof TypeError;
      if (isOfflineErr) {
        const cached = loadOfflineSnapshot(currentUser?.id, activeTenant?.id);
        if (cached) {
          applyBootstrapData(cached.data);
          setOfflineCachedAt(cached.cachedAt);
          return;
        }
      }
      throw err;
    }
  }, [applyBootstrapData, currentUser?.id, activeTenant?.id]);

  const handleAuthSuccess = useCallback(
    async (auth: AuthResponse, options?: { showLoginLoader?: boolean }) => {
      const shouldShowLoginLoader = options?.showLoginLoader !== false;
      if (shouldShowLoginLoader) {
        if (loginLoaderTimerRef.current !== null) {
          window.clearTimeout(loginLoaderTimerRef.current);
        }
        if (loginExitTimerRef.current !== null) {
          window.clearTimeout(loginExitTimerRef.current);
        }
        setLoginBrandName(auth.tenant?.name || 'Tours & Travels Agency Operations');
        setLoginLoaderExiting(false);
        setLoginLoaderActive(true);
        loginExitTimerRef.current = window.setTimeout(() => {
          setLoginLoaderExiting(true);
          loginExitTimerRef.current = null;
        }, 2700);
        loginLoaderTimerRef.current = window.setTimeout(() => {
          setLoginLoaderActive(false);
          setLoginLoaderExiting(false);
          loginLoaderTimerRef.current = null;
        }, 3020);
      }

      setSessionNotice(null);
      manualSignOutRef.current = false;
      hasActiveUserRef.current = true;
      setAuthToken(auth.token);
      setCurrentUser(auth.user);
      setActiveTenant(auth.tenant);
      setImpersonatedBy(auth.impersonatedBy || null);
      setRegisteringNewBusiness(false);
      if (auth.user.role === 'superadmin') {
        setSubscriptionState(null);
        setAvailablePackages([]);
        setPlatformSettings(null);
        setMyTransactions([]);
        setContacts([]);
        setBookings([]);
        setBookingRequests([]);
        setLpos([]);
        setInvoices([]);
        setVouchers([]);
        setPayments([]);
        setTripExpenses([]);
        setAdjustments([]);
        setEmailLogs([]);
        setTenantUsers([]);
        setLoadingWorkspace(false);
        return;
      }
      setLoadingWorkspace(true);
      try {
        await refreshBootstrap();
        if (auth.user.role === 'client') {
          setActiveSection('portal');
        } else {
          setActiveSection('dashboard');
        }
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [refreshBootstrap]
  );

  const refreshLiveFx = useCallback(
    async (baseCur: 'USD' | 'KES' | 'EUR', forceRefresh = false) => {
      setFxRefreshing(true);
      try {
        const res = await apiFetchLiveFxRates(baseCur, forceRefresh);
        setLiveFxRates(res);
        setLiveFxInfo(res);
      } catch {
        // Keep last live or fallback rate
      } finally {
        setFxRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    if (currentUser) {
      void refreshLiveFx(activeTenant?.currency || 'USD', false);
    }
  }, [currentUser, activeTenant?.id, activeTenant?.currency, refreshLiveFx]);

  const handleStopImpersonation = useCallback(async () => {
    try {
      const authRes = await apiStopImpersonation();
      await handleAuthSuccess(authRes, { showLoginLoader: false });
    } catch (err) {
      setImpersonatedBy(null);
      setSessionNotice(
        err instanceof Error
          ? err.message
          : 'Only the verified platform superadmin account can access the platform console.'
      );
    }
  }, [handleAuthSuccess]);

  const clearWorkspaceState = useCallback(() => {
    if (loginLoaderTimerRef.current !== null) {
      window.clearTimeout(loginLoaderTimerRef.current);
      loginLoaderTimerRef.current = null;
    }
    if (loginExitTimerRef.current !== null) {
      window.clearTimeout(loginExitTimerRef.current);
      loginExitTimerRef.current = null;
    }
    setLoginLoaderActive(false);
    setLoginLoaderExiting(false);
    setAuthToken(null);
    setLiveFxRates(null);
    setLiveFxInfo(null);
    setCurrentUser(null);
    setActiveTenant(null);
    setImpersonatedBy(null);
    setSubscriptionState(null);
    setAvailablePackages([]);
    setPlatformSettings(null);
    setMyTransactions([]);
    setContacts([]);
    setBookings([]);
    setBookingRequests([]);
    setLpos([]);
    setInvoices([]);
    setVouchers([]);
    setPayments([]);
    setTripExpenses([]);
    setAdjustments([]);
    setEmailLogs([]);
    setTenantUsers([]);
    setLoadWarnings([]);
    setOfflineCachedAt(null);
    clearOfflineSnapshot();
    setRegisteringNewBusiness(false);
    setActiveSection('dashboard');
  }, []);

  const handleSignOut = useCallback(() => {
    manualSignOutRef.current = true;
    hasActiveUserRef.current = false;
    setSessionNotice(null);
    void apiSignOut().catch(() => undefined);
    clearWorkspaceState();
  }, [clearWorkspaceState]);

  useEffect(() => {
    setOnUnauthorizedHandler((msg) => {
      clearWorkspaceState();
      setSessionNotice(msg || 'Session expired or invalid. Please log in again.');
    });
    return () => setOnUnauthorizedHandler(null);
  }, [clearWorkspaceState]);

  useEffect(() => {
    let cancelled = false;
    let initialResolved = false;
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (cancelled) return;
      if (initialResolved) {
        if (!fbUser) {
          const wasSignedIn = hasActiveUserRef.current;
          const wasManual = manualSignOutRef.current;
          manualSignOutRef.current = false;
          hasActiveUserRef.current = false;
          if (wasSignedIn) {
            clearWorkspaceState();
            if (!wasManual) {
              setSessionNotice('Your sign-in session ended. Please sign in again.');
            }
          }
        }
        return;
      }
      initialResolved = true;
      if (isDemoMode()) {
        apiRestoreSession()
          .then(async (authRes) => {
            if (!cancelled) {
              await handleAuthSuccess(authRes, { showLoginLoader: false });
            }
          })
          .finally(() => {
            if (!cancelled) {
              setRestoringSession(false);
            }
          });
        return;
      }
      if (!fbUser) {
        setRestoringSession(false);
        return;
      }
      if (!fbUser.emailVerified) {
        setRestoringSession(false);
        return;
      }
      apiRestoreSession()
        .then(async (authRes) => {
          if (!cancelled) {
            await handleAuthSuccess(authRes, { showLoginLoader: false });
          }
        })
        .catch((err) => {
          if (!cancelled) {
            const msg = err instanceof Error ? err.message : '';
            if (msg === 'NO_WORKSPACE') {
              return;
            }
            const isOfflineErr =
              (typeof navigator !== 'undefined' && !navigator.onLine) || err instanceof TypeError;
            if (isOfflineErr) {
              const cached = loadOfflineSnapshot();
              if (cached) {
                applyBootstrapData(cached.data);
                setOfflineCachedAt(cached.cachedAt);
                setActiveSection(cached.data.user.role === 'client' ? 'portal' : 'dashboard');
              }
            }
          }
        })
        .finally(() => {
          if (!cancelled) {
            setRestoringSession(false);
          }
        });
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [handleAuthSuccess, applyBootstrapData, clearWorkspaceState]);

  const activeRole: UserRole = currentUser?.role || 'reservations';
  const activePermissions: AppPermission[] = useMemo(
    () => currentUser?.permissions || [],
    [currentUser?.permissions]
  );

  // Filter business units permitted for the signed-in user
  const allowedUnits = useMemo(() => {
    const units = Array.isArray(activeTenant?.businessUnits) ? activeTenant.businessUnits : [];
    if (!activeTenant || units.length === 0) return [];
    const allowedCodes = Array.isArray(currentUser?.allowedUnitCodes) ? currentUser.allowedUnitCodes : ['ALL'];
    if (!currentUser || allowedCodes.length === 0 || allowedCodes.includes('ALL')) {
      return units;
    }
    const allowedSet = new Set(allowedCodes);
    const matched = units.filter((u) => allowedSet.has(u.code));
    return matched.length > 0 ? matched : units;
  }, [activeTenant, currentUser]);

  useEffect(() => {
    if (allowedUnits.length > 0) {
      setActiveBranchCode((prev) =>
        allowedUnits.some((b) => b.code === prev)
          ? prev
          : currentUser?.defaultUnitCode && allowedUnits.some((b) => b.code === currentUser.defaultUnitCode)
          ? currentUser.defaultUnitCode
          : allowedUnits[0].code
      );
    }
  }, [allowedUnits, currentUser?.defaultUnitCode]);

  const isSectionAllowedByModule = useCallback(
    (section: NavSection): boolean => {
      if (!activeTenant?.enabledModules) return true;
      if (section === 'vouchers') return activeTenant.enabledModules.vouchers !== false;
      if (section === 'invoices') return activeTenant.enabledModules.advanceInvoices !== false;
      if (section === 'portal') return activeTenant.enabledModules.clientPortal !== false;
      return true;
    },
    [activeTenant?.enabledModules]
  );

  useEffect(() => {
    if (currentUser && activeTenant && currentUser.role !== 'client' && currentUser.role !== 'superadmin') {
      if (
        !canAccessSection(activeRole, activeSection, activePermissions) ||
        !isSectionAllowedByModule(activeSection)
      ) {
        const firstAllowed = (
          ['dashboard', 'bookings', 'contacts', 'lpos', 'vouchers', 'invoices', 'reports', 'overdue', 'users', 'settings', 'portal'] as NavSection[]
        ).find(
          (sec) => canAccessSection(activeRole, sec, activePermissions) && isSectionAllowedByModule(sec)
        );
        setActiveSection(firstAllowed || 'dashboard');
      }
    }
  }, [currentUser, activeTenant, activeRole, activePermissions, activeSection, isSectionAllowedByModule]);

  const sendOverdueReminder = useCallback(
    async (inv: Invoice) => {
      if (!currentUser || !activeTenant) return;
      const balance = Math.max(0, inv.totalDue - inv.paidAmount);
      const portalUrl = `${window.location.origin}/?portal=1&tenant=${encodeURIComponent(activeTenant.id)}&invoice=${encodeURIComponent(inv.id)}`;

      await apiSendOverdueEmail({
        invoiceId: inv.id,
        recipientEmail: inv.customerEmail,
        customerName: inv.customerName,
        invoiceNo: inv.invoiceNo,
        lpoNo: inv.lpoNo,
        amountDueLabel: formatMoney(balance, inv.currency),
        dueDate: inv.dueDate,
        portalUrl,
        agencyName: activeTenant.name,
        agencyEmail: activeTenant.email,
        agencyPhone: activeTenant.phone,
      });

      await refreshBootstrap();
    },
    [currentUser, activeTenant, refreshBootstrap]
  );

  const runBatchReminders = useCallback(
    async (targets: Invoice[]): Promise<number> => {
      let sent = 0;
      for (const inv of targets) {
        await sendOverdueReminder(inv);
        sent += 1;
      }
      return sent;
    },
    [sendOverdueReminder]
  );

  const monthlyDocsUsed = useMemo(() => {
    const monthPrefix = new Date().toISOString().slice(0, 7);
    const monthBookings = bookings.filter((b) =>
      String(b.createdAt || b.startDate || '').startsWith(monthPrefix)
    ).length;
    const monthInvoices = invoices.filter((i) =>
      String(i.createdAt || i.issueDate || '').startsWith(monthPrefix)
    ).length;
    return monthBookings + monthInvoices;
  }, [bookings, invoices]);

  const operatorClientContacts = useMemo(
    () => contacts.filter((c) => c.type === 'client'),
    [contacts]
  );

  const activeLoaderOverlay =
    bootLoaderActive || (restoringSession && !currentUser) ? (
      <AppLaunchLoader
        mode="launch"
        brandTitle={activeTenant?.name || 'Tours & Travels Agency Operations'}
        exiting={bootLoaderExiting && !(restoringSession && !currentUser)}
      />
    ) : loginLoaderActive ? (
      <AppLaunchLoader
        mode="login"
        brandTitle={loginBrandName}
        exiting={loginLoaderExiting && !loadingWorkspace}
      />
    ) : loadingWorkspace && activeTenant ? (
      <AppLaunchLoader
        mode="login"
        brandTitle={activeTenant.name}
      />
    ) : null;

  // Signed-Out Gate -> Login & Business Registration Wizard
  if (!currentUser || !activeTenant) {
    return (
      <>
        <WorkspaceOnboarding
          initialMode="login"
          sessionNotice={sessionNotice}
          onAuthSuccess={(auth) => void handleAuthSuccess(auth, { showLoginLoader: true })}
        />
        {activeLoaderOverlay}
      </>
    );
  }

  // Registering an additional business tenant from inside Settings
  if (registeringNewBusiness) {
    return (
      <>
        <WorkspaceOnboarding
          initialMode="register"
          onAuthSuccess={(auth) => void handleAuthSuccess(auth, { showLoginLoader: true })}
          onCancelRegister={() => setRegisteringNewBusiness(false)}
        />
        {activeLoaderOverlay}
      </>
    );
  }

  if (loadingWorkspace) {
    return activeLoaderOverlay;
  }

  const isVerifiedSuperadmin = Boolean(
    auth.currentUser?.emailVerified &&
      auth.currentUser.email?.toLowerCase() === SUPERADMIN_EMAIL
  );

  // Platform Superadmin Gate -> Multi-Tenant Business Registration & Subscription Enforcement Console
  if (currentUser.role === 'superadmin' && isVerifiedSuperadmin) {
    return (
      <>
        <Suspense fallback={<WorkspaceSuspenseFallback />}>
          <SuperadminConsoleView
            currentUserDisplayName={currentUser.displayName}
            currentUsername={currentUser.username}
            onImpersonateSuccess={handleAuthSuccess}
            onSignOut={handleSignOut}
          />
        </Suspense>
        {activeLoaderOverlay}
      </>
    );
  }

  // Subscription Expiry / Deactivation Lockout Gate
  if (subscriptionState?.isLocked && platformSettings) {
    const canReturnToSuperadmin = isVerifiedSuperadmin;
    return (
      <>
        <Suspense fallback={<WorkspaceSuspenseFallback />}>
          <SubscriptionExpiredView
            tenant={activeTenant}
            currentUser={currentUser}
            impersonatedBy={impersonatedBy}
            subscriptionState={subscriptionState}
            availablePackages={availablePackages}
            platformSettings={platformSettings}
            onRefresh={refreshBootstrap}
            onStopImpersonation={canReturnToSuperadmin ? handleStopImpersonation : undefined}
            onSuperadminActivate={
              canReturnToSuperadmin
                ? async () => {
                    await apiSuperadminUpdateTenantStatus(activeTenant.id, {
                      isActive: true,
                      subscriptionStatus: 'Active',
                    });
                    await refreshBootstrap();
                  }
                : undefined
            }
            onSignOut={handleSignOut}
          />
        </Suspense>
        {activeLoaderOverlay}
      </>
    );
  }

  // Client Role Gate -> Strictly Scoped Read-Only Client Self-Service Portal
  if (currentUser.role === 'client') {
    return (
      <div className="min-h-screen bg-stone-50">
        {impersonatedBy && isVerifiedSuperadmin && (
          <div className="no-print bg-slate-950 text-white px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs border-b border-slate-800">
            <div>
              Impersonating <span className="font-semibold text-emerald-400">{activeTenant.name}</span> as{' '}
              <span className="font-mono-nums">@{currentUser.username}</span> (Superadmin: @{impersonatedBy.username})
            </div>
            <button
              type="button"
              onClick={() => void handleStopImpersonation()}
              className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-700 hover:bg-emerald-600 text-white rounded font-medium"
            >
              <Undo2 className="w-3.5 h-3.5" />
              Return to Superadmin
            </button>
          </div>
        )}
        <header className="no-print bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={getTenantLogoPath(activeTenant.id, activeTenant.logoUrl)}
              alt={activeTenant.name}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded object-contain border border-slate-200 p-0.5 bg-white shrink-0"
            />
            <span className="text-base font-bold text-slate-950 font-display truncate">
              {activeTenant.name} — Client Self-Service Portal
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton />
            <span className="text-xs text-slate-600 hidden sm:inline">
              {currentUser.displayName} ({currentUser.username})
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              className="px-3.5 py-1.5 text-xs font-medium border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Sign Out
            </button>
          </div>
        </header>
        <main className="max-w-6xl mx-auto p-6">
          <Suspense fallback={<WorkspaceSuspenseFallback />}>
            <CustomerPortalView
              userUid={currentUser.id}
              userEmail={currentUser.email || ''}
              userContactId={currentUser.contactId}
              tenant={activeTenant}
              clientContacts={contacts}
              bookings={bookings}
              invoices={invoices}
              payments={payments}
              bookingRequests={bookingRequests}
              initialTenantId={activeTenant.id}
              initialInvoiceId={portalInvoiceId}
              onRefresh={refreshBootstrap}
            />
          </Suspense>
        </main>
        {activeLoaderOverlay}
      </div>
    );
  }

  const navItems: Array<{ id: NavSection; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4 shrink-0" /> },
    { id: 'contacts', label: 'Contacts', icon: <Users className="w-4 h-4 shrink-0" /> },
    { id: 'bookings', label: 'Bookings & Dates', icon: <CalendarDays className="w-4 h-4 shrink-0" /> },
    { id: 'lpos', label: 'LPOs (Purchase Orders)', icon: <ClipboardList className="w-4 h-4 shrink-0" /> },
    { id: 'vouchers', label: 'Hotel Vouchers', icon: <FileText className="w-4 h-4 shrink-0" /> },
    { id: 'invoices', label: 'Invoices', icon: <Receipt className="w-4 h-4 shrink-0" /> },
    { id: 'reports', label: 'Reports & Statements', icon: <FileSpreadsheet className="w-4 h-4 shrink-0" /> },
    { id: 'overdue', label: 'Overdue Alerts', icon: <MailWarning className="w-4 h-4 shrink-0" /> },
    { id: 'users', label: 'User Management', icon: <ShieldCheck className="w-4 h-4 shrink-0" /> },
    { id: 'portal', label: 'Client Portal', icon: <CreditCard className="w-4 h-4 shrink-0" /> },
    { id: 'settings', label: 'Settings & Plans', icon: <Settings className="w-4 h-4 shrink-0" /> },
  ];

  const visibleNav = navItems.filter(
    (item) => canAccessSection(activeRole, item.id, activePermissions) && isSectionAllowedByModule(item.id)
  );
  const allowedReportItems = REPORT_MENU_ITEMS.filter((r) => {
    if (r.id === 'statements' && activeTenant.enabledModules?.statements === false) return false;
    if (r.id === 'suppliers_vouchers' && activeTenant.enabledModules?.vouchers === false) return false;
    if (r.id === 'sales_invoices' && activeTenant.enabledModules?.advanceInvoices === false) return false;
    if (activeRole === 'reservations') {
      return r.id === 'sales_invoices' || r.id === 'suppliers_vouchers' || r.id === 'bookings';
    }
    if (activeRole === 'driver_guide') {
      return r.id === 'bookings' || r.id === 'suppliers_vouchers';
    }
    return true;
  });
  const activeReportLabel =
    activeReportId === 'hub'
      ? 'Reports Hub'
      : REPORT_MENU_ITEMS.find((r) => r.id === activeReportId)?.label || 'Reports';
  const sectionLabel =
    activeSection === 'reports'
      ? `Reports / ${activeReportLabel}`
      : activeSection === 'users'
      ? 'User Management / Users'
      : navItems.find((n) => n.id === activeSection)?.label || 'Dashboard';
  const canDelete = activeRole === 'admin';
  const roleDisplayLabel =
    activeRole === 'custom' && currentUser.customRoleName
      ? currentUser.customRoleName
      : ROLE_LABELS[activeRole];

  const isSidebarCollapsed = sidebarCollapsed && !mobileMenuOpen;
  const isPlatformOwner = isVerifiedSuperadmin;

  return (
    <div className="min-h-screen bg-stone-50 flex">
      {mobileMenuOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          className="no-print md:hidden fixed inset-0 bg-slate-900/40 z-30"
          onClick={() => {
            setMobileMenuOpen(false);
            setSidebarCollapsed(false);
          }}
        />
      )}

      {/* Collapsible Left ERP Sidebar */}
      <aside
        className={`no-print bg-slate-950 text-slate-200 flex flex-col border-r border-slate-900 transition-all shrink-0 ${
          isSidebarCollapsed ? 'w-[68px]' : 'w-64 max-w-[82vw]'
        } ${mobileMenuOpen ? 'fixed inset-y-0 left-0 z-40' : 'hidden md:flex'}`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-slate-800">
          {!isSidebarCollapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={getTenantLogoPath(activeTenant.id, activeTenant.logoUrl)}
                alt="Logo"
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded object-contain bg-white p-0.5 shrink-0"
              />
              <span className="text-sm font-bold text-white truncate font-display">
                {activeTenant.name}
              </span>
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

        {/* Active Signed-In User & Business Context */}
        {!isSidebarCollapsed && (
          <div className="p-3 border-b border-slate-800 space-y-1">
            <div className="text-xs font-semibold text-white truncate">{currentUser.displayName}</div>
            <div className="text-[11px] text-slate-400 truncate font-mono-nums">
              @{currentUser.username} · {roleDisplayLabel}
            </div>
            <div className="text-[11px] text-emerald-400 truncate">
              Tenant: {activeTenant.id}
            </div>
          </div>
        )}

        {/* Navigation Links */}
        <nav className="flex-1 p-2.5 space-y-1 overflow-y-auto">
          {visibleNav.map((item) => {
            const active = activeSection === item.id;
            if (item.id === 'reports') {
              return (
                <div key={item.id} className="space-y-1">
                  <button
                    type="button"
                    title={isSidebarCollapsed ? item.label : undefined}
                    onClick={() => {
                      if (isSidebarCollapsed) {
                        setSidebarCollapsed(false);
                        setReportsMenuOpen(true);
                        setActiveSection('reports');
                        setActiveReportId('hub');
                      } else {
                        setReportsMenuOpen((open) => !open);
                      }
                    }}
                    aria-expanded={reportsMenuOpen}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-emerald-800 text-white'
                        : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      {item.icon}
                      {!isSidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!isSidebarCollapsed &&
                      (reportsMenuOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                      ))}
                  </button>

                  {!isSidebarCollapsed && reportsMenuOpen && (
                    <div className="ml-4 pl-3 border-l border-slate-800 space-y-0.5 py-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveReportId('hub');
                          setStatementContactId(null);
                          setReportPaymentMethodFilter('ALL');
                          setActiveSection('reports');
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded text-[11px] font-medium transition-colors truncate ${
                          active && activeReportId === 'hub'
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-white hover:bg-slate-900'
                        }`}
                      >
                        All Reports (Hub)
                      </button>
                      {allowedReportItems.map((rep) => (
                        <button
                          key={rep.id}
                          type="button"
                          onClick={() => {
                            setActiveReportId(rep.id);
                            if (rep.id !== 'statements') setStatementContactId(null);
                            setReportPaymentMethodFilter('ALL');
                            setActiveSection('reports');
                            setMobileMenuOpen(false);
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded text-[11px] font-medium transition-colors truncate ${
                            active && activeReportId === rep.id
                              ? 'bg-slate-800 text-white'
                              : 'text-slate-400 hover:text-white hover:bg-slate-900'
                          }`}
                        >
                          {rep.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            }

            if (item.id === 'users') {
              return (
                <div key={item.id} className="space-y-1">
                  <button
                    type="button"
                    title={isSidebarCollapsed ? item.label : undefined}
                    onClick={() => {
                      if (isSidebarCollapsed) {
                        setSidebarCollapsed(false);
                        setUsersMenuOpen(true);
                        setActiveSection('users');
                      } else {
                        setUsersMenuOpen((open) => !open);
                        setActiveSection('users');
                      }
                    }}
                    aria-expanded={usersMenuOpen}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-emerald-800 text-white'
                        : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      {item.icon}
                      {!isSidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!isSidebarCollapsed &&
                      (usersMenuOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                      ))}
                  </button>

                  {!isSidebarCollapsed && usersMenuOpen && (
                    <div className="ml-4 pl-3 border-l border-slate-800 space-y-0.5 py-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSection('users');
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded text-[11px] font-medium transition-colors truncate ${
                          active
                            ? 'bg-slate-800 text-white'
                            : 'text-slate-400 hover:text-white hover:bg-slate-900'
                        }`}
                      >
                        Users ({tenantUsers.length})
                      </button>
                    </div>
                  )}
                </div>
              );
            }

            return (
              <button
                key={item.id}
                type="button"
                title={isSidebarCollapsed ? item.label : undefined}
                onClick={() => {
                  setActiveSection(item.id);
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

        <div className="p-3 border-t border-slate-800 space-y-1">
          {isPlatformOwner && (
            <button
              type="button"
              title={isSidebarCollapsed ? 'Superadmin Console' : undefined}
              onClick={() => void handleStopImpersonation()}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-md text-xs font-medium text-emerald-400 hover:text-emerald-200 hover:bg-slate-900"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              {!isSidebarCollapsed && <span>Superadmin Console</span>}
            </button>
          )}
          <button
            type="button"
            title={isSidebarCollapsed ? 'Sign Out' : undefined}
            onClick={handleSignOut}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-md text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-900"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!isSidebarCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <div
        className="flex-1 flex flex-col min-w-0"
        onPointerDownCapture={() => {
          if (sidebarCollapsed) setSidebarCollapsed(false);
          if (mobileMenuOpen) setMobileMenuOpen(false);
        }}
      >
        {isDemoMode() && (
          <div className="no-print bg-emerald-950 text-emerald-50 px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs border-b border-emerald-900 shrink-0">
            <div>
              <span className="font-semibold text-white">Demo Mode</span>
              <span className="mx-2 text-emerald-400">·</span>
              Exploring sample safari data — changes stay in your browser session and never affect live records.
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="px-3 py-1 bg-white text-emerald-950 hover:bg-emerald-50 rounded font-semibold whitespace-nowrap"
            >
              Exit Demo
            </button>
          </div>
        )}
        {impersonatedBy && isVerifiedSuperadmin && (
          <div className="no-print bg-slate-950 text-white px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs border-b border-slate-800 shrink-0">
            <div>
              Impersonating <span className="font-semibold text-emerald-400">{activeTenant.name}</span> as{' '}
              <span className="font-mono-nums">@{currentUser.username}</span> (Superadmin: @{impersonatedBy.username})
            </div>
            <button
              type="button"
              onClick={() => void handleStopImpersonation()}
              className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-700 hover:bg-emerald-600 text-white rounded font-medium"
            >
              <Undo2 className="w-3.5 h-3.5" />
              Return to Superadmin
            </button>
          </div>
        )}
        {/* Top Bar Contract */}
        <header className="no-print h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8 shrink-0">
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
              <span className="font-semibold text-slate-900 truncate">{activeTenant.name}</span>
              <span className="text-slate-300">/</span>
              <span className="text-slate-600 truncate">{sectionLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {isPlatformOwner && !impersonatedBy && (
              <button
                type="button"
                onClick={() => void handleStopImpersonation()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold border border-emerald-200 bg-emerald-50 text-emerald-900 rounded-md hover:bg-emerald-100 whitespace-nowrap shrink-0"
                title="Switch to Platform Superadmin Console"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Superadmin</span>
              </button>
            )}
            <PWAInstallButton />
            {/* Live Real-Time FX Ticker */}
            {activeTenant.enabledModules?.multiCurrency !== false && liveFxInfo && (
              <div className="hidden lg:flex items-center gap-2 text-[11px] font-mono-nums text-slate-600 border-r border-slate-200 pr-3">
                <span>
                  {activeTenant.currency === 'USD'
                    ? `1 USD = ${liveFxInfo.rates.KES.toFixed(2)} KES · 1 EUR = ${liveFxInfo.inverseToBase.EUR.toFixed(3)} USD`
                    : activeTenant.currency === 'KES'
                    ? `1 USD = ${liveFxInfo.inverseToBase.USD.toFixed(2)} KES · 1 EUR = ${liveFxInfo.inverseToBase.EUR.toFixed(2)} KES`
                    : `1 EUR = ${liveFxInfo.rates.USD.toFixed(3)} USD · 1 EUR = ${liveFxInfo.rates.KES.toFixed(2)} KES`}
                </span>
                <button
                  type="button"
                  disabled={fxRefreshing}
                  onClick={() => void refreshLiveFx(activeTenant.currency, true)}
                  title={`Refresh live FX rates (${liveFxInfo.provider} · ${liveFxInfo.updatedAt})`}
                  className="p-1 text-emerald-800 hover:bg-emerald-50 rounded"
                >
                  <RefreshCw className={`w-3 h-3 ${fxRefreshing ? 'animate-spin' : ''}`} />
                </button>
              </div>
            )}

            {/* Business Unit / Branch Switcher (Scoped to Allowed Branches) */}
            <div className="hidden sm:flex items-center gap-1.5 text-xs">
              <Building2 className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={activeBranchCode}
                onChange={(e) => setActiveBranchCode(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md bg-white text-slate-800"
              >
                {allowedUnits.map((bu) => (
                  <option key={bu.code} value={bu.code}>
                    {bu.code} — {bu.name}
                  </option>
                ))}
              </select>
            </div>

            {canAccessSection(activeRole, 'invoices', activePermissions) &&
              activeTenant.enabledModules?.advanceInvoices !== false && (
              <button
                type="button"
                onClick={() => setActiveSection('invoices')}
                className="px-3.5 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 whitespace-nowrap shrink-0"
              >
                + Issue Invoice
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto space-y-5">
          {loadWarnings.length > 0 && (
            <div className="no-print bg-rose-50 border border-rose-200 rounded-lg px-4 py-3 text-xs text-rose-950 space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-semibold">
                      Could not load some workspace data from Firestore
                    </div>
                    <div className="text-rose-800">
                      Workspace: <span className="font-mono-nums font-medium">{activeTenant.id}</span> · Signed in:{' '}
                      <span className="font-medium">{auth.currentUser?.email || currentUser.email}</span> · Role:{' '}
                      <span className="font-mono-nums font-medium">{currentUser.role}</span> · Active:{' '}
                      <span className="font-medium">{currentUser.isActive === false ? 'No' : 'Yes'}</span> · Verified:{' '}
                      <span className="font-medium">{auth.currentUser?.emailVerified ? 'Yes' : 'No'}</span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshBootstrap()}
                  className="px-2.5 py-1 font-semibold border border-rose-300 bg-white text-rose-900 rounded hover:bg-rose-100 whitespace-nowrap"
                >
                  Retry Sync
                </button>
              </div>
              <ul className="list-disc list-inside space-y-0.5 text-[11px] font-mono-nums text-rose-900 pl-6">
                {loadWarnings.slice(0, 6).map((w, idx) => (
                  <li key={`${idx}-${w.slice(0, 24)}`} className="break-words">
                    {w}
                  </li>
                ))}
                {loadWarnings.length > 6 && (
                  <li>…and {loadWarnings.length - 6} more collection(s) failed to load.</li>
                )}
              </ul>
            </div>
          )}
          {offlineCachedAt && (
            <div className="no-print bg-amber-50 border border-amber-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
              <div className="inline-flex items-center gap-2">
                <WifiOff className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>
                  <span className="font-semibold">Offline Read-Only Snapshot:</span> Viewing data cached{' '}
                  <span className="font-mono-nums">
                    {offlineCachedAt.slice(0, 10)} {offlineCachedAt.slice(11, 16)}
                  </span>
                  . Reconnect to save new changes.
                </span>
              </div>
              <button
                type="button"
                onClick={() => void refreshBootstrap()}
                className="px-2.5 py-1 font-semibold border border-amber-300 bg-white rounded hover:bg-amber-100 whitespace-nowrap"
              >
                Retry Sync
              </button>
            </div>
          )}
          {(subscriptionState?.effectiveStatus === 'Trial' ||
            subscriptionState?.effectiveStatus === 'Waiting Approval') && (
            <div className="no-print bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
              <div>
                <span className="font-semibold">
                  {subscriptionState.effectiveStatus === 'Waiting Approval'
                    ? 'Subscription Renewal Pending Approval:'
                    : `Trial Plan Active (${activeTenant.packageName}):`}
                </span>{' '}
                {subscriptionState.effectiveStatus === 'Waiting Approval'
                  ? 'Your renewal payment is awaiting Platform Superadmin verification.'
                  : `Trial ends ${activeTenant.trialEndsAt || activeTenant.currentPeriodEnd || 'soon'}. Upgrade anytime under Settings & Plans -> My Subscription.`}
              </div>
              {canAccessSection(activeRole, 'settings', activePermissions) && (
                <button
                  type="button"
                  onClick={() => setActiveSection('settings')}
                  className="px-3 py-1.5 font-semibold bg-amber-900 text-white rounded hover:bg-amber-950 whitespace-nowrap"
                >
                  My Subscription
                </button>
              )}
            </div>
          )}
          <Suspense fallback={<WorkspaceSuspenseFallback />}>
          {activeSection === 'dashboard' && (
            <DashboardView
              key={activeTenant.id}
              tenant={activeTenant}
              invoices={invoices}
              vouchers={vouchers}
              bookings={bookings}
              payments={payments}
              tripExpenses={tripExpenses}
              adjustments={adjustments}
              canAccess={{
                contacts: canAccessSection(activeRole, 'contacts', activePermissions),
                bookings: canAccessSection(activeRole, 'bookings', activePermissions),
                lpos: canAccessSection(activeRole, 'lpos', activePermissions),
                vouchers:
                  canAccessSection(activeRole, 'vouchers', activePermissions) &&
                  isSectionAllowedByModule('vouchers'),
                invoices:
                  canAccessSection(activeRole, 'invoices', activePermissions) &&
                  isSectionAllowedByModule('invoices'),
                reports: canAccessSection(activeRole, 'reports', activePermissions),
                overdue: canAccessSection(activeRole, 'overdue', activePermissions),
                portal:
                  canAccessSection(activeRole, 'portal', activePermissions) &&
                  isSectionAllowedByModule('portal'),
              }}
              onOpenInvoices={() => setActiveSection('invoices')}
              onOpenInvoice={(id) => {
                setFocusInvoiceId(id);
                setActiveSection('invoices');
              }}
              onOpenVouchers={() => setActiveSection('vouchers')}
              onOpenVoucher={(id) => {
                setFocusVoucherId(id);
                setActiveSection('vouchers');
              }}
              onOpenBookings={() => setActiveSection('bookings')}
              onOpenBooking={(id) => {
                setFocusBookingId(id);
                setActiveSection('bookings');
              }}
              onOpenContacts={() => setActiveSection('contacts')}
              onOpenLpos={() => setActiveSection('lpos')}
              onOpenStatements={() => {
                setReportsMenuOpen(true);
                setReportPaymentMethodFilter('ALL');
                setActiveReportId('aging');
                setActiveSection('reports');
              }}
              onOpenReports={(rid, method) => {
                setReportsMenuOpen(true);
                setReportPaymentMethodFilter(method || 'ALL');
                setActiveReportId(rid || 'hub');
                setActiveSection('reports');
              }}
              onOpenOverdue={() => setActiveSection('overdue')}
              onOpenPortalPreview={(inv) => {
                setPortalInvoiceId(inv.id);
                setActiveSection('portal');
              }}
            />
          )}

          {activeSection === 'contacts' && (
            <ContactsWorkspace
              key={activeTenant.id}
              tenant={activeTenant}
              userUid={currentUser.id}
              contacts={contacts}
              bookings={bookings}
              lpos={lpos}
              invoices={invoices}
              payments={payments}
              vouchers={vouchers}
              tripExpenses={tripExpenses}
              adjustments={adjustments}
              canDelete={canDelete}
              onViewStatement={(c) => {
                setReportsMenuOpen(true);
                setStatementContactId(c.id);
                setActiveReportId('statements');
                setActiveSection('reports');
              }}
              onRefresh={refreshBootstrap}
            />
          )}

          {activeSection === 'bookings' && (
            <BookingsWorkspace
              key={activeTenant.id}
              tenant={activeTenant}
              activeBranchCode={activeBranchCode}
              userUid={currentUser.id}
              bookings={bookings}
              bookingRequests={bookingRequests}
              contacts={contacts}
              vouchers={vouchers}
              invoices={invoices}
              payments={payments}
              lpos={lpos}
              tripExpenses={tripExpenses}
              adjustments={adjustments}
              canDelete={canDelete}
              focusBookingId={focusBookingId}
              onClearFocus={() => setFocusBookingId(null)}
              onIssueVoucher={(b) => {
                setPrefillVoucherBooking(b);
                setActiveSection('vouchers');
              }}
              onIssueInvoice={(b) => {
                setPrefillInvoiceBooking(b);
                setActiveSection('invoices');
              }}
              onIssueLpo={(b) => {
                setPrefillLpoBooking(b);
                setActiveSection('lpos');
              }}
              onRefresh={refreshBootstrap}
            />
          )}

          {activeSection === 'lpos' && (
            <LposWorkspace
              key={activeTenant.id}
              tenant={activeTenant}
              activeBranchCode={activeBranchCode}
              userUid={currentUser.id}
              userDisplayName={currentUser.displayName}
              lpos={lpos}
              bookings={bookings}
              contacts={contacts}
              invoices={invoices}
              canDelete={canDelete}
              prefillBooking={prefillLpoBooking}
              onClearPrefill={() => setPrefillLpoBooking(null)}
              focusLpoId={focusLpoId}
              onClearFocus={() => setFocusLpoId(null)}
              onConvertToVoucher={(lpo) => {
                setPrefillLpoForVoucher(lpo);
                setActiveSection('vouchers');
              }}
              onConvertToInvoice={(lpo) => {
                setPrefillLpoForInvoice(lpo);
                setActiveSection('invoices');
              }}
              onRefresh={refreshBootstrap}
            />
          )}

          {activeSection === 'vouchers' && (
            <VouchersWorkspace
              key={activeTenant.id}
              tenant={activeTenant}
              activeBranchCode={activeBranchCode}
              userUid={currentUser.id}
              vouchers={vouchers}
              invoices={invoices}
              contacts={contacts}
              bookings={bookings}
              prefillBooking={prefillVoucherBooking}
              onClearPrefill={() => setPrefillVoucherBooking(null)}
              prefillLpo={prefillLpoForVoucher}
              onClearPrefillLpo={() => setPrefillLpoForVoucher(null)}
              focusVoucherId={focusVoucherId}
              onClearFocus={() => setFocusVoucherId(null)}
              monthlyDocsUsed={monthlyDocsUsed}
              onNavigatePlans={() => setActiveSection('settings')}
              onRefresh={refreshBootstrap}
            />
          )}

          {activeSection === 'invoices' && (
            <InvoicesWorkspace
              key={activeTenant.id}
              tenant={activeTenant}
              activeBranchCode={activeBranchCode}
              userUid={currentUser.id}
              invoices={invoices}
              payments={payments}
              contacts={contacts}
              bookings={bookings}
              prefillBooking={prefillInvoiceBooking}
              onClearPrefill={() => setPrefillInvoiceBooking(null)}
              prefillLpo={prefillLpoForInvoice}
              onClearPrefillLpo={() => setPrefillLpoForInvoice(null)}
              focusInvoiceId={focusInvoiceId}
              onClearFocus={() => setFocusInvoiceId(null)}
              monthlyDocsUsed={monthlyDocsUsed}
              canDelete={canDelete}
              onOpenPortalPreview={(inv) => {
                setPortalInvoiceId(inv.id);
                setActiveSection('portal');
              }}
              onSendReminder={sendOverdueReminder}
              onNavigatePlans={() => setActiveSection('settings')}
              onRefresh={refreshBootstrap}
            />
          )}

          {activeSection === 'reports' && (
            <ReportsHubView
              key={activeTenant.id}
              tenant={activeTenant}
              userUid={currentUser.id}
              userRole={activeRole}
              contacts={contacts}
              invoices={invoices}
              payments={payments}
              vouchers={vouchers}
              bookings={bookings}
              tripExpenses={tripExpenses}
              adjustments={adjustments}
              initialReportId={activeReportId}
              initialContactId={statementContactId}
              initialPaymentMethodFilter={reportPaymentMethodFilter}
              onReportChange={(rid) => {
                setActiveReportId(rid);
                setReportPaymentMethodFilter('ALL');
                setReportsMenuOpen(true);
              }}
              onOpenInvoice={(id) => {
                setFocusInvoiceId(id);
                setActiveSection('invoices');
              }}
              onOpenVoucher={(id) => {
                setFocusVoucherId(id);
                setActiveSection('vouchers');
              }}
              onOpenBooking={(id) => {
                setFocusBookingId(id);
                setActiveSection('bookings');
              }}
              onRefresh={refreshBootstrap}
            />
          )}

          {activeSection === 'overdue' && (
            <OverdueNotificationsView
              key={activeTenant.id}
              tenant={activeTenant}
              invoices={invoices}
              emailLogs={emailLogs}
              onSendReminder={sendOverdueReminder}
              onRunBatchReminders={runBatchReminders}
              onNavigatePlans={() => setActiveSection('settings')}
              onRefresh={refreshBootstrap}
            />
          )}

          {activeSection === 'users' && (
            <UsersManagementView
              key={activeTenant.id}
              tenant={activeTenant}
              currentUser={currentUser}
              users={tenantUsers}
              contacts={contacts}
              onRefresh={refreshBootstrap}
            />
          )}

          {activeSection === 'portal' && (
            <CustomerPortalView
              userUid={currentUser.id}
              userEmail={currentUser.email || ''}
              tenant={activeTenant}
              clientContacts={operatorClientContacts}
              bookings={bookings}
              invoices={invoices}
              payments={payments}
              bookingRequests={bookingRequests}
              initialTenantId={activeTenant.id}
              initialInvoiceId={portalInvoiceId}
              isOperatorPreview={true}
              onExitPortal={() => setActiveSection('dashboard')}
              onRefresh={refreshBootstrap}
            />
          )}

          {activeSection === 'settings' && (
            <SubscriptionAndAgencyView
              key={activeTenant.id}
              tenant={activeTenant}
              users={tenantUsers}
              monthlyDocsUsed={monthlyDocsUsed}
              subscriptionState={subscriptionState}
              availablePackages={availablePackages}
              platformSettings={platformSettings}
              myTransactions={myTransactions}
              onOpenUsersManagement={() => {
                setUsersMenuOpen(true);
                setActiveSection('users');
              }}
              onRefresh={refreshBootstrap}
            />
          )}
          </Suspense>
        </main>
      </div>
      {platformSettings?.operationsGuideEnabled !== false && (
        <OperationsGuideWidget
          userId={currentUser.id}
          activeSection={activeSection}
          canAccess={(section) =>
            canAccessSection(activeRole, section, activePermissions) && isSectionAllowedByModule(section)
          }
          onNavigate={(section) => {
            setActiveSection(section);
            if (section === 'reports') setReportsMenuOpen(true);
            if (section === 'users') setUsersMenuOpen(true);
          }}
        />
      )}
      {activeLoaderOverlay}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
