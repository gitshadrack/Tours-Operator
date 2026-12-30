import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import {
  apiAcceptInvite,
  apiDiscoverWorkspaces,
  apiEnterDemoMode,
  apiEnterTenantWorkspace,
  apiFetchPublicPlatform,
  apiInitializeAlohaWorkspace,
  apiRegisterBusiness,
  apiRegisterWithEmail,
  apiSendPasswordReset,
  apiSendVerificationEmail,
  apiSignInWithEmail,
  apiSignInWithGoogle,
  apiSignOut,
  setActiveTenantId,
  SUPERADMIN_EMAIL,
  type AuthResponse,
  type PendingWorkspaceInvite,
  type WorkspaceDiscoveryResult,
} from '../api/client';
import { auth } from '../firebase';
import { CurrencyCode, PlatformSettings, SubscriptionPackage, SUBSCRIPTION_PLANS } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface WorkspaceOnboardingProps {
  initialMode?: 'login' | 'register';
  sessionNotice?: string | null;
  onAuthSuccess: (auth: AuthResponse) => void;
  onCancelRegister?: () => void;
}

export const WorkspaceOnboarding: React.FC<WorkspaceOnboardingProps> = ({
  initialMode = 'login',
  sessionNotice = null,
  onAuthSuccess,
  onCancelRegister,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'signup' | 'forgot'>(initialMode);
  const [publicPackages, setPublicPackages] = useState<SubscriptionPackage[]>([]);
  const [platformInfo, setPlatformInfo] = useState<PlatformSettings | null>(null);
  const [discovery, setDiscovery] = useState<WorkspaceDiscoveryResult | null>(null);
  const [checkingWorkspaces, setCheckingWorkspaces] = useState(false);

  // Email/Password Auth State
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccessMsg, setAuthSuccessMsg] = useState<string | null>(null);

  // Register New Business / Tenant wizard state
  const [companyName, setCompanyName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [branchCode, setBranchCode] = useState('HQ');
  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const [phone, setPhone] = useState('');
  const [agencyEmail, setAgencyEmail] = useState('');
  const [poBoxAddress, setPoBoxAddress] = useState('');
  const [taxPin, setTaxPin] = useState('');
  const [selectedPackageId, setSelectedPackageId] = useState<string>('growth');
  const [seedSampleData, setSeedSampleData] = useState(false);
  const [adminPrefix, setAdminPrefix] = useState('Mr.');
  const [adminFirstName, setAdminFirstName] = useState('');
  const [adminLastName, setAdminLastName] = useState('');
  const [adminUsername, setAdminUsername] = useState('');
  const [registering, setRegistering] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);

  useEffect(() => {
    apiFetchPublicPlatform()
      .then((res) => {
        setPlatformInfo(res.platformSettings);
        setPublicPackages(res.packages);
        if (res.packages.length > 0) {
          const popular = res.packages.find((p) => p.isPopular) || res.packages[0];
          setSelectedPackageId(popular.id);
        }
      })
      .catch(() => {
        // Fallback silently to default plan metadata
      });
  }, []);

  const runDiscovery = useCallback(async () => {
    if (!auth.currentUser) {
      setDiscovery(null);
      return;
    }
    setCheckingWorkspaces(true);
    setAuthError(null);
    try {
      const res = await apiDiscoverWorkspaces(auth.currentUser);
      setDiscovery(res);
      if (res.firebaseUser.email && !agencyEmail) {
        setAgencyEmail(res.firebaseUser.email);
      }
      if (!adminFirstName && res.firebaseUser.displayName) {
        const parts = res.firebaseUser.displayName.split(' ');
        setAdminFirstName(parts[0] || '');
        setAdminLastName(parts.slice(1).join(' ') || '');
      }
      if (!adminUsername && res.firebaseUser.email) {
        setAdminUsername(res.firebaseUser.email.split('@')[0].slice(0, 32));
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to check workspaces.');
    } finally {
      setCheckingWorkspaces(false);
    }
  }, [agencyEmail, adminFirstName, adminUsername]);

  // If Firebase already has a signed-in user (e.g. from App.tsx restoring without a tenant yet), discover workspaces
  useEffect(() => {
    if (auth.currentUser && initialMode !== 'register') {
      void runDiscovery();
    }
  }, [initialMode, runDiscovery]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthSuccessMsg(null);
    setSubmitting(true);
    try {
      await apiSignInWithGoogle(rememberMe);
      const res = await apiDiscoverWorkspaces(auth.currentUser);
      setDiscovery(res);
      // Fast path: if user belongs to exactly 1 tenant and isn't superadmin, enter immediately
      if (res.emailVerified && !res.isSuperadmin && res.memberships.length === 1 && res.pendingInvites.length === 0) {
        const m = res.memberships[0];
        const authRes = await apiEnterTenantWorkspace(m.tenant.id);
        onAuthSuccess(authRes);
        return;
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSuccessMsg(null);
    if (!email.trim().includes('@')) {
      setAuthError('Please enter your email address (or use Continue with Google).');
      return;
    }
    setSubmitting(true);
    try {
      await apiSignInWithEmail(email, password, rememberMe);
      const res = await apiDiscoverWorkspaces(auth.currentUser);
      setDiscovery(res);
      if (res.emailVerified && !res.isSuperadmin && res.memberships.length === 1 && res.pendingInvites.length === 0) {
        const authRes = await apiEnterTenantWorkspace(res.memberships[0].tenant.id);
        onAuthSuccess(authRes);
        return;
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSuccessMsg(null);
    if (!email.trim().includes('@')) {
      setAuthError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await apiRegisterWithEmail(email, password, rememberMe);
      setAuthSuccessMsg('Account created! We sent a verification link to your email. Click it, then press Refresh.');
      await runDiscovery();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSuccessMsg(null);
    if (!email.trim().includes('@')) {
      setAuthError('Enter the email address for your account.');
      return;
    }
    setSubmitting(true);
    try {
      await apiSendPasswordReset(email);
      setAuthSuccessMsg('Password reset link sent. Check your inbox (and spam folder).');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to send password reset email.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcceptInvite = async (invite: PendingWorkspaceInvite) => {
    setAuthError(null);
    setSubmitting(true);
    try {
      const authRes = await apiAcceptInvite(invite);
      onAuthSuccess(authRes);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to accept invite.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleInitializeAloha = async () => {
    setAuthError(null);
    setSubmitting(true);
    try {
      const authRes = await apiInitializeAlohaWorkspace();
      onAuthSuccess(authRes);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to initialize Aloha workspace.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnterTenant = async (tenantId: string) => {
    setAuthError(null);
    setSubmitting(true);
    try {
      const authRes = await apiEnterTenantWorkspace(tenantId);
      onAuthSuccess(authRes);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to open workspace.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnterSuperadmin = () => {
    if (!auth.currentUser) return;
    setActiveTenantId(null, false);
    onAuthSuccess({
      token: auth.currentUser.uid,
      user: {
        id: auth.currentUser.uid,
        tenantId: 'platform',
        isSuperadmin: true,
        prefix: '',
        firstName: 'Platform',
        lastName: 'Superadmin',
        displayName: auth.currentUser.displayName || 'Platform Superadmin',
        email: SUPERADMIN_EMAIL,
        username: 'superadmin',
        role: 'superadmin',
        permissions: ['dashboard', 'users', 'settings'],
        allowedUnitCodes: ['ALL'],
        defaultUnitCode: 'HQ',
        isActive: true,
      },
      tenant: {
        id: 'platform',
        name: 'Tours & Travels Platform',
        legalName: 'Platform Administration',
        poBoxAddress: '',
        voucherAddress: '',
        phone: '',
        email: SUPERADMIN_EMAIL,
        taxPin: '',
        defaultClause: '',
        businessUnits: [{ code: 'HQ', name: 'Headquarters', city: '', invoicePrefix: 'INV', voucherPrefix: 'VCH' }],
        currency: 'USD',
        isActive: true,
        packageId: 'enterprise',
        packageName: 'Platform',
        plan: 'enterprise',
        subscriptionStatus: 'Active',
        billingCycle: 'annual',
        maxBusinessUnits: 0,
        maxUsers: 0,
        monthlyDocLimit: 0,
        enabledModules: {
          vouchers: true,
          advanceInvoices: true,
          statements: true,
          clientPortal: true,
          fleetDispatch: true,
          multiCurrency: true,
          automatedOverdueEmails: true,
        },
        trialEndsAt: '',
        currentPeriodEnd: '2099-12-31',
        ownerUid: auth.currentUser.uid,
        ownerEmail: SUPERADMIN_EMAIL,
      },
    });
  };

  const handleRegisterBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegisterError(null);

    if (!auth.currentUser) {
      setRegisterError('Please sign in with Google or Email first before creating your business workspace.');
      return;
    }
    if (!auth.currentUser.emailVerified) {
      setRegisterError('Please verify your email address before creating a business workspace.');
      return;
    }
    if (!companyName.trim()) {
      setRegisterError('Tour company name is required.');
      return;
    }

    setRegistering(true);
    try {
      const authRes = await apiRegisterBusiness({
        name: companyName.trim(),
        legalName: legalName.trim() || `${companyName.trim()} Ltd.`,
        branchCode: branchCode.trim() || 'HQ',
        poBoxAddress: poBoxAddress.trim(),
        voucherAddress: poBoxAddress.trim(),
        phone: phone.trim(),
        email: (agencyEmail || auth.currentUser.email || '').trim(),
        taxPin: taxPin.trim(),
        currency,
        packageId: selectedPackageId,
        plan: selectedPackageId,
        seedSampleData,
        adminPrefix,
        adminFirstName: adminFirstName.trim() || 'Agency',
        adminLastName: adminLastName.trim() || 'Admin',
        adminUsername: (adminUsername || auth.currentUser.email?.split('@')[0] || 'admin').trim(),
      });
      onAuthSuccess(authRes);
    } catch (err) {
      setRegisterError(err instanceof Error ? err.message : 'Failed to register business workspace.');
    } finally {
      setRegistering(false);
    }
  };

  // --- Register New Business Wizard ---
  if (mode === 'register') {
    const pkgList: SubscriptionPackage[] =
      publicPackages.length > 0
        ? publicPackages
        : (['starter', 'growth', 'enterprise'] as const).map((k, idx) => {
            const s = SUBSCRIPTION_PLANS[k];
            return {
              id: s.id,
              name: s.name,
              description: s.summary,
              price: s.monthlyPriceUsd,
              currency: 'USD',
              interval: k === 'enterprise' ? 'Yearly' : 'Monthly',
              trialDays: 14,
              maxBusinessUnits: k === 'starter' ? 1 : k === 'growth' ? 3 : 0,
              maxUsers: s.teamSeatLimit,
              maxMonthlyDocs: s.monthlyDocLimit,
              modules: {
                vouchers: true,
                advanceInvoices: true,
                statements: true,
                clientPortal: k !== 'starter',
                fleetDispatch: k !== 'starter',
                multiCurrency: k !== 'starter',
                automatedOverdueEmails: s.automatedOverdueEmails,
              },
              isActive: true,
              isPopular: k === 'growth',
              sortOrder: idx,
            };
          });

    return (
      <div className="min-h-screen bg-stone-50 py-8 px-4 flex items-start justify-center">
        <form
          onSubmit={handleRegisterBusiness}
          className="max-w-4xl w-full bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
            <div>
              <h1 className="text-lg font-bold text-slate-950 font-display">
                Register New Tour Business / Tenant
              </h1>
              <p className="text-xs text-slate-600 mt-0.5">
                {platformInfo?.appName || 'Tours & Travels Agency Operations'} · Provision an isolated cloud workspace saved to Firestore.
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                if (onCancelRegister) onCancelRegister();
                else setMode('login');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {onCancelRegister ? 'Back to Console' : 'Back'}
            </button>
          </div>

          {!auth.currentUser && (
            <div className="bg-amber-50 border border-amber-200 rounded-md px-4 py-3 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3">
              <span>Sign in with Google or Email first so we can link you as the workspace owner.</span>
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                disabled={submitting}
                className="px-3 py-1.5 bg-white border border-amber-300 rounded font-semibold text-amber-950 hover:bg-amber-100"
              >
                Continue with Google
              </button>
            </div>
          )}

          {registerError && (
            <div className="bg-rose-50 border border-rose-200 rounded-md px-4 py-2.5 text-xs font-medium text-rose-900">
              {registerError}
            </div>
          )}

          <div className="space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-emerald-800" />
              1. Business &amp; Branch Configuration
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Business / Tour Company Name *</label>
                <input
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. Serengeti Horizon Safaris"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Default Unit / Branch Code *</label>
                <input
                  type="text"
                  required
                  value={branchCode}
                  onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
                  placeholder="HQ"
                  maxLength={8}
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Legal Entity Name</label>
                <input
                  type="text"
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  placeholder="Company Ltd."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Base Currency</label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  <option value="USD">USD ($)</option>
                  <option value="KES">KES (KSh)</option>
                  <option value="EUR">EUR (€)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tax / PIN ID</label>
                <input
                  type="text"
                  value={taxPin}
                  onChange={(e) => setTaxPin(e.target.value)}
                  placeholder="P051..."
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Official Agency Email</label>
                <input
                  type="email"
                  value={agencyEmail}
                  onChange={(e) => setAgencyEmail(e.target.value)}
                  placeholder="info@agency.com"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Telephone</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+254 20 000 0000"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">P.O. Box / Address</label>
                <input
                  type="text"
                  value={poBoxAddress}
                  onChange={(e) => setPoBoxAddress(e.target.value)}
                  placeholder="P.O. Box 00100, Nairobi"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              2. Select Subscription Package (Starts with Free Trial)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {pkgList.map((p) => {
                const active = selectedPackageId === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPackageId(p.id)}
                    className={`text-left border rounded-lg p-3.5 transition-colors ${
                      active ? 'border-emerald-800 bg-emerald-50/40' : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs text-slate-950 truncate">{p.name}</span>
                      {p.isPopular && (
                        <span className="text-[10px] font-semibold uppercase text-emerald-800 shrink-0">Popular</span>
                      )}
                    </div>
                    <div className="font-mono-nums text-xs font-bold text-emerald-800 mt-1">
                      {p.currency} {p.price.toLocaleString()} / {p.interval}
                    </div>
                    <div className="text-[11px] text-slate-600 mt-1.5">
                      {p.maxMonthlyDocs === 0 ? 'Unlimited docs' : `${p.maxMonthlyDocs} docs/mo`} ·{' '}
                      {p.maxUsers === 0 ? 'Unlimited users' : `${p.maxUsers} users`}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-200">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-emerald-800" />
              3. Admin Profile Details (Handle Shown Inside Workspace)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-6 gap-3.5">
              <div className="md:col-span-1">
                <label className="block text-xs font-medium text-slate-700 mb-1">Prefix</label>
                <select
                  value={adminPrefix}
                  onChange={(e) => setAdminPrefix(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-md bg-white"
                >
                  <option value="Mr.">Mr.</option>
                  <option value="Ms.">Ms.</option>
                  <option value="Mrs.">Mrs.</option>
                  <option value="Dr.">Dr.</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">First Name *</label>
                <input
                  type="text"
                  required
                  value={adminFirstName}
                  onChange={(e) => setAdminFirstName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div className="md:col-span-1">
                <label className="block text-xs font-medium text-slate-700 mb-1">Last Name</label>
                <input
                  type="text"
                  value={adminLastName}
                  onChange={(e) => setAdminLastName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Display Username</label>
                <input
                  type="text"
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  placeholder="e.g. aloha_admin"
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <span className="text-xs text-slate-500">
              Invite staff &amp; clients by email anytime in User Management → Users.
            </span>
            <button
              type="submit"
              disabled={registering || !auth.currentUser}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              {registering ? 'Creating Workspace...' : 'Create Business Workspace'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // --- Signed-In Workspace Selection / Email Verification / Invite Acceptance ---
  if (discovery) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-7 shadow-xs space-y-5">
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h1 className="text-lg font-bold text-slate-950 font-display">Choose Your Workspace</h1>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                Signed in as <span className="font-medium text-slate-800">{discovery.firebaseUser.email}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                await apiSignOut();
                setDiscovery(null);
              }}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 underline shrink-0"
            >
              Sign Out
            </button>
          </div>

          {(authError || authSuccessMsg) && (
            <div
              className={`rounded-md px-3.5 py-2.5 text-xs font-medium border ${
                authError
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              {authError || authSuccessMsg}
            </div>
          )}

          {!discovery.emailVerified ? (
            <div className="space-y-4">
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-xs text-amber-950 space-y-2">
                <div className="font-semibold">Verify Your Email Address</div>
                <p>
                  To protect company workspaces and email invitations, please click the verification link sent to{' '}
                  <span className="font-semibold">{discovery.firebaseUser.email}</span>.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void runDiscovery()}
                  disabled={checkingWorkspaces}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-800 text-white rounded-md hover:bg-emerald-900"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingWorkspaces ? 'animate-spin' : ''}`} />
                  I&apos;ve Verified — Refresh
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await apiSendVerificationEmail();
                      setAuthSuccessMsg('Verification email resent! Check your inbox and spam folder.');
                    } catch (err) {
                      setAuthError(err instanceof Error ? err.message : 'Unable to resend email.');
                    }
                  }}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50"
                >
                  Resend Verification Email
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Pending Email Invites */}
              {discovery.pendingInvites.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
                    Pending Workspace Invitations
                  </div>
                  {discovery.pendingInvites.map((inv) => (
                    <div
                      key={`${inv.tenantId}-${inv.id}`}
                      className="border border-emerald-200 bg-emerald-50/50 rounded-lg p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-950 truncate">
                          {inv.tenantName || inv.tenantId}
                        </div>
                        <div className="text-xs text-slate-600">
                          Role: <span className="font-semibold capitalize">{inv.role}</span> · Handle: @{inv.username}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleAcceptInvite(inv)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-800 text-white rounded-md hover:bg-emerald-900 shrink-0"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Accept &amp; Join
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Superadmin & Aloha Initialization */}
              {discovery.isSuperadmin && (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Owner Access
                  </div>
                  {!discovery.alohaExists && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleInitializeAloha()}
                      className="w-full text-left border border-emerald-800 bg-emerald-800 text-white rounded-lg p-3.5 hover:bg-emerald-900 transition-colors"
                    >
                      <div className="text-sm font-bold flex items-center gap-2">
                        <Sparkles className="w-4 h-4" />
                        Initialize Aloha Tours &amp; Safaris Workspace
                      </div>
                      <div className="text-[11px] text-emerald-100 mt-0.5">
                        First-time setup: creates your live Aloha Tours &amp; Safaris database in Firestore.
                      </div>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleEnterSuperadmin}
                    className="w-full text-left border border-slate-200 hover:bg-slate-50 rounded-lg p-3.5 transition-colors flex items-center justify-between"
                  >
                    <div>
                      <div className="text-sm font-bold text-slate-950">Platform Superadmin Console</div>
                      <div className="text-xs text-slate-500">Manage all agencies, subscriptions, packages &amp; billing</div>
                    </div>
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                  </button>
                </div>
              )}

              {/* Existing Tenant Memberships */}
              {discovery.memberships.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Your Company Workspaces
                  </div>
                  {discovery.memberships.map((m) => (
                    <button
                      key={m.tenant.id}
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleEnterTenant(m.tenant.id)}
                      className="w-full text-left border border-slate-200 hover:border-emerald-700 hover:bg-emerald-50/30 rounded-lg p-3.5 transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-950 truncate">{m.tenant.name}</div>
                        <div className="text-xs text-slate-500">
                          @{m.user.username} · <span className="capitalize">{m.user.role}</span>
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-emerald-800 shrink-0">Open →</span>
                    </button>
                  ))}
                </div>
              )}

              {discovery.memberships.length === 0 && discovery.pendingInvites.length === 0 && !discovery.isSuperadmin && (
                <div className="bg-stone-50 border border-slate-200 rounded-lg p-4 text-xs text-slate-700 space-y-1.5">
                  <div className="font-semibold text-slate-900">No workspace linked to {discovery.firebaseUser.email} yet</div>
                  <p>
                    Ask your agency Admin to add your email inside <span className="font-medium">User Management → Users</span>, then click Refresh — or register a new agency workspace below.
                  </p>
                </div>
              )}

              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void runDiscovery()}
                  disabled={checkingWorkspaces}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingWorkspaces ? 'animate-spin' : ''}`} />
                  Refresh Invites
                </button>
                <button
                  type="button"
                  onClick={() => setMode('register')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-emerald-800 border border-emerald-200 bg-emerald-50/60 rounded-md hover:bg-emerald-100"
                >
                  <Building2 className="w-3.5 h-3.5" />
                  Register New Business
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // --- Sign-In / Sign-Up / Forgot Password Screen ---
  return (
    <div className="min-h-screen bg-stone-50 flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-md w-full space-y-4">
        <div className="flex items-center gap-3 px-1">
          <img
            src="/icon.svg"
            alt="Tours & Travels Agency Operations"
            className="w-10 h-10 rounded-lg shrink-0 shadow-xs"
          />
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-slate-950 font-display leading-tight truncate">
              {platformInfo?.appName || 'Tours & Travels Agency Operations'}
            </h1>
            <p className="text-xs text-slate-500 truncate">
              Cloud-Synced Multi-Tenant ERP · Bookings, LPOs, Vouchers &amp; Billing
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-7 sm:p-8 shadow-xs space-y-5">
          {(authError || sessionNotice) && (
            <div className="bg-rose-50 border border-rose-200 rounded-md px-3.5 py-2.5 text-xs font-medium text-rose-900">
              {authError || sessionNotice}
            </div>
          )}
          {authSuccessMsg && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-md px-3.5 py-2.5 text-xs font-medium text-emerald-900">
              {authSuccessMsg}
            </div>
          )}

          {/* Primary Google Sign-In (Works immediately & syncs across all devices) */}
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleGoogleSignIn()}
            className="w-full py-2.5 px-4 text-sm font-semibold bg-white border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50 disabled:opacity-50 transition-colors flex items-center justify-center gap-2.5 shadow-2xs"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            {submitting ? 'Connecting...' : 'Continue with Google'}
          </button>

          <div className="relative flex items-center gap-3 text-[11px] text-slate-400">
            <div className="flex-1 h-px bg-slate-200" />
            <span>or use email &amp; password</span>
            <div className="flex-1 h-px bg-slate-200" />
          </div>

          {mode === 'forgot' ? (
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Account Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@agency.com"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-emerald-800"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-semibold bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
              >
                {submitting ? 'Sending...' : 'Send Password Reset Link'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  setAuthSuccessMsg(null);
                  setMode('login');
                }}
                className="w-full text-xs text-slate-600 hover:text-slate-900 underline"
              >
                Back to Sign In
              </button>
            </form>
          ) : (
            <form onSubmit={mode === 'signup' ? handleEmailSignUp : handleEmailSignIn} className="space-y-4">
              <div>
                <label htmlFor="erp-login-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="erp-login-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-emerald-800"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="erp-login-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="erp-login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    required
                    minLength={mode === 'signup' ? 6 : undefined}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full pl-9 pr-10 py-2.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-emerald-800"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {mode === 'signup' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Confirm Password</label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-emerald-800"
                  />
                </div>
              )}

              <div className="flex items-center justify-between text-xs">
                <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Keep me signed in
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setAuthSuccessMsg(null);
                      setMode('forgot');
                    }}
                    className="text-emerald-800 hover:underline font-medium"
                  >
                    Forgot password?
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 text-sm font-semibold bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50 transition-colors"
              >
                {submitting
                  ? mode === 'signup'
                    ? 'Creating account...'
                    : 'Signing in...'
                  : mode === 'signup'
                  ? 'Create Email Account'
                  : 'Sign In with Email'}
              </button>
            </form>
          )}

          {mode === 'login' && Boolean(platformInfo && platformInfo.demoLoginEnabled !== false) && (
            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={() => onAuthSuccess(apiEnterDemoMode())}
                className="w-full py-2.5 px-4 text-sm font-semibold border border-emerald-700 bg-emerald-50 text-emerald-900 rounded-md hover:bg-emerald-100 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
              >
                <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                Try Demo Account
              </button>
              <p className="text-[11px] text-center text-slate-500">
                Opens a sample safari workspace instantly — no sign-up needed and no live data affected.
              </p>
            </div>
          )}

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3 text-xs">
            <button
              type="button"
              onClick={() => {
                setAuthError(null);
                setAuthSuccessMsg(null);
                setMode(mode === 'signup' ? 'login' : 'signup');
              }}
              className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900 hover:underline"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {mode === 'signup' ? 'Already have an account?' : 'Create email login'}
            </button>
            <button
              type="button"
              onClick={() => {
                setRegisterError(null);
                setMode('register');
              }}
              className="font-semibold text-emerald-800 hover:text-emerald-950 hover:underline whitespace-nowrap"
            >
              Register Business
            </button>
          </div>

          <PWAInstallButton variant="card" />
        </div>
      </div>
    </div>
  );
};
