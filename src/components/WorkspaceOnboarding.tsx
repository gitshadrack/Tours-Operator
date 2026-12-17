import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import {
  apiFetchPublicPlatform,
  apiLogin,
  apiRegisterBusiness,
  AuthResponse,
} from '../api/client';
import { CurrencyCode, PlatformSettings, SubscriptionPackage, SUBSCRIPTION_PLANS } from '../types';

const REMEMBERED_USERNAME_KEY = 'tour_erp_remembered_username';

interface WorkspaceOnboardingProps {
  initialMode?: 'login' | 'register';
  onAuthSuccess: (auth: AuthResponse) => void;
  onCancelRegister?: () => void;
}

const TENANT_DEMO_ACCOUNTS = [
  { label: 'Aloha Tours Admin', username: 'aloha_admin', roleHint: 'Active · Pro ERP' },
  { label: 'Aloha Reservations', username: 'reservations', roleHint: 'Aloha Staff' },
  { label: 'Savannah Trails Admin', username: 'savannah_admin', roleHint: 'Active · Starter' },
  { label: 'Kilimanjaro Peaks', username: 'kili_admin', roleHint: 'Expired Lockout Demo' },
  { label: 'Aloha Accounts', username: 'accounts', roleHint: 'Aloha Finance' },
  { label: 'Aloha Client Portal', username: 'client_demo', roleHint: 'Read-Only Client' },
] as const;

export const WorkspaceOnboarding: React.FC<WorkspaceOnboardingProps> = ({
  initialMode = 'login',
  onAuthSuccess,
  onCancelRegister,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [publicPackages, setPublicPackages] = useState<SubscriptionPackage[]>([]);
  const [platformInfo, setPlatformInfo] = useState<PlatformSettings | null>(null);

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

  // Login form state
  const [username, setUsername] = useState<string>(() => {
    try {
      return localStorage.getItem(REMEMBERED_USERNAME_KEY) || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem(REMEMBERED_USERNAME_KEY));
    } catch {
      return false;
    }
  });
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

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
  const [seedSampleData, setSeedSampleData] = useState(true);

  const [adminPrefix, setAdminPrefix] = useState('Mr.');
  const [adminFirstName, setAdminFirstName] = useState('');
  const [adminLastName, setAdminLastName] = useState('');
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);

  const performLogin = async (u: string, p: string, remember: boolean) => {
    setLoginError(null);
    setLoggingIn(true);
    try {
      const auth = await apiLogin({ username: u.trim(), password: p, rememberMe: remember });
      try {
        if (remember) {
          localStorage.setItem(REMEMBERED_USERNAME_KEY, u.trim());
        } else {
          localStorage.removeItem(REMEMBERED_USERNAME_KEY);
        }
      } catch {
        // Ignore storage restrictions
      }
      onAuthSuccess(auth);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Unable to log in.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setLoginError('Please enter both username and password.');
      return;
    }
    await performLogin(username, password, rememberMe);
  };

  const handleDemoLogin = async (demoUsername: string) => {
    setUsername(demoUsername);
    setPassword('123456');
    await performLogin(demoUsername, '123456', rememberMe);
  };

  const handleRegisterBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegisterError(null);

    if (!companyName.trim()) {
      setRegisterError('Tour company name is required.');
      return;
    }
    if (!adminUsername.trim() || !/^[a-zA-Z0-9._-]{3,40}$/.test(adminUsername.trim())) {
      setRegisterError('Admin username must be 3–40 characters (letters, numbers, dot, underscore, or hyphen).');
      return;
    }
    if (adminPassword.length < 6) {
      setRegisterError('Password must be at least 6 characters.');
      return;
    }
    if (adminPassword !== adminConfirmPassword) {
      setRegisterError('Password and Confirm Password do not match.');
      return;
    }

    setRegistering(true);
    try {
      const auth = await apiRegisterBusiness({
        name: companyName.trim(),
        legalName: legalName.trim() || `${companyName.trim()} Ltd.`,
        branchCode: branchCode.trim() || 'HQ',
        poBoxAddress: poBoxAddress.trim(),
        voucherAddress: poBoxAddress.trim(),
        phone: phone.trim(),
        email: agencyEmail.trim(),
        taxPin: taxPin.trim(),
        currency,
        packageId: selectedPackageId,
        plan: selectedPackageId,
        seedSampleData,
        adminPrefix,
        adminFirstName: adminFirstName.trim() || 'Tenant',
        adminLastName: adminLastName.trim() || 'Admin',
        adminUsername: adminUsername.trim(),
        adminPassword,
        adminConfirmPassword,
      });
      onAuthSuccess(auth);
    } catch (err) {
      setRegisterError(err instanceof Error ? err.message : 'Failed to register business workspace.');
    } finally {
      setRegistering(false);
    }
  };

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
                {platformInfo?.appName || 'Multi-Tenant Tour Operator ERP'} · Provision an isolated workspace, branch unit, and Tenant Admin login.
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
              {onCancelRegister ? 'Back to Console' : 'Back to Login'}
            </button>
          </div>

          {registerError && (
            <div className="bg-rose-50 border border-rose-200 rounded-md px-4 py-2.5 text-xs font-medium text-rose-900">
              {registerError}
            </div>
          )}

          {/* Step 1: Business Details */}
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

          {/* Step 2: Subscription Package */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              2. Select Subscription Package (Starts with Trial Period)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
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
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {p.trialDays} days trial
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 3: Initial Tenant Admin Credentials */}
          <div className="space-y-3 pt-2 border-t border-slate-200">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-emerald-800" />
              3. Initial Tenant Admin Account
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
                  placeholder="First name"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Last Name</label>
                <input
                  type="text"
                  value={adminLastName}
                  onChange={(e) => setAdminLastName(e.target.value)}
                  placeholder="Last name"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Admin Username *</label>
                <input
                  type="text"
                  required
                  value={adminUsername}
                  onChange={(e) => setAdminUsername(e.target.value)}
                  placeholder="e.g. serengeti_admin"
                  className="w-full px-3 py-2 text-sm font-mono-nums border border-slate-200 rounded-md"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Password *</label>
                <div className="relative">
                  <input
                    type={showAdminPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Min 6 characters"
                    className="w-full px-3 py-2 pr-9 text-sm border border-slate-200 rounded-md"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    tabIndex={-1}
                  >
                    {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Confirm Password *</label>
                <input
                  type={showAdminPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={adminConfirmPassword}
                  onChange={(e) => setAdminConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md"
                />
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer bg-stone-50 border border-slate-200 rounded-md px-4 py-3">
            <input
              type="checkbox"
              checked={seedSampleData}
              onChange={(e) => setSeedSampleData(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>
              Pre-load sample tour operator records (clients, hotels, booking file, voucher, and invoice)
            </span>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <span className="text-xs text-slate-500">
              Staff accounts are provisioned inside User Management -&gt; Users after registration.
            </span>
            <button
              type="submit"
              disabled={registering}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              {registering ? 'Creating Business Workspace...' : 'Create Business & Sign In'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-50 flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-md w-full space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl p-7 sm:p-8 shadow-xs space-y-6">
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            {loginError && (
              <div className="bg-rose-50 border border-rose-200 rounded-md px-3.5 py-2.5 text-xs font-medium text-rose-900">
                {loginError}
              </div>
            )}

            <div>
              <label htmlFor="erp-login-username" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Username <span className="font-normal text-slate-400">(or email)</span>
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="erp-login-username"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter username (e.g. superadmin or aloha_admin)"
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
                  autoComplete="current-password"
                  required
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

            <div className="flex items-center justify-between text-xs">
              <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Remember Me
              </label>
              <span className="text-slate-400 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                {platformInfo?.appName || 'Multi-Tenant SaaS ERP'}
              </span>
            </div>

            <button
              type="submit"
              disabled={loggingIn}
              className="w-full py-2.5 px-4 text-sm font-semibold bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50 transition-colors"
            >
              {loggingIn ? 'Signing in...' : 'Login'}
            </button>
          </form>

          {/* Quick Demo Credentials Bar */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span className="font-semibold text-slate-700">Quick Demo Sign-In</span>
              <span className="font-mono-nums">Pass: 123456</span>
            </div>

            <button
              type="button"
              disabled={loggingIn}
              onClick={() => void handleDemoLogin('superadmin')}
              className="w-full text-left px-3 py-2.5 rounded-md border border-slate-900 bg-slate-950 text-white hover:bg-slate-900 transition-colors disabled:opacity-50"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold">SaaS Superadmin Control Panel</span>
                <span className="text-[11px] font-mono-nums text-emerald-400">superadmin</span>
              </div>
              <div className="text-[11px] text-slate-300 mt-0.5">
                Manage all tour businesses, packages, approvals &amp; SaaS earnings
              </div>
            </button>

            <div className="text-[11px] font-medium text-slate-500 pt-0.5">
              Sample Tour Businesses (Regular Tenants)
            </div>
            <div className="grid grid-cols-2 gap-2">
              {TENANT_DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.username}
                  type="button"
                  disabled={loggingIn}
                  onClick={() => void handleDemoLogin(acc.username)}
                  className="text-left px-2.5 py-2 rounded-md border border-slate-200 bg-stone-50 hover:border-emerald-700 hover:bg-emerald-50/40 transition-colors disabled:opacity-50"
                >
                  <div className="text-xs font-semibold text-slate-900 truncate">{acc.label}</div>
                  <div className="text-[11px] text-slate-500 font-mono-nums truncate">
                    {acc.username} · {acc.roleHint}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3 text-xs">
            <span className="text-slate-500">New tour operator company?</span>
            <button
              type="button"
              onClick={() => {
                setRegisterError(null);
                setMode('register');
              }}
              className="font-semibold text-emerald-800 hover:text-emerald-950 hover:underline whitespace-nowrap"
            >
              Register New Business / Tenant
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
