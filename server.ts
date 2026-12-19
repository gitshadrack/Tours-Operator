import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import http from 'http';
import nodemailer from 'nodemailer';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  AppPermission,
  Booking,
  BookingRequest,
  CurrencyCode,
  DocumentNumberingPreferences,
  ErpUser,
  Invoice,
  MonthlyEarningsPoint,
  PackageInterval,
  PackageModules,
  Payment,
  PaymentAllocation,
  SubscriptionPackage,
  SubscriptionPaymentMethod,
  SubscriptionStatus,
  SubscriptionTransaction,
  SuperadminTenantSummary,
  Tenant,
  UserRole,
  YearlyEarningsPoint,
} from './src/types.ts';
import {
  computeEffectiveStatus,
  formatMoney,
  getEffectiveDocumentNumbering,
  sanitizeLogoUrl,
} from './src/types.ts';
import {
  addDaysIso,
  computeEndDateForInterval,
  DEFAULT_MODULES_FULL,
  defaultPermissionsForRole,
  evaluateTenantSubscription,
  getDb,
  hashPassword,
  PLATFORM_TENANT,
  PLATFORM_TENANT_ID,
  recordAuditLog,
  sanitizeUser,
  saveDb,
  seedSampleTenantData,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './server/erpStore.ts';
import type { ErpDatabase, StoredErpUser } from './server/erpStore.ts';

const __filename = typeof import.meta !== 'undefined' && import.meta.url ? fileURLToPath(import.meta.url) : process.cwd();
const __dirname =
  typeof import.meta !== 'undefined' && import.meta.url ? path.dirname(__filename) : process.cwd();

interface AuthedRequest extends Request {
  authUser?: StoredErpUser;
  authTenant?: Tenant;
  impersonatedByUser?: StoredErpUser | null;
}

const VALID_ROLES: ReadonlySet<UserRole> = new Set([
  'admin',
  'reservations',
  'accounts',
  'driver_guide',
  'client',
  'custom',
]);

const VALID_PERMISSIONS: ReadonlySet<AppPermission> = new Set([
  'dashboard',
  'contacts',
  'bookings',
  'vouchers',
  'invoices',
  'reports',
  'overdue',
  'users',
  'settings',
  'portal',
]);

const VALID_INTERVALS: ReadonlySet<PackageInterval> = new Set([
  'Monthly',
  'Quarterly',
  'Yearly',
  'Lifetime',
]);

const VALID_SUB_STATUSES: ReadonlySet<SubscriptionStatus> = new Set([
  'Active',
  'Trial',
  'Expired',
  'Waiting Approval',
  'Inactive',
]);

function makeSafeId(prefix: string): string {
  const clean =
    prefix
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'doc';
  const rand = Math.random().toString(36).slice(2, 8);
  return `${clean}_${Date.now().toString(36)}_${rand}`;
}

function isValidEmail(email: unknown): email is string {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 160;
}

function isValidUsername(username: unknown): username is string {
  return typeof username === 'string' && /^[a-zA-Z0-9._-]{3,40}$/.test(username.trim());
}

function hasPermission(user: StoredErpUser, perm: AppPermission): boolean {
  if (user.role === 'client') return perm === 'portal';
  if (user.role === 'admin') return true;
  const perms =
    user.permissions && user.permissions.length > 0 ? user.permissions : defaultPermissionsForRole(user.role);
  return perms.includes(perm);
}

function sanitizePermissions(input: unknown, role: UserRole): AppPermission[] {
  if (role === 'admin') return defaultPermissionsForRole('admin');
  if (role === 'client') return ['portal'];
  if (!Array.isArray(input)) return defaultPermissionsForRole(role);
  const filtered = input.filter(
    (p): p is AppPermission => typeof p === 'string' && VALID_PERMISSIONS.has(p as AppPermission)
  );
  return filtered.length > 0 ? Array.from(new Set(filtered)) : defaultPermissionsForRole(role);
}

function sanitizeModules(input: unknown, fallback: PackageModules = DEFAULT_MODULES_FULL): PackageModules {
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  return {
    vouchers: typeof src.vouchers === 'boolean' ? src.vouchers : fallback.vouchers,
    advanceInvoices: typeof src.advanceInvoices === 'boolean' ? src.advanceInvoices : fallback.advanceInvoices,
    statements: typeof src.statements === 'boolean' ? src.statements : fallback.statements,
    clientPortal: typeof src.clientPortal === 'boolean' ? src.clientPortal : fallback.clientPortal,
    fleetDispatch: typeof src.fleetDispatch === 'boolean' ? src.fleetDispatch : fallback.fleetDispatch,
    multiCurrency: typeof src.multiCurrency === 'boolean' ? src.multiCurrency : fallback.multiCurrency,
    automatedOverdueEmails:
      typeof src.automatedOverdueEmails === 'boolean'
        ? src.automatedOverdueEmails
        : fallback.automatedOverdueEmails,
  };
}

function applyPackageToTenant(
  tenant: Tenant,
  pkg: SubscriptionPackage,
  status: SubscriptionStatus,
  startDate: string,
  endDate: string,
  trialEndsAt?: string
): void {
  tenant.packageId = pkg.id;
  tenant.packageName = pkg.name;
  tenant.plan = pkg.id;
  tenant.subscriptionStatus = status;
  tenant.isActive = status !== 'Inactive';
  tenant.billingCycle = pkg.interval === 'Yearly' ? 'annual' : 'monthly';
  tenant.maxBusinessUnits = pkg.maxBusinessUnits;
  tenant.maxUsers = pkg.maxUsers;
  tenant.monthlyDocLimit = pkg.maxMonthlyDocs;
  tenant.enabledModules = { ...pkg.modules };
  tenant.currentPeriodEnd = endDate;
  if (trialEndsAt !== undefined) {
    tenant.trialEndsAt = trialEndsAt;
  } else if (status === 'Trial') {
    tenant.trialEndsAt = endDate;
  }
  tenant.updatedAt = new Date().toISOString();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const payload = verifySessionToken(match[1].trim());
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please log in again.' });
    return;
  }

  const db = getDb();
  const user = db.users[payload.userId];
  if (!user) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }

  if (!user.isActive) {
    res.status(403).json({ error: 'Your user account is inactive. Contact your administrator.' });
    return;
  }

  let impersonatedByUser: StoredErpUser | null = null;
  if (payload.impersonatedBy) {
    const imp = db.users[payload.impersonatedBy];
    if (imp && imp.role === 'superadmin' && imp.isActive) {
      impersonatedByUser = imp;
    }
  }

  if (
    user.role === 'superadmin' &&
    payload.tenantId === PLATFORM_TENANT_ID &&
    user.tenantId === PLATFORM_TENANT_ID
  ) {
    req.authUser = user;
    req.authTenant = PLATFORM_TENANT;
    req.impersonatedByUser = null;
    next();
    return;
  }

  const tenant = db.tenants[payload.tenantId];
  if (!tenant || user.tenantId !== tenant.id) {
    res.status(401).json({ error: 'Account or workspace not found.' });
    return;
  }

  req.authUser = user;
  req.authTenant = tenant;
  req.impersonatedByUser = impersonatedByUser;
  next();
}

function requireSuperadmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.role !== 'superadmin') {
    res.status(403).json({ error: 'Platform Superadmin privileges are required.' });
    return;
  }
  next();
}

function enforceTenantOperationMiddleware(
  tenant: Tenant,
  db: ErpDatabase,
  options: {
    moduleRequired?: keyof PackageModules;
    docLimitCheck?: 'booking' | 'invoice';
    userSeatCheck?: boolean;
    unitCountCheck?: number;
  } = {}
): { status: number; code?: string; error: string } | null {
  if (tenant.id === PLATFORM_TENANT_ID) return null;

  const evalState = evaluateTenantSubscription(tenant, db.platformSettings.gracePeriodDays);
  if (evalState.isLocked) {
    return {
      status: 402,
      code: 'SUBSCRIPTION_EXPIRED',
      error:
        evalState.lockReason ||
        'Your subscription has expired or been deactivated. Renew your plan to continue.',
    };
  }

  if (options.moduleRequired && tenant.enabledModules && !tenant.enabledModules[options.moduleRequired]) {
    return {
      status: 403,
      code: 'MODULE_NOT_IN_PLAN',
      error: `Module "${options.moduleRequired}" is not included in your current ${tenant.packageName} package. Upgrade your plan to unlock it.`,
    };
  }

  if (options.docLimitCheck && tenant.monthlyDocLimit > 0) {
    const monthPrefix = new Date().toISOString().slice(0, 7);
    const monthBookings = Object.values(db.bookings).filter(
      (b) => b.tenantId === tenant.id && String(b.createdAt || b.startDate || '').startsWith(monthPrefix)
    ).length;
    const monthInvoices = Object.values(db.invoices).filter(
      (i) => i.tenantId === tenant.id && String(i.createdAt || i.issueDate || '').startsWith(monthPrefix)
    ).length;
    const used = monthBookings + monthInvoices;
    if (used >= tenant.monthlyDocLimit) {
      return {
        status: 403,
        code: 'QUOTA_EXCEEDED',
        error: `Monthly bookings & invoices quota (${used}/${tenant.monthlyDocLimit}) reached on ${tenant.packageName}. Please upgrade your subscription plan.`,
      };
    }
  }

  if (options.userSeatCheck && tenant.maxUsers > 0) {
    const activeUsers = Object.values(db.users).filter(
      (u) => u.tenantId === tenant.id && u.isActive
    ).length;
    if (activeUsers >= tenant.maxUsers) {
      return {
        status: 403,
        code: 'QUOTA_EXCEEDED',
        error: `User seat limit (${activeUsers}/${tenant.maxUsers}) reached on ${tenant.packageName}. Deactivate an unused user or upgrade your plan.`,
      };
    }
  }

  if (
    typeof options.unitCountCheck === 'number' &&
    tenant.maxBusinessUnits > 0 &&
    options.unitCountCheck > tenant.maxBusinessUnits
  ) {
    return {
      status: 403,
      code: 'QUOTA_EXCEEDED',
      error: `Business unit limit (${tenant.maxBusinessUnits}) reached on ${tenant.packageName}. Upgrade your plan to add more branches.`,
    };
  }

  return null;
}

function getSmtpConfig() {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const port = Number(process.env.SMTP_PORT || '587');
  const from = process.env.SMTP_FROM?.trim() || 'Tours & Travels Agency Operations <support@toursagencyops.com>';
  const configured = Boolean(host && user && pass);
  return { configured, host, user, pass, port, from };
}

const app = express();
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  const smtp = getSmtpConfig();
  res.json({
    ok: true,
    smtpConfigured: smtp.configured,
    stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY?.trim()),
  });
});

app.get('/api/public/platform', (_req: Request, res: Response) => {
  const db = getDb();
  const packages = Object.values(db.packages)
    .filter((p) => p.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  res.json({
    platformSettings: db.platformSettings,
    packages,
  });
});

interface CachedFxEntry {
  base: CurrencyCode;
  rates: Record<CurrencyCode, number>;
  inverseToBase: Record<CurrencyCode, number>;
  provider: string;
  updatedAt: string;
  isLive: boolean;
  fetchedAtMs: number;
}

const fxRateCache = new Map<CurrencyCode, CachedFxEntry>();
const FX_CACHE_TTL_MS = 15 * 60 * 1000;

function buildFallbackRates(base: CurrencyCode): Record<CurrencyCode, number> {
  const usdPerUnit: Record<CurrencyCode, number> = {
    USD: 1,
    KES: 1 / 129,
    EUR: 1.08,
  };
  const baseUsd = usdPerUnit[base];
  return {
    USD: Number((baseUsd / usdPerUnit.USD).toFixed(6)),
    KES: Number((baseUsd / usdPerUnit.KES).toFixed(6)),
    EUR: Number((baseUsd / usdPerUnit.EUR).toFixed(6)),
  };
}

function buildInverseMap(base: CurrencyCode, rates: Record<CurrencyCode, number>): Record<CurrencyCode, number> {
  return {
    USD: base === 'USD' ? 1 : Number((1 / (rates.USD || 1)).toFixed(6)),
    KES: base === 'KES' ? 1 : Number((1 / (rates.KES || 1)).toFixed(6)),
    EUR: base === 'EUR' ? 1 : Number((1 / (rates.EUR || 1)).toFixed(6)),
  };
}

async function fetchLiveFxEntry(base: CurrencyCode, forceRefresh = false): Promise<CachedFxEntry> {
  const cached = fxRateCache.get(base);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAtMs < FX_CACHE_TTL_MS) {
    return cached;
  }

  // Primary live provider: ExchangeRate-API Open Access
  try {
    const resp = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (resp.ok) {
      const data = (await resp.json()) as {
        result?: string;
        time_last_update_utc?: string;
        rates?: Record<string, number>;
      };
      if (data.result === 'success' && data.rates?.USD && data.rates?.KES && data.rates?.EUR) {
        const rates: Record<CurrencyCode, number> = {
          USD: base === 'USD' ? 1 : Number(data.rates.USD),
          KES: base === 'KES' ? 1 : Number(data.rates.KES),
          EUR: base === 'EUR' ? 1 : Number(data.rates.EUR),
        };
        const entry: CachedFxEntry = {
          base,
          rates,
          inverseToBase: buildInverseMap(base, rates),
          provider: 'open.er-api.com',
          updatedAt: data.time_last_update_utc || new Date().toISOString(),
          isLive: true,
          fetchedAtMs: Date.now(),
        };
        fxRateCache.set(base, entry);
        return entry;
      }
    }
  } catch {
    // Fall through to secondary provider
  }

  // Secondary live provider: fawazahmed0 currency-api CDN
  try {
    const lower = base.toLowerCase();
    const resp = await fetch(
      `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${lower}.json`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (resp.ok) {
      const data = (await resp.json()) as Record<string, unknown>;
      const map = data[lower] as Record<string, number> | undefined;
      if (map?.usd && map?.kes && map?.eur) {
        const rates: Record<CurrencyCode, number> = {
          USD: base === 'USD' ? 1 : Number(map.usd),
          KES: base === 'KES' ? 1 : Number(map.kes),
          EUR: base === 'EUR' ? 1 : Number(map.eur),
        };
        const entry: CachedFxEntry = {
          base,
          rates,
          inverseToBase: buildInverseMap(base, rates),
          provider: 'currency-api (jsdelivr)',
          updatedAt: typeof data.date === 'string' ? data.date : new Date().toISOString(),
          isLive: true,
          fetchedAtMs: Date.now(),
        };
        fxRateCache.set(base, entry);
        return entry;
      }
    }
  } catch {
    // Fall back to cached or reference fallback
  }

  if (cached) return cached;

  const fallbackRates = buildFallbackRates(base);
  return {
    base,
    rates: fallbackRates,
    inverseToBase: buildInverseMap(base, fallbackRates),
    provider: 'fallback-reference',
    updatedAt: new Date().toISOString(),
    isLive: false,
    fetchedAtMs: Date.now(),
  };
}

app.get('/api/fx/rates', requireAuth, async (req: AuthedRequest, res: Response) => {
  const rawBase = typeof req.query.base === 'string' ? req.query.base.trim().toUpperCase() : '';
  const base: CurrencyCode =
    rawBase === 'KES' || rawBase === 'EUR' || rawBase === 'USD'
      ? rawBase
      : req.authTenant?.currency || 'USD';
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

  const cachedBefore = fxRateCache.get(base);
  const wasCachedHit =
    !forceRefresh && Boolean(cachedBefore && Date.now() - cachedBefore.fetchedAtMs < FX_CACHE_TTL_MS);

  const entry = await fetchLiveFxEntry(base, forceRefresh);
  res.json({
    base: entry.base,
    rates: entry.rates,
    inverseToBase: entry.inverseToBase,
    provider: entry.provider,
    updatedAt: entry.updatedAt,
    isLive: entry.isLive,
    cached: wasCachedHit,
  });
});

// ---------------------------------------------------------------------------
// 1. Authentication & Business Tenant Registration
// ---------------------------------------------------------------------------

app.post('/api/auth/login', (req: Request, res: Response) => {
  const { username, password, rememberMe } = req.body ?? {};
  const identifier = typeof username === 'string' ? username.trim().toLowerCase() : '';
  const rawPassword = typeof password === 'string' ? password : '';

  if (!identifier || !rawPassword) {
    res.status(400).json({ error: 'Username and password are required.' });
    return;
  }

  const db = getDb();
  const usersList = Object.values(db.users);
  let matched = usersList.find((u) => u.username.toLowerCase() === identifier);
  if (!matched && identifier.includes('@')) {
    matched = usersList.find((u) => u.email && u.email.toLowerCase() === identifier);
  }

  if (!matched || !verifyPassword(rawPassword, matched.passwordHash)) {
    res.status(401).json({ error: 'Invalid username or password.' });
    return;
  }

  if (!matched.isActive) {
    res.status(403).json({ error: 'This user login has been deactivated. Contact your administrator.' });
    return;
  }

  if (matched.role === 'superadmin' && matched.tenantId === PLATFORM_TENANT_ID) {
    matched.lastLoginAt = new Date().toISOString();
    matched.updatedAt = matched.lastLoginAt;
    saveDb(db);

    const token = signSessionToken(matched.id, PLATFORM_TENANT_ID, Boolean(rememberMe));
    res.json({
      token,
      user: sanitizeUser(matched),
      tenant: PLATFORM_TENANT,
    });
    return;
  }

  const tenant = db.tenants[matched.tenantId];
  if (!tenant) {
    res.status(404).json({ error: 'Associated business tenant was not found.' });
    return;
  }

  matched.lastLoginAt = new Date().toISOString();
  matched.updatedAt = matched.lastLoginAt;
  saveDb(db);

  const token = signSessionToken(matched.id, tenant.id, Boolean(rememberMe));
  res.json({
    token,
    user: sanitizeUser(matched),
    tenant,
  });
});

app.post('/api/auth/stop-impersonation', requireAuth, (req: AuthedRequest, res: Response) => {
  if (!req.impersonatedByUser) {
    res.status(400).json({ error: 'You are not currently impersonating a tenant workspace.' });
    return;
  }
  const sa = req.impersonatedByUser;
  const token = signSessionToken(sa.id, PLATFORM_TENANT_ID, false);
  res.json({
    token,
    user: sanitizeUser(sa),
    tenant: PLATFORM_TENANT,
  });
});

app.get('/api/auth/session', requireAuth, (req: AuthedRequest, res: Response) => {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  res.json({
    token: match ? match[1].trim() : '',
    user: sanitizeUser(req.authUser!),
    tenant: req.authTenant!,
    impersonatedBy: req.impersonatedByUser ? sanitizeUser(req.impersonatedByUser) : null,
  });
});

app.post('/api/auth/register-business', (req: Request, res: Response) => {
  const {
    name,
    legalName,
    branchCode,
    poBoxAddress,
    voucherAddress,
    phone,
    email,
    taxPin,
    currency,
    packageId,
    plan,
    seedSampleData,
    adminPrefix,
    adminFirstName,
    adminLastName,
    adminUsername,
    adminPassword,
    adminConfirmPassword,
  } = req.body ?? {};

  if (typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'Tour company name is required.' });
    return;
  }
  if (!isValidUsername(adminUsername)) {
    res.status(400).json({
      error: 'Admin username must be 3–40 characters (letters, numbers, dot, underscore, or hyphen).',
    });
    return;
  }
  if (typeof adminPassword !== 'string' || adminPassword.length < 6) {
    res.status(400).json({ error: 'Admin password must be at least 6 characters.' });
    return;
  }
  if (adminConfirmPassword !== undefined && adminPassword !== adminConfirmPassword) {
    res.status(400).json({ error: 'Password and confirm password do not match.' });
    return;
  }

  const db = getDb();
  const cleanUsername = adminUsername.trim().toLowerCase();
  if (Object.values(db.users).some((u) => u.username.toLowerCase() === cleanUsername)) {
    res.status(409).json({ error: `Username "${adminUsername.trim()}" is already in use.` });
    return;
  }

  const requestedPkgId = typeof packageId === 'string' && packageId ? packageId : typeof plan === 'string' ? plan : 'growth';
  const pkg = db.packages[requestedPkgId] || db.packages.growth || Object.values(db.packages)[0];

  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  const trialDays = Math.max(7, pkg?.trialDays || 14);
  const trialEnd = addDaysIso(today, trialDays);
  const tenantId = makeSafeId(name);
  const adminId = makeSafeId(`usr_${cleanUsername}`);
  const cleanBranch =
    typeof branchCode === 'string' && branchCode.trim()
      ? branchCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'HQ'
      : 'HQ';
  const cleanCurrency: CurrencyCode =
    currency === 'KES' || currency === 'EUR' || currency === 'USD' ? currency : 'USD';
  const safeEmail = isValidEmail(email) ? email.trim().toLowerCase() : `${cleanUsername}@agency.local`;
  const firstName =
    typeof adminFirstName === 'string' && adminFirstName.trim() ? adminFirstName.trim().slice(0, 60) : 'Tenant';
  const lastName =
    typeof adminLastName === 'string' && adminLastName.trim() ? adminLastName.trim().slice(0, 60) : 'Admin';
  const prefix = typeof adminPrefix === 'string' ? adminPrefix.trim().slice(0, 12) : 'Mr.';

  const newTenant: Tenant = {
    id: tenantId,
    name: name.trim().slice(0, 140),
    legalName: (typeof legalName === 'string' && legalName.trim() ? legalName.trim() : `${name.trim()} Ltd.`).slice(
      0,
      160
    ),
    poBoxAddress: (typeof poBoxAddress === 'string' ? poBoxAddress.trim() : '').slice(0, 240),
    voucherAddress: (typeof voucherAddress === 'string' ? voucherAddress.trim() : '').slice(0, 240),
    phone: (typeof phone === 'string' ? phone.trim() : '').slice(0, 100),
    email: safeEmail,
    taxPin: (typeof taxPin === 'string' ? taxPin.trim() : '').slice(0, 60),
    defaultClause: 'ALL EXTRAS TO BE PAID DIRECT IN CASH BY CLIENT(S)',
    businessUnits: [
      {
        code: cleanBranch,
        name: `${name.trim().slice(0, 40)} HQ`,
        city: 'Nairobi',
        invoicePrefix: 'INV-',
        voucherPrefix: 'VCH-',
      },
    ],
    currency: cleanCurrency,
    isActive: true,
    packageId: pkg.id,
    packageName: pkg.name,
    plan: pkg.id,
    subscriptionStatus: 'Trial',
    billingCycle: pkg.interval === 'Yearly' ? 'annual' : 'monthly',
    maxBusinessUnits: pkg.maxBusinessUnits,
    maxUsers: pkg.maxUsers,
    monthlyDocLimit: pkg.maxMonthlyDocs,
    enabledModules: { ...pkg.modules },
    documentNumbering: getEffectiveDocumentNumbering({ name: name.trim() }),
    trialEndsAt: trialEnd,
    currentPeriodEnd: trialEnd,
    ownerUid: adminId,
    ownerEmail: safeEmail,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const newAdmin: StoredErpUser = {
    id: adminId,
    tenantId,
    businessId: tenantId,
    isSuperadmin: false,
    prefix,
    firstName,
    lastName,
    displayName: `${prefix ? `${prefix} ` : ''}${firstName} ${lastName}`.trim(),
    email: safeEmail,
    username: adminUsername.trim(),
    passwordHash: hashPassword(adminPassword),
    role: 'admin',
    permissions: defaultPermissionsForRole('admin'),
    allowedUnitCodes: ['ALL'],
    defaultUnitCode: cleanBranch,
    isActive: true,
    lastLoginAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.tenants[tenantId] = newTenant;
  db.users[adminId] = newAdmin;

  const txId = makeSafeId('subtx');
  db.subscriptionTransactions[txId] = {
    id: txId,
    tenantId,
    businessName: newTenant.name,
    packageId: pkg.id,
    packageName: pkg.name,
    status: 'Approved',
    startDate: today,
    trialEndDate: trialEnd,
    endDate: trialEnd,
    paidVia: 'Manual/Admin',
    paymentTransactionRef: `TRIAL-${Date.now().toString(36).toUpperCase()}`,
    amountPaid: 0,
    currency: pkg.currency,
    notes: `${trialDays}-day self-service onboarding trial`,
    createdBy: newAdmin.displayName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (seedSampleData === true) {
    const sampleContactId = makeSafeId('cli_sample');
    seedSampleTenantData(db, newTenant, adminId, sampleContactId, 'bookings@client-example.com');
  }

  saveDb(db);

  const token = signSessionToken(newAdmin.id, newTenant.id, false);
  res.status(201).json({
    token,
    user: sanitizeUser(newAdmin),
    tenant: newTenant,
  });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({
    user: sanitizeUser(req.authUser!),
    tenant: req.authTenant!,
    impersonatedBy: req.impersonatedByUser ? sanitizeUser(req.impersonatedByUser) : null,
  });
});

// ---------------------------------------------------------------------------
// 1B. SaaS Superadmin Module (Dashboard, Businesses, Packages, Earnings, Settings)
// ---------------------------------------------------------------------------

app.get('/api/superadmin/overview', requireAuth, requireSuperadmin, (_req: AuthedRequest, res: Response) => {
  const db = getDb();
  const tenantsList = Object.values(db.tenants);
  const allUsers = Object.values(db.users).filter((u) => u.tenantId !== PLATFORM_TENANT_ID);
  const allContacts = Object.values(db.contacts);
  const allBookings = Object.values(db.bookings);
  const allInvoices = Object.values(db.invoices);
  const allVouchers = Object.values(db.vouchers);
  const graceDays = db.platformSettings.gracePeriodDays;

  const summaries: SuperadminTenantSummary[] = tenantsList
    .map((tenant) => {
      const tUsers = allUsers.filter((u) => u.tenantId === tenant.id);
      const primaryAdmin =
        tUsers.find((u) => u.id === tenant.ownerUid) ||
        tUsers.find((u) => u.role === 'admin') ||
        tUsers[0];
      const tInvoices = allInvoices.filter((i) => i.tenantId === tenant.id);
      const tVouchers = allVouchers.filter((v) => v.tenantId === tenant.id);
      const tBookings = allBookings.filter((b) => b.tenantId === tenant.id);
      const evalState = evaluateTenantSubscription(tenant, graceDays);

      const revenueByCurrency: Partial<Record<CurrencyCode, number>> = {};
      for (const inv of tInvoices) {
        if (inv.status === 'cancelled') continue;
        revenueByCurrency[inv.currency] = Number(
          ((revenueByCurrency[inv.currency] || 0) + (inv.totalDue || 0)).toFixed(2)
        );
      }

      return {
        tenant,
        effectiveStatus: evalState.effectiveStatus,
        isLocked: evalState.isLocked,
        lockReason: evalState.lockReason,
        adminUsername: primaryAdmin?.username || '—',
        adminEmail: primaryAdmin?.email || tenant.ownerEmail || '—',
        adminDisplayName: primaryAdmin?.displayName || 'Unassigned',
        adminUserId: primaryAdmin?.id || '',
        adminIsActive: primaryAdmin ? primaryAdmin.isActive : false,
        usersCount: tUsers.length,
        activeUsersCount: tUsers.filter((u) => u.isActive).length,
        unitsCount: tenant.businessUnits.length,
        contactsCount: allContacts.filter((c) => c.tenantId === tenant.id).length,
        bookingsCount: tBookings.length,
        invoicesCount: tInvoices.length,
        vouchersCount: tVouchers.length,
        monthlyDocsUsed: tBookings.length + tInvoices.length,
        revenueByCurrency,
      };
    })
    .sort((a, b) => String(b.tenant.createdAt || '').localeCompare(String(a.tenant.createdAt || '')));

  const packages = Object.values(db.packages).sort((a, b) => a.sortOrder - b.sortOrder);
  const transactions = Object.values(db.subscriptionTransactions).sort((a, b) =>
    String(b.createdAt || b.startDate || '').localeCompare(String(a.createdAt || a.startDate || ''))
  );

  const now = new Date();
  const thisMonthPrefix = now.toISOString().slice(0, 7);
  const thisYearPrefix = now.toISOString().slice(0, 4);

  const earningsByCurrency: Partial<Record<CurrencyCode, number>> = {};
  const pendingPaymentsByCurrency: Partial<Record<CurrencyCode, number>> = {};
  const monthlyMap = new Map<string, MonthlyEarningsPoint>();
  const yearlyMap = new Map<string, YearlyEarningsPoint>();

  // Initialize last 6 months for clean trend bar chart
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = d.toISOString().slice(0, 7);
    monthlyMap.set(key, { month: key, USD: 0, KES: 0, EUR: 0, count: 0 });
  }

  let newSubscriptionsThisMonth = 0;
  let newSubscriptionsThisYear = 0;
  let pendingPaymentsCount = 0;

  for (const tx of transactions) {
    const dateRef = tx.startDate || String(tx.createdAt || '').slice(0, 10);
    const monthKey = dateRef.slice(0, 7);
    const yearKey = dateRef.slice(0, 4);

    if (tx.status === 'Waiting') {
      pendingPaymentsCount += 1;
      pendingPaymentsByCurrency[tx.currency] = Number(
        ((pendingPaymentsByCurrency[tx.currency] || 0) + tx.amountPaid).toFixed(2)
      );
    }

    if (tx.status === 'Approved') {
      if (monthKey === thisMonthPrefix) newSubscriptionsThisMonth += 1;
      if (yearKey === thisYearPrefix) newSubscriptionsThisYear += 1;

      earningsByCurrency[tx.currency] = Number(
        ((earningsByCurrency[tx.currency] || 0) + tx.amountPaid).toFixed(2)
      );

      if (monthKey) {
        const mEntry = monthlyMap.get(monthKey) || { month: monthKey, USD: 0, KES: 0, EUR: 0, count: 0 };
        mEntry[tx.currency] = Number((mEntry[tx.currency] + tx.amountPaid).toFixed(2));
        mEntry.count += 1;
        monthlyMap.set(monthKey, mEntry);
      }

      if (yearKey) {
        const yEntry = yearlyMap.get(yearKey) || { year: yearKey, USD: 0, KES: 0, EUR: 0, count: 0 };
        yEntry[tx.currency] = Number((yEntry[tx.currency] + tx.amountPaid).toFixed(2));
        yEntry.count += 1;
        yearlyMap.set(yearKey, yEntry);
      }
    }
  }

  const monthlyEarningsChart = Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month));
  const yearlyEarningsSummary = Array.from(yearlyMap.values()).sort((a, b) => b.year.localeCompare(a.year));

  res.json({
    tenants: summaries,
    packages,
    transactions,
    platformSettings: db.platformSettings,
    stats: {
      totalBusinesses: summaries.length,
      activeBusinesses: summaries.filter((s) => s.effectiveStatus === 'Active').length,
      trialBusinesses: summaries.filter((s) => s.effectiveStatus === 'Trial').length,
      expiredOrInactiveBusinesses: summaries.filter(
        (s) =>
          s.effectiveStatus === 'Expired' ||
          s.effectiveStatus === 'Inactive' ||
          s.effectiveStatus === 'Waiting Approval'
      ).length,
      newSubscriptionsThisMonth,
      newSubscriptionsThisYear,
      pendingPaymentsCount,
      earningsByCurrency,
      pendingPaymentsByCurrency,
      monthlyEarningsChart,
      yearlyEarningsSummary,
    },
  });
});

// Superadmin: Create New Tenant Business
app.post('/api/superadmin/tenants', requireAuth, requireSuperadmin, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  const {
    name,
    legalName,
    branchCode,
    poBoxAddress,
    voucherAddress,
    phone,
    email,
    taxPin,
    currency,
    packageId,
    subscriptionStatus,
    paidVia,
    paymentTransactionRef,
    amountPaid,
    seedSampleData,
    adminPrefix,
    adminFirstName,
    adminLastName,
    adminUsername,
    adminPassword,
    adminConfirmPassword,
  } = req.body ?? {};

  if (typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'Tour business name is required.' });
    return;
  }
  if (!isValidUsername(adminUsername)) {
    res.status(400).json({
      error: 'Tenant Admin username must be 3–40 characters (letters, numbers, dot, underscore, or hyphen).',
    });
    return;
  }
  if (typeof adminPassword !== 'string' || adminPassword.length < 6) {
    res.status(400).json({ error: 'Tenant Admin password must be at least 6 characters.' });
    return;
  }
  if (adminConfirmPassword !== undefined && adminPassword !== adminConfirmPassword) {
    res.status(400).json({ error: 'Password and confirm password do not match.' });
    return;
  }

  const db = getDb();
  const cleanUsername = adminUsername.trim().toLowerCase();
  if (Object.values(db.users).some((u) => u.username.toLowerCase() === cleanUsername)) {
    res.status(409).json({ error: `Username "${adminUsername.trim()}" is already taken.` });
    return;
  }

  const pkg = db.packages[String(packageId || 'growth')] || Object.values(db.packages)[0];
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  const cleanStatus: SubscriptionStatus = VALID_SUB_STATUSES.has(subscriptionStatus)
    ? subscriptionStatus
    : 'Active';
  const endDate =
    cleanStatus === 'Trial'
      ? addDaysIso(today, Math.max(1, pkg.trialDays || 14))
      : cleanStatus === 'Expired'
      ? addDaysIso(today, -1)
      : computeEndDateForInterval(today, pkg.interval);

  const tenantId = makeSafeId(name);
  const adminId = makeSafeId(`usr_${cleanUsername}`);
  const cleanBranch =
    typeof branchCode === 'string' && branchCode.trim()
      ? branchCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'HQ'
      : 'HQ';
  const cleanCurrency: CurrencyCode =
    currency === 'KES' || currency === 'EUR' || currency === 'USD' ? currency : 'USD';
  const safeEmail = isValidEmail(email) ? email.trim().toLowerCase() : `${cleanUsername}@agency.local`;
  const firstName =
    typeof adminFirstName === 'string' && adminFirstName.trim() ? adminFirstName.trim().slice(0, 60) : 'Tenant';
  const lastName =
    typeof adminLastName === 'string' && adminLastName.trim() ? adminLastName.trim().slice(0, 60) : 'Admin';
  const prefix = typeof adminPrefix === 'string' ? adminPrefix.trim().slice(0, 12) : 'Mr.';

  const newTenant: Tenant = {
    id: tenantId,
    name: name.trim().slice(0, 140),
    legalName: (typeof legalName === 'string' && legalName.trim() ? legalName.trim() : `${name.trim()} Ltd.`).slice(
      0,
      160
    ),
    poBoxAddress: (typeof poBoxAddress === 'string' ? poBoxAddress.trim() : '').slice(0, 240),
    voucherAddress: (typeof voucherAddress === 'string' ? voucherAddress.trim() : '').slice(0, 240),
    phone: (typeof phone === 'string' ? phone.trim() : '').slice(0, 100),
    email: safeEmail,
    taxPin: (typeof taxPin === 'string' ? taxPin.trim() : '').slice(0, 60),
    defaultClause: 'ALL EXTRAS TO BE PAID DIRECT IN CASH BY CLIENT(S)',
    businessUnits: [
      {
        code: cleanBranch,
        name: `${name.trim().slice(0, 40)} HQ`,
        city: 'Nairobi',
        invoicePrefix: 'INV-',
        voucherPrefix: 'VCH-',
      },
    ],
    currency: cleanCurrency,
    isActive: cleanStatus !== 'Inactive',
    packageId: pkg.id,
    packageName: pkg.name,
    plan: pkg.id,
    subscriptionStatus: cleanStatus,
    billingCycle: pkg.interval === 'Yearly' ? 'annual' : 'monthly',
    maxBusinessUnits: pkg.maxBusinessUnits,
    maxUsers: pkg.maxUsers,
    monthlyDocLimit: pkg.maxMonthlyDocs,
    enabledModules: { ...pkg.modules },
    documentNumbering: getEffectiveDocumentNumbering({ name: name.trim() }),
    trialEndsAt: cleanStatus === 'Trial' ? endDate : today,
    currentPeriodEnd: endDate,
    ownerUid: adminId,
    ownerEmail: safeEmail,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const newAdmin: StoredErpUser = {
    id: adminId,
    tenantId,
    businessId: tenantId,
    isSuperadmin: false,
    prefix,
    firstName,
    lastName,
    displayName: `${prefix ? `${prefix} ` : ''}${firstName} ${lastName}`.trim(),
    email: safeEmail,
    username: adminUsername.trim(),
    passwordHash: hashPassword(adminPassword),
    role: 'admin',
    permissions: defaultPermissionsForRole('admin'),
    allowedUnitCodes: ['ALL'],
    defaultUnitCode: cleanBranch,
    isActive: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.tenants[tenantId] = newTenant;
  db.users[adminId] = newAdmin;

  const txId = makeSafeId('subtx');
  db.subscriptionTransactions[txId] = {
    id: txId,
    tenantId,
    businessName: newTenant.name,
    packageId: pkg.id,
    packageName: pkg.name,
    status: cleanStatus === 'Active' || cleanStatus === 'Trial' ? 'Approved' : 'Waiting',
    startDate: today,
    trialEndDate: newTenant.trialEndsAt,
    endDate,
    paidVia: (paidVia as SubscriptionPaymentMethod) || 'Manual/Admin',
    paymentTransactionRef:
      typeof paymentTransactionRef === 'string' && paymentTransactionRef.trim()
        ? paymentTransactionRef.trim()
        : `SA-${Date.now().toString(36).toUpperCase()}`,
    amountPaid:
      amountPaid !== undefined ? Math.max(0, Number(amountPaid) || 0) : cleanStatus === 'Trial' ? 0 : pkg.price,
    currency: pkg.currency,
    notes: 'Provisioned via Superadmin Console',
    createdBy: actor.displayName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (seedSampleData === true) {
    const sampleContactId = makeSafeId('cli_sample');
    seedSampleTenantData(db, newTenant, adminId, sampleContactId, 'bookings@clientagency.co.ke');
  }

  saveDb(db);
  res.status(201).json({ tenant: newTenant, adminUser: sanitizeUser(newAdmin) });
});

// Superadmin: Activate / Deactivate Business or Toggle Status
app.patch(
  '/api/superadmin/tenants/:tenantId/status',
  requireAuth,
  requireSuperadmin,
  (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const tenant = db.tenants[req.params.tenantId];
    if (!tenant) {
      res.status(404).json({ error: 'Business tenant not found.' });
      return;
    }

    const { isActive, subscriptionStatus } = req.body ?? {};
    if (typeof isActive === 'boolean') {
      tenant.isActive = isActive;
      if (!isActive) {
        tenant.subscriptionStatus = 'Inactive';
      } else if (tenant.subscriptionStatus === 'Inactive') {
        tenant.subscriptionStatus = 'Active';
      }
    }
    if (VALID_SUB_STATUSES.has(subscriptionStatus)) {
      tenant.subscriptionStatus = subscriptionStatus;
      tenant.isActive = subscriptionStatus !== 'Inactive';
    }
    tenant.updatedAt = new Date().toISOString();
    saveDb(db);
    res.json({ tenant });
  }
);

// Superadmin: Assign / Extend Subscription Manually
app.post(
  '/api/superadmin/tenants/:tenantId/assign-subscription',
  requireAuth,
  requireSuperadmin,
  (req: AuthedRequest, res: Response) => {
    const actor = req.authUser!;
    const db = getDb();
    const tenant = db.tenants[req.params.tenantId];
    if (!tenant) {
      res.status(404).json({ error: 'Business tenant not found.' });
      return;
    }

    const {
      packageId,
      status,
      startDate,
      endDate,
      trialEndDate,
      paidVia,
      paymentTransactionRef,
      amountPaid,
      notes,
    } = req.body ?? {};

    const pkg = db.packages[String(packageId || tenant.packageId)] || Object.values(db.packages)[0];
    const nowIso = new Date().toISOString();
    const cleanStart =
      typeof startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(startDate)
        ? startDate
        : nowIso.slice(0, 10);
    const cleanStatus: SubscriptionStatus = VALID_SUB_STATUSES.has(status) ? status : 'Active';
    const cleanEnd =
      typeof endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(endDate)
        ? endDate
        : cleanStatus === 'Trial'
        ? addDaysIso(cleanStart, Math.max(1, pkg.trialDays || 14))
        : computeEndDateForInterval(cleanStart, pkg.interval);
    const cleanTrialEnd =
      typeof trialEndDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(trialEndDate)
        ? trialEndDate
        : cleanStatus === 'Trial'
        ? cleanEnd
        : cleanStart;

    applyPackageToTenant(tenant, pkg, cleanStatus, cleanStart, cleanEnd, cleanTrialEnd);

    const txId = makeSafeId('subtx');
    const tx: SubscriptionTransaction = {
      id: txId,
      tenantId: tenant.id,
      businessName: tenant.name,
      packageId: pkg.id,
      packageName: pkg.name,
      status: cleanStatus === 'Expired' ? 'Expired' : cleanStatus === 'Waiting Approval' ? 'Waiting' : 'Approved',
      startDate: cleanStart,
      trialEndDate: cleanTrialEnd,
      endDate: cleanEnd,
      paidVia: (paidVia as SubscriptionPaymentMethod) || 'Manual/Admin',
      paymentTransactionRef:
        typeof paymentTransactionRef === 'string' && paymentTransactionRef.trim()
          ? paymentTransactionRef.trim().slice(0, 80)
          : `ADM-${Date.now().toString(36).toUpperCase()}`,
      amountPaid: amountPaid !== undefined ? Math.max(0, Number(amountPaid) || 0) : pkg.price,
      currency: pkg.currency,
      notes: typeof notes === 'string' ? notes.trim().slice(0, 300) : 'Assigned manually by Superadmin',
      createdBy: actor.displayName,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    db.subscriptionTransactions[txId] = tx;
    saveDb(db);
    res.json({ tenant, transaction: tx });
  }
);

// Superadmin: Reset Tenant Admin Password / Toggle Active
app.patch(
  '/api/superadmin/tenants/:tenantId/admin',
  requireAuth,
  requireSuperadmin,
  (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const tenant = db.tenants[req.params.tenantId];
    if (!tenant) {
      res.status(404).json({ error: 'Business tenant not found.' });
      return;
    }
    const adminUser =
      db.users[tenant.ownerUid] ||
      Object.values(db.users).find((u) => u.tenantId === tenant.id && u.role === 'admin');
    if (!adminUser) {
      res.status(404).json({ error: 'No admin account found for this tenant.' });
      return;
    }

    const { isActive, newPassword } = req.body ?? {};
    if (typeof isActive === 'boolean') adminUser.isActive = isActive;
    if (typeof newPassword === 'string' && newPassword.trim()) {
      if (newPassword.length < 6) {
        res.status(400).json({ error: 'Password must be at least 6 characters.' });
        return;
      }
      adminUser.passwordHash = hashPassword(newPassword);
    }
    adminUser.updatedAt = new Date().toISOString();
    saveDb(db);
    res.json({ adminUser: sanitizeUser(adminUser) });
  }
);

// Superadmin: Impersonate Business Admin ("Login as Business")
app.post(
  '/api/superadmin/tenants/:tenantId/impersonate',
  requireAuth,
  requireSuperadmin,
  (req: AuthedRequest, res: Response) => {
    const superadmin = req.authUser!;
    const db = getDb();
    const tenant = db.tenants[req.params.tenantId];
    if (!tenant) {
      res.status(404).json({ error: 'Business tenant not found.' });
      return;
    }

    const targetAdmin =
      db.users[tenant.ownerUid] ||
      Object.values(db.users).find((u) => u.tenantId === tenant.id && u.role === 'admin' && u.isActive) ||
      Object.values(db.users).find((u) => u.tenantId === tenant.id && u.isActive);

    if (!targetAdmin) {
      res.status(404).json({ error: 'No active admin login exists for this business tenant.' });
      return;
    }

    const token = signSessionToken(targetAdmin.id, tenant.id, false, superadmin.id);
    res.json({
      token,
      user: sanitizeUser(targetAdmin),
      tenant,
      impersonatedBy: sanitizeUser(superadmin),
    });
  }
);

app.delete(
  '/api/superadmin/tenants/:tenantId',
  requireAuth,
  requireSuperadmin,
  (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const tid = req.params.tenantId;
    if (!db.tenants[tid]) {
      res.status(404).json({ error: 'Business tenant not found.' });
      return;
    }

    delete db.tenants[tid];
    const collections = [
      db.users,
      db.contacts,
      db.bookings,
      db.bookingRequests,
      db.lpos,
      db.vouchers,
      db.invoices,
      db.payments,
      db.tripExpenses,
      db.adjustments,
      db.emailLogs,
      db.subscriptionTransactions,
      db.subscriptionInvoices,
    ];
    for (const col of collections) {
      if (!col) continue;
      for (const [key, item] of Object.entries(col)) {
        if ((item as { tenantId?: string }).tenantId === tid) {
          delete col[key];
        }
      }
    }
    saveDb(db);
    res.json({ deleted: true, tenantId: tid });
  }
);

// Superadmin: Reset Tenant Account & Erase Operational Data (Start Afresh After Demo)
app.post(
  '/api/superadmin/tenants/:tenantId/reset',
  requireAuth,
  requireSuperadmin,
  (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const tid = req.params.tenantId;
    const tenant = tid !== PLATFORM_TENANT_ID ? db.tenants[tid] : undefined;
    if (!tenant) {
      res.status(404).json({ error: 'Business tenant not found.' });
      return;
    }

    const {
      removeSecondaryUsers = true,
      resetAdminPassword = '',
      clearSubscriptionHistory = false,
      resetDocumentCounters = true,
      seedSampleData = false,
    } = (req.body ?? {}) as {
      removeSecondaryUsers?: boolean;
      resetAdminPassword?: string;
      clearSubscriptionHistory?: boolean;
      resetDocumentCounters?: boolean;
      seedSampleData?: boolean;
    };

    const trimmedPass = typeof resetAdminPassword === 'string' ? resetAdminPassword.trim() : '';
    if (trimmedPass && trimmedPass.length < 6) {
      res.status(400).json({ error: 'New Tenant Admin password must be at least 6 characters.' });
      return;
    }

    const tenantUsers = Object.values(db.users).filter((u) => u.tenantId === tid);
    const primaryAdmin =
      (tenant.ownerUid && db.users[tenant.ownerUid]?.tenantId === tid ? db.users[tenant.ownerUid] : undefined) ||
      tenantUsers.find((u) => u.role === 'admin') ||
      tenantUsers[0];

    const erasedCounts: Record<string, number> = {
      contacts: 0,
      bookings: 0,
      bookingRequests: 0,
      lpos: 0,
      vouchers: 0,
      invoices: 0,
      payments: 0,
      tripExpenses: 0,
      adjustments: 0,
      emailLogs: 0,
      secondaryUsers: 0,
      subscriptionHistory: 0,
    };

    const operationalCollections: Array<[keyof typeof erasedCounts, Record<string, unknown> | undefined]> = [
      ['contacts', db.contacts],
      ['bookings', db.bookings],
      ['bookingRequests', db.bookingRequests],
      ['lpos', db.lpos],
      ['vouchers', db.vouchers],
      ['invoices', db.invoices],
      ['payments', db.payments],
      ['tripExpenses', db.tripExpenses],
      ['adjustments', db.adjustments],
      ['emailLogs', db.emailLogs],
    ];

    for (const [label, col] of operationalCollections) {
      if (!col) continue;
      for (const [key, item] of Object.entries(col)) {
        if ((item as { tenantId?: string }).tenantId === tid) {
          delete col[key];
          erasedCounts[label] += 1;
        }
      }
    }

    if (removeSecondaryUsers) {
      for (const u of tenantUsers) {
        if (primaryAdmin && u.id === primaryAdmin.id) continue;
        delete db.users[u.id];
        erasedCounts.secondaryUsers += 1;
      }
    }

    if (clearSubscriptionHistory) {
      for (const col of [db.subscriptionTransactions, db.subscriptionInvoices]) {
        if (!col) continue;
        for (const [key, item] of Object.entries(col)) {
          if ((item as { tenantId?: string }).tenantId === tid) {
            delete col[key];
            erasedCounts.subscriptionHistory += 1;
          }
        }
      }
    }

    const nowIso = new Date().toISOString();
    if (primaryAdmin) {
      primaryAdmin.isActive = true;
      primaryAdmin.role = 'admin';
      primaryAdmin.permissions = defaultPermissionsForRole('admin');
      primaryAdmin.allowedUnitCodes = ['ALL'];
      if (trimmedPass) {
        primaryAdmin.passwordHash = hashPassword(trimmedPass);
      }
      primaryAdmin.updatedAt = nowIso;
    }

    const currentPrefs = getEffectiveDocumentNumbering(tenant);
    if (resetDocumentCounters) {
      tenant.documentNumbering = {
        ...currentPrefs,
        invoiceNextNumber: 1,
        lpoNextNumber: 1,
        voucherNextNumber: 1,
        bookingNextNumber: 1,
      };
    } else {
      tenant.documentNumbering = currentPrefs;
    }
    tenant.updatedAt = nowIso;

    if (seedSampleData && primaryAdmin) {
      const sampleContactId = makeSafeId('cli_sample');
      seedSampleTenantData(
        db,
        tenant,
        primaryAdmin.id,
        sampleContactId,
        'bookings@clientagency.co.ke',
        { bookingRefNum: '1001' }
      );
    }

    recordAuditLog(
      db,
      req.authUser!,
      'reset',
      'tenant',
      tid,
      `Reset tenant workspace (${tenant.name}); erased ${Object.values(erasedCounts).reduce((a, b) => a + b, 0)} records.`,
      tid
    );
    saveDb(db);
    res.json({
      reset: true,
      tenant,
      adminUser: primaryAdmin ? sanitizeUser(primaryAdmin) : null,
      erasedCounts,
    });
  }
);

// Superadmin: Packages Management CRUD
app.post('/api/superadmin/packages', requireAuth, requireSuperadmin, (req: AuthedRequest, res: Response) => {
  const body = req.body ?? {};
  if (typeof body.name !== 'string' || !body.name.trim()) {
    res.status(400).json({ error: 'Package name is required.' });
    return;
  }

  const db = getDb();
  const id = makeSafeId(body.name);
  const nowIso = new Date().toISOString();
  const pkg: SubscriptionPackage = {
    id,
    name: body.name.trim().slice(0, 100),
    description: typeof body.description === 'string' ? body.description.trim().slice(0, 400) : '',
    price: Math.max(0, Number(body.price) || 0),
    currency: body.currency === 'KES' || body.currency === 'EUR' ? body.currency : 'USD',
    interval: VALID_INTERVALS.has(body.interval) ? body.interval : 'Monthly',
    trialDays: Math.max(0, Math.floor(Number(body.trialDays) || 0)),
    maxBusinessUnits: Math.max(0, Math.floor(Number(body.maxBusinessUnits) || 0)),
    maxUsers: Math.max(0, Math.floor(Number(body.maxUsers) || 0)),
    maxMonthlyDocs: Math.max(0, Math.floor(Number(body.maxMonthlyDocs) || 0)),
    modules: sanitizeModules(body.modules),
    isActive: body.isActive !== false,
    isPopular: Boolean(body.isPopular),
    sortOrder: Object.keys(db.packages).length + 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.packages[id] = pkg;
  saveDb(db);
  res.status(201).json({ package: pkg });
});

app.patch(
  '/api/superadmin/packages/:packageId',
  requireAuth,
  requireSuperadmin,
  (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const pkg = db.packages[req.params.packageId];
    if (!pkg) {
      res.status(404).json({ error: 'Subscription package not found.' });
      return;
    }

    const body = req.body ?? {};
    if (typeof body.name === 'string' && body.name.trim()) pkg.name = body.name.trim().slice(0, 100);
    if (typeof body.description === 'string') pkg.description = body.description.trim().slice(0, 400);
    if (body.price !== undefined) pkg.price = Math.max(0, Number(body.price) || 0);
    if (body.currency === 'USD' || body.currency === 'KES' || body.currency === 'EUR') {
      pkg.currency = body.currency;
    }
    if (VALID_INTERVALS.has(body.interval)) pkg.interval = body.interval;
    if (body.trialDays !== undefined) pkg.trialDays = Math.max(0, Math.floor(Number(body.trialDays) || 0));
    if (body.maxBusinessUnits !== undefined) {
      pkg.maxBusinessUnits = Math.max(0, Math.floor(Number(body.maxBusinessUnits) || 0));
    }
    if (body.maxUsers !== undefined) {
      pkg.maxUsers = Math.max(0, Math.floor(Number(body.maxUsers) || 0));
    }
    if (body.maxMonthlyDocs !== undefined) {
      pkg.maxMonthlyDocs = Math.max(0, Math.floor(Number(body.maxMonthlyDocs) || 0));
    }
    if (body.modules) pkg.modules = sanitizeModules(body.modules, pkg.modules);
    if (typeof body.isActive === 'boolean') pkg.isActive = body.isActive;
    if (typeof body.isPopular === 'boolean') pkg.isPopular = body.isPopular;
    pkg.updatedAt = new Date().toISOString();

    // Propagate updated limits/modules to tenants currently subscribed to this package
    for (const t of Object.values(db.tenants)) {
      if (t.packageId === pkg.id) {
        t.packageName = pkg.name;
        t.maxBusinessUnits = pkg.maxBusinessUnits;
        t.maxUsers = pkg.maxUsers;
        t.monthlyDocLimit = pkg.maxMonthlyDocs;
        t.enabledModules = { ...pkg.modules };
        t.updatedAt = pkg.updatedAt;
      }
    }

    saveDb(db);
    res.json({ package: pkg });
  }
);

app.delete(
  '/api/superadmin/packages/:packageId',
  requireAuth,
  requireSuperadmin,
  (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const pid = req.params.packageId;
    if (!db.packages[pid]) {
      res.status(404).json({ error: 'Package not found.' });
      return;
    }
    const inUse = Object.values(db.tenants).some((t) => t.packageId === pid);
    if (inUse) {
      res.status(400).json({
        error: 'Cannot delete a package currently assigned to active businesses. Deactivate it instead.',
      });
      return;
    }
    delete db.packages[pid];
    saveDb(db);
    res.json({ deleted: true, packageId: pid });
  }
);

// Superadmin: Approve / Decline Offline Subscription Payments & Manual Entries
app.post(
  '/api/superadmin/transactions/:txId/review',
  requireAuth,
  requireSuperadmin,
  (req: AuthedRequest, res: Response) => {
    const db = getDb();
    const tx = db.subscriptionTransactions[req.params.txId];
    if (!tx) {
      res.status(404).json({ error: 'Subscription transaction not found.' });
      return;
    }

    const { action, notes } = req.body ?? {};
    const nowIso = new Date().toISOString();
    const tenant = db.tenants[tx.tenantId];

    if (action === 'approve') {
      tx.status = 'Approved';
      if (typeof notes === 'string' && notes.trim()) tx.notes = notes.trim().slice(0, 300);
      tx.updatedAt = nowIso;

      if (tenant) {
        const pkg = db.packages[tx.packageId] || Object.values(db.packages)[0];
        if (pkg) {
          applyPackageToTenant(tenant, pkg, 'Active', tx.startDate, tx.endDate, tx.trialEndDate);
        } else {
          tenant.subscriptionStatus = 'Active';
          tenant.isActive = true;
          tenant.currentPeriodEnd = tx.endDate;
          tenant.updatedAt = nowIso;
        }
      }
    } else if (action === 'decline') {
      tx.status = 'Declined';
      if (typeof notes === 'string' && notes.trim()) tx.notes = notes.trim().slice(0, 300);
      tx.updatedAt = nowIso;
      if (tenant && tenant.subscriptionStatus === 'Waiting Approval') {
        tenant.subscriptionStatus = 'Expired';
        tenant.updatedAt = nowIso;
      }
    } else {
      res.status(400).json({ error: 'Action must be "approve" or "decline".' });
      return;
    }

    saveDb(db);
    res.json({ transaction: tx, tenant });
  }
);

app.post('/api/superadmin/transactions', requireAuth, requireSuperadmin, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  const { tenantId, packageId, paidVia, paymentTransactionRef, amountPaid, startDate, endDate, status, notes } =
    req.body ?? {};
  const db = getDb();
  const tenant = db.tenants[String(tenantId || '')];
  if (!tenant) {
    res.status(404).json({ error: 'Target business tenant not found.' });
    return;
  }
  const pkg = db.packages[String(packageId || tenant.packageId)] || Object.values(db.packages)[0];
  const nowIso = new Date().toISOString();
  const cleanStart =
    typeof startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate : nowIso.slice(0, 10);
  const cleanEnd =
    typeof endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(endDate)
      ? endDate
      : computeEndDateForInterval(cleanStart, pkg.interval);
  const txStatus = status === 'Waiting' ? 'Waiting' : 'Approved';

  const txId = makeSafeId('subtx');
  const tx: SubscriptionTransaction = {
    id: txId,
    tenantId: tenant.id,
    businessName: tenant.name,
    packageId: pkg.id,
    packageName: pkg.name,
    status: txStatus,
    startDate: cleanStart,
    trialEndDate: cleanStart,
    endDate: cleanEnd,
    paidVia: (paidVia as SubscriptionPaymentMethod) || 'Manual/Admin',
    paymentTransactionRef:
      typeof paymentTransactionRef === 'string' && paymentTransactionRef.trim()
        ? paymentTransactionRef.trim().slice(0, 80)
        : `SAAS-${Date.now().toString(36).toUpperCase()}`,
    amountPaid: amountPaid !== undefined ? Math.max(0, Number(amountPaid) || 0) : pkg.price,
    currency: pkg.currency,
    notes: typeof notes === 'string' ? notes.trim().slice(0, 300) : '',
    createdBy: actor.displayName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.subscriptionTransactions[txId] = tx;
  if (txStatus === 'Approved') {
    applyPackageToTenant(tenant, pkg, 'Active', cleanStart, cleanEnd, cleanStart);
  } else {
    tenant.subscriptionStatus = 'Waiting Approval';
    tenant.updatedAt = nowIso;
  }

  saveDb(db);
  res.status(201).json({ transaction: tx, tenant });
});

// Superadmin: Platform Settings
app.patch('/api/superadmin/settings', requireAuth, requireSuperadmin, (req: AuthedRequest, res: Response) => {
  const db = getDb();
  const body = req.body ?? {};
  const s = db.platformSettings;

  if (typeof body.appName === 'string' && body.appName.trim()) s.appName = body.appName.trim().slice(0, 120);
  if (typeof body.logoUrl === 'string') s.logoUrl = body.logoUrl.trim().slice(0, 500);
  if (typeof body.supportEmail === 'string') s.supportEmail = body.supportEmail.trim().slice(0, 160);
  if (typeof body.supportPhone === 'string') s.supportPhone = body.supportPhone.trim().slice(0, 80);
  if (body.defaultCurrency === 'USD' || body.defaultCurrency === 'KES' || body.defaultCurrency === 'EUR') {
    s.defaultCurrency = body.defaultCurrency;
  }
  if (body.gracePeriodDays !== undefined) {
    s.gracePeriodDays = Math.max(0, Math.min(60, Math.floor(Number(body.gracePeriodDays) || 0)));
  }
  if (typeof body.paymentInstructions === 'string') {
    s.paymentInstructions = body.paymentInstructions.trim().slice(0, 1000);
  }
  if (body.enabledGateways && typeof body.enabledGateways === 'object') {
    s.enabledGateways = {
      bankTransfer: Boolean(body.enabledGateways.bankTransfer),
      mpesa: Boolean(body.enabledGateways.mpesa),
      card: Boolean(body.enabledGateways.card),
    };
  }

  saveDb(db);
  res.json({ platformSettings: s });
});

// ---------------------------------------------------------------------------
// 2. UltimatePOS User Management (Admin / 'users' permission)
// ---------------------------------------------------------------------------

app.get('/api/users', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (!hasPermission(actor, 'users')) {
    res.status(403).json({ error: 'Only Administrators or authorized managers can list staff accounts.' });
    return;
  }

  const db = getDb();
  const users: ErpUser[] = Object.values(db.users)
    .filter((u) => u.tenantId === actor.tenantId)
    .map(sanitizeUser)
    .sort((a, b) => a.username.localeCompare(b.username));

  res.json({ users });
});

app.post('/api/users', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  const tenant = req.authTenant!;
  if (!hasPermission(actor, 'users')) {
    res.status(403).json({ error: 'You do not have permission to create user accounts.' });
    return;
  }

  const {
    prefix,
    firstName,
    lastName,
    email,
    username,
    password,
    confirmPassword,
    role,
    customRoleName,
    permissions,
    allowedUnitCodes,
    defaultUnitCode,
    isActive,
    contactId,
  } = req.body ?? {};

  if (!isValidUsername(username)) {
    res.status(400).json({
      error: 'Username is required (3–40 characters: letters, numbers, dot, underscore, or hyphen).',
    });
    return;
  }
  if (typeof firstName !== 'string' || !firstName.trim()) {
    res.status(400).json({ error: 'First name is required.' });
    return;
  }
  if (typeof password !== 'string' || password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }
  if (confirmPassword !== undefined && password !== confirmPassword) {
    res.status(400).json({ error: 'Password and confirm password do not match.' });
    return;
  }

  const cleanRole: UserRole = VALID_ROLES.has(role) ? role : 'reservations';
  const db = getDb();
  const subCheck = enforceTenantOperationMiddleware(tenant, db, {
    userSeatCheck: isActive !== false,
  });
  if (subCheck) {
    res.status(subCheck.status).json({ error: subCheck.error, code: subCheck.code });
    return;
  }

  const cleanUsernameLower = username.trim().toLowerCase();
  if (Object.values(db.users).some((u) => u.username.toLowerCase() === cleanUsernameLower)) {
    res.status(409).json({ error: `Username "${username.trim()}" is already taken.` });
    return;
  }

  let linkedContactId = '';
  if (cleanRole === 'client' && typeof contactId === 'string' && contactId.trim()) {
    const contact = db.contacts[contactId.trim()];
    if (!contact || contact.tenantId !== tenant.id || contact.type !== 'client') {
      res.status(400).json({ error: 'Selected client contact does not belong to this workspace.' });
      return;
    }
    linkedContactId = contact.id;
  }

  const cleanUnits =
    Array.isArray(allowedUnitCodes) && allowedUnitCodes.length > 0
      ? allowedUnitCodes.map((c) => String(c).trim()).filter(Boolean)
      : ['ALL'];
  const validBranchCodes = new Set(tenant.businessUnits.map((b) => b.code));
  const fallbackUnit = tenant.businessUnits[0]?.code || 'ATS';
  const cleanDefaultUnit =
    typeof defaultUnitCode === 'string' && validBranchCodes.has(defaultUnitCode)
      ? defaultUnitCode
      : cleanUnits.find((c) => c !== 'ALL' && validBranchCodes.has(c)) || fallbackUnit;

  const cleanPrefix = typeof prefix === 'string' ? prefix.trim().slice(0, 12) : '';
  const cleanFirst = firstName.trim().slice(0, 60);
  const cleanLast = typeof lastName === 'string' ? lastName.trim().slice(0, 60) : '';
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase().slice(0, 160) : '';

  const nowIso = new Date().toISOString();
  const id = makeSafeId(`usr_${cleanUsernameLower}`);

  const newUser: StoredErpUser = {
    id,
    tenantId: tenant.id,
    businessId: tenant.id,
    isSuperadmin: false,
    prefix: cleanPrefix,
    firstName: cleanFirst,
    lastName: cleanLast,
    displayName: `${cleanPrefix ? `${cleanPrefix} ` : ''}${cleanFirst} ${cleanLast}`.trim(),
    email: cleanEmail,
    username: username.trim(),
    passwordHash: hashPassword(password),
    role: cleanRole,
    customRoleName:
      cleanRole === 'custom' && typeof customRoleName === 'string'
        ? customRoleName.trim().slice(0, 60)
        : undefined,
    permissions: sanitizePermissions(permissions, cleanRole),
    allowedUnitCodes: cleanUnits,
    defaultUnitCode: cleanDefaultUnit,
    isActive: isActive !== false,
    contactId: linkedContactId || undefined,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.users[id] = newUser;
  saveDb(db);
  res.status(201).json({ user: sanitizeUser(newUser) });
});

app.patch('/api/users/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  const tenant = req.authTenant!;
  if (!hasPermission(actor, 'users')) {
    res.status(403).json({ error: 'You do not have permission to edit user accounts.' });
    return;
  }

  const db = getDb();
  const target = db.users[req.params.id];
  if (!target || target.tenantId !== tenant.id) {
    res.status(404).json({ error: 'User not found in this business workspace.' });
    return;
  }

  const activating = !target.isActive && req.body?.isActive === true;
  const subCheck = enforceTenantOperationMiddleware(tenant, db, { userSeatCheck: activating });
  if (subCheck) {
    res.status(subCheck.status).json({ error: subCheck.error, code: subCheck.code });
    return;
  }

  const {
    prefix,
    firstName,
    lastName,
    email,
    username,
    newPassword,
    confirmPassword,
    role,
    customRoleName,
    permissions,
    allowedUnitCodes,
    defaultUnitCode,
    isActive,
    contactId,
  } = req.body ?? {};

  if (username !== undefined) {
    if (!isValidUsername(username)) {
      res.status(400).json({ error: 'Invalid username format.' });
      return;
    }
    const lower = username.trim().toLowerCase();
    const conflict = Object.values(db.users).some(
      (u) => u.id !== target.id && u.username.toLowerCase() === lower
    );
    if (conflict) {
      res.status(409).json({ error: `Username "${username.trim()}" is already in use.` });
      return;
    }
    target.username = username.trim();
  }

  if (newPassword !== undefined && newPassword !== '') {
    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }
    if (confirmPassword !== undefined && newPassword !== confirmPassword) {
      res.status(400).json({ error: 'New password and confirmation do not match.' });
      return;
    }
    target.passwordHash = hashPassword(newPassword);
  }

  if (typeof prefix === 'string') target.prefix = prefix.trim().slice(0, 12);
  if (typeof firstName === 'string' && firstName.trim()) target.firstName = firstName.trim().slice(0, 60);
  if (typeof lastName === 'string') target.lastName = lastName.trim().slice(0, 60);
  if (typeof email === 'string') target.email = email.trim().toLowerCase().slice(0, 160);
  target.displayName = `${target.prefix ? `${target.prefix} ` : ''}${target.firstName} ${target.lastName}`.trim();

  if (role !== undefined && VALID_ROLES.has(role)) {
    if (target.role === 'admin' && role !== 'admin') {
      const otherActiveAdmins = Object.values(db.users).filter(
        (u) => u.tenantId === tenant.id && u.id !== target.id && u.role === 'admin' && u.isActive
      );
      if (otherActiveAdmins.length === 0) {
        res.status(400).json({ error: 'At least one active Admin user must remain in the workspace.' });
        return;
      }
    }
    target.role = role;
  }

  if (target.role === 'custom' && typeof customRoleName === 'string') {
    target.customRoleName = customRoleName.trim().slice(0, 60);
  } else if (target.role !== 'custom') {
    target.customRoleName = undefined;
  }

  if (permissions !== undefined || role !== undefined) {
    target.permissions = sanitizePermissions(permissions ?? target.permissions, target.role);
  }

  if (Array.isArray(allowedUnitCodes) && allowedUnitCodes.length > 0) {
    target.allowedUnitCodes = allowedUnitCodes.map((c) => String(c).trim()).filter(Boolean);
  }
  if (typeof defaultUnitCode === 'string' && defaultUnitCode.trim()) {
    target.defaultUnitCode = defaultUnitCode.trim().slice(0, 12);
  }

  if (typeof isActive === 'boolean') {
    if (!isActive && target.id === actor.id) {
      res.status(400).json({ error: 'You cannot deactivate your own logged-in account.' });
      return;
    }
    if (!isActive && target.role === 'admin') {
      const otherActiveAdmins = Object.values(db.users).filter(
        (u) => u.tenantId === tenant.id && u.id !== target.id && u.role === 'admin' && u.isActive
      );
      if (otherActiveAdmins.length === 0) {
        res.status(400).json({ error: 'Cannot deactivate the only active Admin account.' });
        return;
      }
    }
    target.isActive = isActive;
  }

  if (target.role === 'client' && typeof contactId === 'string') {
    const cid = contactId.trim();
    if (cid) {
      const contact = db.contacts[cid];
      if (!contact || contact.tenantId !== tenant.id || contact.type !== 'client') {
        res.status(400).json({ error: 'Selected client contact is invalid for this workspace.' });
        return;
      }
      target.contactId = contact.id;
    } else {
      target.contactId = undefined;
    }
  } else if (target.role !== 'client') {
    target.contactId = undefined;
  }

  target.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json({ user: sanitizeUser(target) });
});

app.delete('/api/users/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (!hasPermission(actor, 'users')) {
    res.status(403).json({ error: 'You do not have permission to delete user accounts.' });
    return;
  }
  if (req.params.id === actor.id) {
    res.status(400).json({ error: 'You cannot delete your own active account.' });
    return;
  }

  const db = getDb();
  const subCheck = enforceTenantOperationMiddleware(req.authTenant!, db);
  if (subCheck) {
    res.status(subCheck.status).json({ error: subCheck.error, code: subCheck.code });
    return;
  }

  const target = db.users[req.params.id];
  if (!target || target.tenantId !== actor.tenantId) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (target.role === 'admin') {
    const otherActiveAdmins = Object.values(db.users).filter(
      (u) => u.tenantId === actor.tenantId && u.id !== target.id && u.role === 'admin' && u.isActive
    );
    if (otherActiveAdmins.length === 0) {
      res.status(400).json({ error: 'Cannot delete the last active Admin account.' });
      return;
    }
  }

  delete db.users[req.params.id];
  saveDb(db);
  res.json({ deleted: true, id: req.params.id });
});

// ---------------------------------------------------------------------------
// 3. ERP Bootstrap, Tenant Settings & Subscription Renewal
// ---------------------------------------------------------------------------

app.get('/api/erp/bootstrap', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (actor.role === 'superadmin') {
    res.status(403).json({ error: 'Use Superadmin Console endpoints for platform administration.' });
    return;
  }
  const tenant = req.authTenant!;
  const db = getDb();
  const tid = tenant.id;

  const subscriptionState = evaluateTenantSubscription(tenant, db.platformSettings.gracePeriodDays);
  const availablePackages = Object.values(db.packages)
    .filter((p) => p.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const myTransactions = hasPermission(actor, 'settings')
    ? Object.values(db.subscriptionTransactions)
        .filter((tx) => tx.tenantId === tid)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    : [];

  // Lockout gate: when subscription expired or business deactivated, block operational data and return renewal info
  if (subscriptionState.isLocked) {
    res.json({
      user: sanitizeUser(actor),
      tenant,
      impersonatedBy: req.impersonatedByUser ? sanitizeUser(req.impersonatedByUser) : null,
      subscriptionState,
      availablePackages,
      platformSettings: db.platformSettings,
      myTransactions,
      contacts: [],
      bookings: [],
      bookingRequests: [],
      lpos: [],
      invoices: [],
      vouchers: [],
      payments: [],
      tripExpenses: [],
      adjustments: [],
      emailLogs: [],
      users: [],
    });
    return;
  }

  // Client role receives ONLY their own scoped records — zero staff/supplier/voucher/cost data.
  if (actor.role === 'client') {
    if (tenant.enabledModules && !tenant.enabledModules.clientPortal) {
      res.status(403).json({
        error: 'Client Portal module is not enabled on this agency subscription package.',
      });
      return;
    }
    const userEmailLower = (actor.email || '').trim().toLowerCase();
    const matchedContacts = Object.values(db.contacts).filter((c) => {
      if (c.tenantId !== tid || c.type !== 'client') return false;
      if (actor.contactId) return c.id === actor.contactId;
      return Boolean(userEmailLower) && c.email.trim().toLowerCase() === userEmailLower;
    });
    const allowedContactIds = new Set(matchedContacts.map((c) => c.id));
    const allowedEmailSet = new Set(
      [userEmailLower, ...matchedContacts.map((c) => c.email.trim().toLowerCase())].filter(Boolean)
    );

    const bookings = Object.values(db.bookings).filter((b) => {
      if (b.tenantId !== tid) return false;
      if (actor.contactId && b.clientId) return b.clientId === actor.contactId;
      if (b.clientId && allowedContactIds.has(b.clientId)) return true;
      return Boolean(b.clientEmail) && allowedEmailSet.has(b.clientEmail.trim().toLowerCase());
    });

    const invoices = Object.values(db.invoices).filter((i) => {
      if (i.tenantId !== tid) return false;
      if (actor.contactId && i.clientId) return i.clientId === actor.contactId;
      if (i.clientId && allowedContactIds.has(i.clientId)) return true;
      return Boolean(i.customerEmail) && allowedEmailSet.has(i.customerEmail.trim().toLowerCase());
    });
    const allowedInvIds = new Set(invoices.map((i) => i.id));

    const payments = Object.values(db.payments).filter((p) => {
      if (p.tenantId !== tid) return false;
      if (allowedInvIds.has(p.invoiceId)) return true;
      if (p.allocations?.some((a) => allowedInvIds.has(a.invoiceId))) return true;
      return false;
    });

    const bookingRequests = Object.values(db.bookingRequests).filter((r) => {
      if (r.tenantId !== tid) return false;
      if (actor.contactId && r.clientId) return r.clientId === actor.contactId;
      if (r.clientId && allowedContactIds.has(r.clientId)) return true;
      return Boolean(r.clientEmail) && allowedEmailSet.has(r.clientEmail.trim().toLowerCase());
    });

    res.json({
      user: sanitizeUser(actor),
      tenant,
      impersonatedBy: req.impersonatedByUser ? sanitizeUser(req.impersonatedByUser) : null,
      subscriptionState,
      availablePackages,
      platformSettings: db.platformSettings,
      myTransactions: [],
      contacts: matchedContacts,
      bookings,
      bookingRequests,
      lpos: [],
      invoices,
      vouchers: [],
      payments,
      tripExpenses: [],
      adjustments: [],
      emailLogs: [],
      users: [],
    });
    return;
  }

  const contacts = Object.values(db.contacts).filter((x) => x.tenantId === tid);
  const bookings = Object.values(db.bookings).filter((x) => x.tenantId === tid);
  const bookingRequests = Object.values(db.bookingRequests).filter((x) => x.tenantId === tid);
  const lpos = Object.values(db.lpos || {}).filter((x) => x.tenantId === tid);
  const vouchers =
    !tenant.enabledModules || tenant.enabledModules.vouchers
      ? Object.values(db.vouchers).filter((x) => x.tenantId === tid)
      : [];
  const invoices = Object.values(db.invoices).filter((x) => x.tenantId === tid);
  const payments = Object.values(db.payments).filter((x) => x.tenantId === tid);
  const tripExpenses = Object.values(db.tripExpenses).filter((x) => x.tenantId === tid);
  const adjustments = Object.values(db.adjustments).filter((x) => x.tenantId === tid);
  const emailLogs =
    hasPermission(actor, 'overdue') || hasPermission(actor, 'invoices')
      ? Object.values(db.emailLogs).filter((x) => x.tenantId === tid)
      : [];
  const users = hasPermission(actor, 'users')
    ? Object.values(db.users)
        .filter((u) => u.tenantId === tid)
        .map(sanitizeUser)
    : [];

  res.json({
    user: sanitizeUser(actor),
    tenant,
    impersonatedBy: req.impersonatedByUser ? sanitizeUser(req.impersonatedByUser) : null,
    subscriptionState,
    availablePackages,
    platformSettings: db.platformSettings,
    myTransactions,
    contacts,
    bookings,
    bookingRequests,
    lpos,
    invoices,
    vouchers,
    payments,
    tripExpenses,
    adjustments,
    emailLogs,
    users,
  });
});

// Tenant Admin: Renew or Upgrade Plan (works even when Expired!)
app.post('/api/erp/subscription-renew', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (!hasPermission(actor, 'settings')) {
    res.status(403).json({ error: 'Only Tenant Administrators can renew or upgrade subscriptions.' });
    return;
  }

  const db = getDb();
  const tenant = db.tenants[actor.tenantId];
  if (!tenant) {
    res.status(404).json({ error: 'Tenant not found.' });
    return;
  }
  if (!tenant.isActive || tenant.subscriptionStatus === 'Inactive') {
    res.status(403).json({
      error: 'This business account was deactivated by Platform Superadmin. Contact support to reactivate.',
    });
    return;
  }

  const { packageId, paidVia, paymentTransactionRef, cardNumber, cardExpiry, cardCvc, notes } = req.body ?? {};
  const pkg = db.packages[String(packageId || '')];
  if (!pkg || !pkg.isActive) {
    res.status(404).json({ error: 'Selected subscription package is not available.' });
    return;
  }

  const method: SubscriptionPaymentMethod =
    paidVia === 'Card' || paidVia === 'M-Pesa' || paidVia === 'Bank Transfer' ? paidVia : 'Bank Transfer';

  let txRef = typeof paymentTransactionRef === 'string' ? paymentTransactionRef.trim().slice(0, 80) : '';
  if (method === 'Card') {
    const digits = String(cardNumber || '').replace(/\s+/g, '');
    if (!/^\d{13,19}$/.test(digits)) {
      res.status(400).json({ error: 'Enter a valid 13–19 digit card number.' });
      return;
    }
    if (!/^\d{2}\/\d{2}$/.test(String(cardExpiry || '').trim())) {
      res.status(400).json({ error: 'Enter card expiry in MM/YY format.' });
      return;
    }
    if (!/^\d{3,4}$/.test(String(cardCvc || '').trim())) {
      res.status(400).json({ error: 'Enter a valid 3 or 4 digit CVC.' });
      return;
    }
    txRef = `CARD-${digits.slice(-4)}-${Date.now().toString(36).toUpperCase()}`;
  } else if (txRef.length < 4) {
    res.status(400).json({
      error: `Enter your ${method} receipt / transaction reference code (at least 4 characters).`,
    });
    return;
  }

  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  const startBase = tenant.currentPeriodEnd && tenant.currentPeriodEnd > today ? tenant.currentPeriodEnd : today;
  const newEndDate = computeEndDateForInterval(startBase, pkg.interval);

  const isInstant = method === 'Card';
  const txId = makeSafeId('subtx');
  const tx: SubscriptionTransaction = {
    id: txId,
    tenantId: tenant.id,
    businessName: tenant.name,
    packageId: pkg.id,
    packageName: pkg.name,
    status: isInstant ? 'Approved' : 'Waiting',
    startDate: today,
    trialEndDate: today,
    endDate: newEndDate,
    paidVia: method,
    paymentTransactionRef: txRef,
    amountPaid: pkg.price,
    currency: pkg.currency,
    notes:
      typeof notes === 'string' && notes.trim()
        ? notes.trim().slice(0, 300)
        : isInstant
        ? 'Instant card renewal / upgrade'
        : `Offline ${method} payment submitted for Superadmin approval`,
    createdBy: actor.displayName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.subscriptionTransactions[txId] = tx;

  if (isInstant) {
    applyPackageToTenant(tenant, pkg, 'Active', today, newEndDate, today);
  } else {
    const evalState = evaluateTenantSubscription(tenant, db.platformSettings.gracePeriodDays);
    if (evalState.isLocked || tenant.subscriptionStatus === 'Expired') {
      tenant.subscriptionStatus = 'Waiting Approval';
    }
    tenant.updatedAt = nowIso;
  }

  saveDb(db);
  res.status(201).json({
    tenant,
    transaction: tx,
    approvedImmediately: isInstant,
  });
});

app.patch('/api/erp/tenant', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (!hasPermission(actor, 'settings')) {
    res.status(403).json({ error: 'Only administrators can update workspace settings.' });
    return;
  }

  const db = getDb();
  const tenant = db.tenants[actor.tenantId];
  const body = req.body ?? {};
  const unitCountCheck = Array.isArray(body.businessUnits) ? body.businessUnits.length : undefined;
  const subCheck = enforceTenantOperationMiddleware(tenant, db, { unitCountCheck });
  if (subCheck) {
    res.status(subCheck.status).json({ error: subCheck.error, code: subCheck.code });
    return;
  }

  const nowIso = new Date().toISOString();
  if (typeof body.name === 'string' && body.name.trim()) tenant.name = body.name.trim().slice(0, 140);
  if (typeof body.legalName === 'string' && body.legalName.trim()) {
    tenant.legalName = body.legalName.trim().slice(0, 160);
  }
  if (typeof body.poBoxAddress === 'string') tenant.poBoxAddress = body.poBoxAddress.trim().slice(0, 240);
  if (typeof body.voucherAddress === 'string') {
    tenant.voucherAddress = body.voucherAddress.trim().slice(0, 240);
  }
  if (typeof body.phone === 'string') tenant.phone = body.phone.trim().slice(0, 100);
  if (typeof body.email === 'string') tenant.email = body.email.trim().slice(0, 160);
  if (typeof body.taxPin === 'string') tenant.taxPin = body.taxPin.trim().slice(0, 60);
  if (typeof body.defaultClause === 'string') tenant.defaultClause = body.defaultClause.trim().slice(0, 240);
  if (body.currency === 'USD' || body.currency === 'KES' || body.currency === 'EUR') {
    tenant.currency = body.currency;
  }
  if (Array.isArray(body.businessUnits) && body.businessUnits.length > 0) {
    tenant.businessUnits = body.businessUnits.slice(0, 20).map((u: Record<string, unknown>) => ({
      code: String(u.code || 'ATS').trim().toUpperCase().slice(0, 10),
      name: String(u.name || 'Main Desk').trim().slice(0, 80),
      city: String(u.city || 'Nairobi').trim().slice(0, 60),
      invoicePrefix: String(u.invoicePrefix || 'INV-').trim().slice(0, 20),
      voucherPrefix: String(u.voucherPrefix || 'VCH-').trim().slice(0, 20),
    }));
  }
  if (body.documentNumbering && typeof body.documentNumbering === 'object') {
    tenant.documentNumbering = getEffectiveDocumentNumbering({
      name: tenant.name,
      documentNumbering: body.documentNumbering as DocumentNumberingPreferences,
    });
  } else if (!tenant.documentNumbering) {
    tenant.documentNumbering = getEffectiveDocumentNumbering(tenant);
  }
  if ('logoUrl' in body) {
    const cleanLogo = sanitizeLogoUrl(body.logoUrl);
    if (cleanLogo === null) {
      res.status(400).json({
        error: 'Invalid logo image. Upload a PNG, JPEG, or WebP image (under 250 KB) or provide a valid http/https URL.',
      });
      return;
    }
    tenant.logoUrl = cleanLogo;
  }
  if (body.overdueReminderSettings && typeof body.overdueReminderSettings === 'object') {
    const rawSched = body.overdueReminderSettings as Record<string, unknown>;
    const freq = Math.min(90, Math.max(1, Math.round(Number(rawSched.frequencyDays) || 7)));
    tenant.overdueReminderSettings = {
      enabled: Boolean(rawSched.enabled),
      frequencyDays: freq,
      lastAutoRunAt: tenant.overdueReminderSettings?.lastAutoRunAt || '',
    };
  }

  tenant.updatedAt = nowIso;
  recordAuditLog(
    db,
    actor,
    'settings',
    'tenant',
    tenant.id,
    `Updated agency settings (${'logoUrl' in body ? 'branding/logo' : 'profile/numbering'}${body.overdueReminderSettings ? ', overdue schedule' : ''}).`
  );
  saveDb(db);
  res.json({ tenant });
});

app.get('/api/erp/audit-logs', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (actor.role === 'superadmin') {
    res.status(403).json({ error: 'Use Superadmin Console endpoints for platform administration.' });
    return;
  }
  if (!hasPermission(actor, 'settings') && actor.role !== 'admin' && actor.role !== 'accounts') {
    res.status(403).json({ error: 'Only Admin, Settings, or Accounts staff can view the audit log.' });
    return;
  }
  const db = getDb();
  const actionFilter = typeof req.query.action === 'string' ? req.query.action.trim().toLowerCase() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  const logs = Object.values(db.auditLogs || {})
    .filter((entry) => entry.tenantId === actor.tenantId)
    .filter((entry) => (!actionFilter || actionFilter === 'all' ? true : entry.action === actionFilter))
    .filter((entry) => {
      if (!search) return true;
      return (
        entry.summary.toLowerCase().includes(search) ||
        entry.actorName.toLowerCase().includes(search) ||
        entry.entityType.toLowerCase().includes(search) ||
        entry.entityId.toLowerCase().includes(search)
      );
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 200);

  res.json({ logs });
});

// ---------------------------------------------------------------------------
// 4. Atomic ERP Workflows (Payment Allocation & Scoped Collection CRUD)
// ---------------------------------------------------------------------------

app.post('/api/erp/payments/allocate', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (!hasPermission(actor, 'invoices')) {
    res.status(403).json({ error: 'Only Finance or Admin staff can allocate invoice payments.' });
    return;
  }

  const db = getDb();
  const subCheck = enforceTenantOperationMiddleware(req.authTenant!, db, {
    moduleRequired: 'advanceInvoices',
  });
  if (subCheck) {
    res.status(subCheck.status).json({ error: subCheck.error, code: subCheck.code });
    return;
  }

  const { receiptNo, paymentDate, paymentTime, method, reference, notes, fxRateToBase, allocations } = req.body ?? {};

  if (!Array.isArray(allocations) || allocations.length === 0) {
    res.status(400).json({ error: 'At least one invoice allocation is required.' });
    return;
  }

  const validAllocs: Array<{ inv: Invoice; amount: number }> = [];
  for (const rawAlloc of allocations) {
    const invId = typeof rawAlloc?.invoiceId === 'string' ? rawAlloc.invoiceId : '';
    const inv = db.invoices[invId];
    if (!inv || inv.tenantId !== actor.tenantId || inv.status === 'cancelled') {
      res.status(400).json({ error: 'One or more target invoices were not found in this workspace.' });
      return;
    }
    const maxRem = Math.max(0, Number((inv.totalDue - inv.paidAmount).toFixed(2)));
    const amt = Math.min(maxRem, Math.max(0, Number(Number(rawAlloc?.amount || 0).toFixed(2))));
    if (amt > 0) validAllocs.push({ inv, amount: amt });
  }

  if (validAllocs.length === 0) {
    res.status(400).json({ error: 'Allocation amounts must be greater than zero.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const primaryInv = validAllocs[0].inv;
  const totalReceipt = Number(validAllocs.reduce((s, a) => s + a.amount, 0).toFixed(2));
  const paymentId = makeSafeId('pay');

  const meta: PaymentAllocation[] = validAllocs.slice(0, 10).map((a) => ({
    invoiceId: a.inv.id,
    invoiceNo: a.inv.invoiceNo,
    amount: a.amount,
  }));

  const cleanMethod =
    method === 'card' || method === 'mpesa' || method === 'cash' || method === 'bank_transfer'
      ? method
      : 'bank_transfer';

  const cleanDate =
    typeof paymentDate === 'string' && paymentDate.trim() ? paymentDate.trim().slice(0, 20) : nowIso.slice(0, 10);
  const rawTime = typeof paymentTime === 'string' ? paymentTime.trim() : '';
  const cleanTime = /^\d{2}:\d{2}/.test(rawTime) ? rawTime.slice(0, 5) : nowIso.slice(11, 16);
  const cleanPaidAt = `${cleanDate}T${cleanTime}:00`;
  const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 400) : '';

  const newPayment: Payment = {
    id: paymentId,
    tenantId: actor.tenantId,
    invoiceId: primaryInv.id,
    invoiceNo: primaryInv.invoiceNo,
    customerEmail: primaryInv.customerEmail,
    customerName: primaryInv.customerName,
    amount: totalReceipt,
    currency: primaryInv.currency,
    fxRateToBase: Math.max(0.0001, Number(fxRateToBase) || 1),
    paymentDate: cleanDate,
    paymentTime: cleanTime,
    paidAt: cleanPaidAt,
    receiptNo:
      typeof receiptNo === 'string' && receiptNo.trim()
        ? receiptNo.trim().slice(0, 60)
        : `RCT-${Date.now().toString(36).toUpperCase()}`,
    reconciled: false,
    allocations: meta,
    method: cleanMethod,
    reference:
      typeof reference === 'string' && reference.trim()
        ? reference.trim().slice(0, 120)
        : `PAY-${Date.now().toString(36).toUpperCase()}`,
    notes: cleanNotes,
    recordedByName: actor.displayName || actor.username,
    status: 'completed',
    paidByUid: actor.id,
    createdAt: nowIso,
  };

  db.payments[paymentId] = newPayment;

  const updatedInvoices: Invoice[] = [];
  for (const item of validAllocs) {
    const newPaid = Number((item.inv.paidAmount + item.amount).toFixed(2));
    item.inv.paidAmount = newPaid;
    item.inv.status = newPaid >= item.inv.totalDue ? 'paid' : 'partial';
    item.inv.updatedAt = nowIso;
    updatedInvoices.push(item.inv);
  }

  recordAuditLog(
    db,
    actor,
    'payment',
    'payments',
    paymentId,
    `Recorded ${cleanMethod} receipt ${newPayment.receiptNo} (${totalReceipt} ${primaryInv.currency}) at ${cleanDate} ${cleanTime} across ${validAllocs.map((a) => a.inv.invoiceNo).join(', ')}.`
  );
  saveDb(db);
  res.status(201).json({ payment: newPayment, invoices: updatedInvoices });
});

type CollectionKey =
  | 'contacts'
  | 'bookings'
  | 'bookingRequests'
  | 'lpos'
  | 'vouchers'
  | 'invoices'
  | 'payments'
  | 'tripExpenses'
  | 'adjustments'
  | 'emailLogs';

const COLLECTION_KEYS: ReadonlySet<CollectionKey> = new Set([
  'contacts',
  'bookings',
  'bookingRequests',
  'lpos',
  'vouchers',
  'invoices',
  'payments',
  'tripExpenses',
  'adjustments',
  'emailLogs',
]);

function canWriteCollection(user: StoredErpUser, col: CollectionKey, method: 'POST' | 'PATCH' | 'DELETE'): boolean {
  if (user.role === 'client') {
    return col === 'bookingRequests' && method === 'POST';
  }
  if (user.role === 'admin') return true;
  if (method === 'DELETE' && col !== 'tripExpenses') return false;
  switch (col) {
    case 'contacts':
      return hasPermission(user, 'contacts') || hasPermission(user, 'bookings') || hasPermission(user, 'invoices');
    case 'bookings':
    case 'bookingRequests':
    case 'tripExpenses':
      return hasPermission(user, 'bookings') || hasPermission(user, 'lpos');
    case 'lpos':
      return hasPermission(user, 'lpos') || hasPermission(user, 'bookings') || hasPermission(user, 'invoices');
    case 'vouchers':
      return hasPermission(user, 'vouchers') || hasPermission(user, 'bookings');
    case 'invoices':
      return hasPermission(user, 'invoices');
    case 'payments':
    case 'adjustments':
      return hasPermission(user, 'invoices') || hasPermission(user, 'reports');
    case 'emailLogs':
      return hasPermission(user, 'overdue') || hasPermission(user, 'invoices');
    default:
      return false;
  }
}

function getPaymentInvoiceAllocationMap(payment: Record<string, unknown>): Map<string, number> {
  const map = new Map<string, number>();
  if (payment.status === 'failed') return map;
  const allocs = Array.isArray(payment.allocations) ? payment.allocations : [];
  if (allocs.length > 0) {
    for (const raw of allocs) {
      if (!raw || typeof raw !== 'object') continue;
      const a = raw as Record<string, unknown>;
      const invId = typeof a.invoiceId === 'string' ? a.invoiceId : '';
      const amt = Math.max(0, Number(a.amount) || 0);
      if (invId && amt > 0) {
        map.set(invId, Number(((map.get(invId) || 0) + amt).toFixed(2)));
      }
    }
    return map;
  }
  const singleInvId = typeof payment.invoiceId === 'string' ? payment.invoiceId : '';
  const singleAmt = Math.max(0, Number(payment.amount) || 0);
  if (singleInvId && singleAmt > 0) {
    map.set(singleInvId, Number(singleAmt.toFixed(2)));
  }
  return map;
}

function getRecordedPaidForInvoice(
  db: ErpDatabase,
  tenantId: string,
  invoiceId: string,
  excludePaymentId?: string
): number {
  let sum = 0;
  for (const p of Object.values(db.payments || {})) {
    if (p.tenantId !== tenantId || p.status === 'failed') continue;
    if (excludePaymentId && p.id === excludePaymentId) continue;
    const allocMap = getPaymentInvoiceAllocationMap(p as unknown as Record<string, unknown>);
    sum += allocMap.get(invoiceId) || 0;
  }
  return Number(sum.toFixed(2));
}

function recalculateInvoicesFromPaymentChange(
  db: ErpDatabase,
  tenantId: string,
  prevPayment: Record<string, unknown> | null,
  nextPayment: Record<string, unknown> | null,
  nowIso: string
): { error?: string; updatedInvoices: Invoice[] } {
  const prevMap = prevPayment ? getPaymentInvoiceAllocationMap(prevPayment) : new Map<string, number>();
  const nextMap = nextPayment ? getPaymentInvoiceAllocationMap(nextPayment) : new Map<string, number>();
  const affectedIds = new Set<string>([...prevMap.keys(), ...nextMap.keys()]);

  const updatedInvoices: Invoice[] = [];
  const pendingUpdates: Array<{ inv: Invoice; nextPaid: number; nextStatus: Invoice['status'] }> = [];

  for (const invId of affectedIds) {
    const inv = db.invoices[invId];
    if (!inv || inv.tenantId !== tenantId) continue;
    const prevAlloc = prevMap.get(invId) || 0;
    const nextAlloc = nextMap.get(invId) || 0;
    const delta = Number((nextAlloc - prevAlloc).toFixed(2));
    if (Math.abs(delta) < 0.0001) continue;

    const currentPaid = Number(inv.paidAmount) || 0;
    const totalDue = Math.max(0, Number(inv.totalDue) || 0);
    const excludeId =
      (nextPayment && typeof nextPayment.id === 'string' && nextPayment.id) ||
      (prevPayment && typeof prevPayment.id === 'string' && prevPayment.id) ||
      undefined;
    const otherRecorded = getRecordedPaidForInvoice(db, tenantId, invId, excludeId);

    if (delta > 0 && currentPaid + delta > totalDue + 0.005) {
      return {
        error: `Updated payment exceeds remaining balance for invoice ${inv.invoiceNo} (max ${Math.max(
          0,
          Number((totalDue - currentPaid + prevAlloc).toFixed(2))
        )} ${inv.currency}).`,
        updatedInvoices: [],
      };
    }

    let nextPaid = Number((currentPaid + delta).toFixed(2));
    if (nextPaid < otherRecorded) {
      nextPaid = otherRecorded;
    }
    if (otherRecorded === 0 && nextAlloc === 0 && Math.abs(currentPaid - prevAlloc) < 0.01) {
      nextPaid = 0;
    }
    nextPaid = Math.max(0, Math.min(totalDue, Number(nextPaid.toFixed(2))));

    const nextStatus = computeEffectiveStatus({
      dueDate: inv.dueDate,
      totalDue,
      paidAmount: nextPaid,
      status: inv.status === 'cancelled' ? 'cancelled' : 'pending',
    });

    pendingUpdates.push({ inv, nextPaid, nextStatus });
  }

  for (const u of pendingUpdates) {
    u.inv.paidAmount = u.nextPaid;
    u.inv.status = u.nextStatus;
    u.inv.updatedAt = nowIso;
    updatedInvoices.push(u.inv);
  }

  return { updatedInvoices };
}

interface LinkedDependencySummary {
  collection: string;
  label: string;
  count: number;
  refs: string[];
}

function findLinkedRecordDependencies(
  db: ErpDatabase,
  tenantId: string,
  col: CollectionKey,
  doc: Record<string, unknown>
): LinkedDependencySummary[] {
  const id = String(doc.id || '');
  const deps: LinkedDependencySummary[] = [];

  const pushDep = (collection: string, label: string, items: Array<Record<string, unknown>>, refField: string) => {
    if (items.length === 0) return;
    const refs = items
      .slice(0, 5)
      .map((it) => String(it[refField] || it.id || ''))
      .filter(Boolean);
    deps.push({ collection, label, count: items.length, refs });
  };

  if (col === 'bookings') {
    pushDep(
      'invoices',
      'invoice(s)',
      Object.values(db.invoices || {}).filter((i) => i.tenantId === tenantId && i.bookingId === id) as unknown as Array<Record<string, unknown>>,
      'invoiceNo'
    );
    pushDep(
      'vouchers',
      'hotel voucher(s)',
      Object.values(db.vouchers || {}).filter((v) => v.tenantId === tenantId && v.bookingId === id) as unknown as Array<Record<string, unknown>>,
      'voucherNo'
    );
    pushDep(
      'lpos',
      'LPO(s)',
      Object.values(db.lpos || {}).filter((l) => l.tenantId === tenantId && l.bookingId === id) as unknown as Array<Record<string, unknown>>,
      'lpoNo'
    );
    pushDep(
      'tripExpenses',
      'trip expense(s)',
      Object.values(db.tripExpenses || {}).filter((e) => e.tenantId === tenantId && e.bookingId === id) as unknown as Array<Record<string, unknown>>,
      'description'
    );
    pushDep(
      'bookingRequests',
      'client request(s)',
      Object.values(db.bookingRequests || {}).filter((r) => r.tenantId === tenantId && r.bookingId === id) as unknown as Array<Record<string, unknown>>,
      'requestType'
    );
  } else if (col === 'contacts') {
    pushDep(
      'bookings',
      'booking(s)',
      Object.values(db.bookings || {}).filter((b) => b.tenantId === tenantId && b.clientId === id) as unknown as Array<Record<string, unknown>>,
      'bookingRef'
    );
    pushDep(
      'invoices',
      'invoice(s)',
      Object.values(db.invoices || {}).filter((i) => i.tenantId === tenantId && i.clientId === id) as unknown as Array<Record<string, unknown>>,
      'invoiceNo'
    );
    pushDep(
      'vouchers',
      'hotel voucher(s)',
      Object.values(db.vouchers || {}).filter((v) => v.tenantId === tenantId && v.supplierId === id) as unknown as Array<Record<string, unknown>>,
      'voucherNo'
    );
    pushDep(
      'lpos',
      'LPO(s)',
      Object.values(db.lpos || {}).filter((l) => l.tenantId === tenantId && l.contactId === id) as unknown as Array<Record<string, unknown>>,
      'lpoNo'
    );
    pushDep(
      'tripExpenses',
      'trip expense(s)',
      Object.values(db.tripExpenses || {}).filter((e) => e.tenantId === tenantId && e.supplierId === id) as unknown as Array<Record<string, unknown>>,
      'description'
    );
    pushDep(
      'adjustments',
      'ledger adjustment(s)',
      Object.values(db.adjustments || {}).filter((a) => a.tenantId === tenantId && a.contactId === id) as unknown as Array<Record<string, unknown>>,
      'reference'
    );
  } else if (col === 'lpos') {
    const lpoNo = typeof doc.lpoNo === 'string' ? doc.lpoNo.trim() : '';
    const linkedInvoiceId = typeof doc.linkedInvoiceId === 'string' ? doc.linkedInvoiceId : '';
    const linkedVoucherId = typeof doc.linkedVoucherId === 'string' ? doc.linkedVoucherId : '';
    const linkedExpenseId = typeof doc.linkedExpenseId === 'string' ? doc.linkedExpenseId : '';

    pushDep(
      'invoices',
      'invoice(s)',
      Object.values(db.invoices || {}).filter(
        (i) => i.tenantId === tenantId && ((linkedInvoiceId && i.id === linkedInvoiceId) || (lpoNo && i.lpoNo === lpoNo))
      ) as unknown as Array<Record<string, unknown>>,
      'invoiceNo'
    );
    pushDep(
      'vouchers',
      'hotel voucher(s)',
      Object.values(db.vouchers || {}).filter(
        (v) => v.tenantId === tenantId && linkedVoucherId && v.id === linkedVoucherId
      ) as unknown as Array<Record<string, unknown>>,
      'voucherNo'
    );
    pushDep(
      'tripExpenses',
      'trip expense(s)',
      Object.values(db.tripExpenses || {}).filter(
        (e) => e.tenantId === tenantId && linkedExpenseId && e.id === linkedExpenseId
      ) as unknown as Array<Record<string, unknown>>,
      'description'
    );
  } else if (col === 'invoices') {
    pushDep(
      'payments',
      'payment receipt(s)',
      Object.values(db.payments || {}).filter((p) => {
        if (p.tenantId !== tenantId) return false;
        const allocMap = getPaymentInvoiceAllocationMap(p as unknown as Record<string, unknown>);
        return allocMap.has(id) || p.invoiceId === id;
      }) as unknown as Array<Record<string, unknown>>,
      'receiptNo'
    );
  } else if (col === 'vouchers') {
    pushDep(
      'tripExpenses',
      'trip expense(s)',
      Object.values(db.tripExpenses || {}).filter((e) => e.tenantId === tenantId && e.voucherId === id) as unknown as Array<Record<string, unknown>>,
      'description'
    );
  }

  return deps;
}

app.post('/api/erp/:collection', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (actor.role === 'superadmin') {
    res.status(403).json({ error: 'Use Superadmin Console endpoints for platform operations.' });
    return;
  }
  const col = req.params.collection as CollectionKey;
  if (!COLLECTION_KEYS.has(col)) {
    res.status(404).json({ error: 'Unknown ERP collection.' });
    return;
  }
  if (!canWriteCollection(actor, col, 'POST')) {
    res.status(403).json({ error: 'You do not have permission to create records in this module.' });
    return;
  }

  const db = getDb();
  const moduleRequired: keyof PackageModules | undefined =
    col === 'vouchers' ? 'vouchers' : col === 'invoices' ? 'advanceInvoices' : undefined;
  const subCheck = enforceTenantOperationMiddleware(req.authTenant!, db, {
    moduleRequired,
    docLimitCheck: col === 'bookings' ? 'booking' : col === 'invoices' ? 'invoice' : undefined,
  });
  if (subCheck) {
    res.status(subCheck.status).json({ error: subCheck.error, code: subCheck.code });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const nowIso = new Date().toISOString();

  // Client portal amendment/cancellation request validation
  if (actor.role === 'client' && col === 'bookingRequests') {
    const bookingId = typeof body.bookingId === 'string' ? body.bookingId : '';
    const booking = db.bookings[bookingId];
    if (!booking || booking.tenantId !== actor.tenantId) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }
    const actorEmailLower = (actor.email || '').trim().toLowerCase();
    const ownsBooking =
      (actor.contactId && booking.clientId === actor.contactId) ||
      (actorEmailLower && booking.clientEmail.trim().toLowerCase() === actorEmailLower);
    if (!ownsBooking) {
      res.status(403).json({ error: 'You can only submit requests for your own bookings.' });
      return;
    }

    const reqId = makeSafeId('breq');
    const createdReq: BookingRequest = {
      id: reqId,
      tenantId: actor.tenantId,
      bookingId: booking.id,
      bookingRef: booking.bookingRef,
      clientId: actor.contactId || booking.clientId,
      clientName: booking.clientName || actor.displayName,
      clientEmail: booking.clientEmail || actor.email,
      requestType: body.requestType === 'cancellation' ? 'cancellation' : 'amendment',
      preferredDates: typeof body.preferredDates === 'string' ? body.preferredDates.trim().slice(0, 120) : '',
      message: typeof body.message === 'string' ? body.message.trim().slice(0, 800) : '',
      status: 'pending',
      staffNotes: '',
      requestedByUid: actor.id,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (!createdReq.message) {
      res.status(400).json({ error: 'Please include details for your request.' });
      return;
    }
    db.bookingRequests[reqId] = createdReq;
    saveDb(db);
    res.status(201).json({ item: createdReq });
    return;
  }

  const requestedId = typeof body.id === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(body.id) ? body.id : '';
  const docId = requestedId || makeSafeId(col.slice(0, 4));
  if (!db[col]) {
    (db as unknown as Record<string, Record<string, unknown>>)[col] = {};
  }
  const table = db[col] as unknown as Record<string, Record<string, unknown>>;

  const record: Record<string, unknown> = {
    ...body,
    id: docId,
    tenantId: actor.tenantId,
    createdBy: typeof body.createdBy === 'string' && body.createdBy ? body.createdBy : actor.id,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  let updatedInvoices: Invoice[] | undefined;
  if (col === 'payments') {
    const recalc = recalculateInvoicesFromPaymentChange(db, actor.tenantId, null, record, nowIso);
    if (recalc.error) {
      res.status(400).json({ error: recalc.error });
      return;
    }
    updatedInvoices = recalc.updatedInvoices;
  }

  table[docId] = record;
  const createLabel =
    String(record.invoiceNo || record.voucherNo || record.lpoNo || record.bookingRef || record.name || docId).slice(0, 60);
  recordAuditLog(db, actor, 'create', col, docId, `Created ${col.slice(0, -1)} ${createLabel}.`);
  saveDb(db);
  res.status(201).json(updatedInvoices ? { item: record, invoices: updatedInvoices } : { item: record });
});

app.patch('/api/erp/:collection/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (actor.role === 'superadmin') {
    res.status(403).json({ error: 'Use Superadmin Console endpoints for platform operations.' });
    return;
  }
  const col = req.params.collection as CollectionKey;
  if (!COLLECTION_KEYS.has(col)) {
    res.status(404).json({ error: 'Unknown ERP collection.' });
    return;
  }
  if (!canWriteCollection(actor, col, 'PATCH')) {
    res.status(403).json({ error: 'You do not have permission to update records in this module.' });
    return;
  }

  const db = getDb();
  const moduleRequired: keyof PackageModules | undefined =
    col === 'vouchers' ? 'vouchers' : col === 'invoices' ? 'advanceInvoices' : undefined;
  const subCheck = enforceTenantOperationMiddleware(req.authTenant!, db, { moduleRequired });
  if (subCheck) {
    res.status(subCheck.status).json({ error: subCheck.error, code: subCheck.code });
    return;
  }
  const table = db[col] as unknown as Record<string, Record<string, unknown>>;
  const existing = table[req.params.id];
  if (!existing || existing.tenantId !== actor.tenantId) {
    res.status(404).json({ error: 'Record not found in this business workspace.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const updates = { ...(req.body ?? {}) } as Record<string, unknown>;
  delete updates.id;
  delete updates.tenantId;
  delete updates.createdBy;
  delete updates.createdAt;

  // Guard against manual paidAmount overwrites on invoices backed by recorded payment receipts
  if (col === 'invoices') {
    const nextTotalDue =
      'totalDue' in updates ? Math.max(0, Number(updates.totalDue) || 0) : Math.max(0, Number(existing.totalDue) || 0);
    const prevPaid = Math.max(0, Number(existing.paidAmount) || 0);
    const recordedTotal = getRecordedPaidForInvoice(db, actor.tenantId, req.params.id);

    if ('paidAmount' in updates) {
      const requestedPaid = Number(updates.paidAmount);
      if (!Number.isFinite(requestedPaid) || requestedPaid < 0) {
        res.status(400).json({ error: 'Amount Paid must be a non-negative number.' });
        return;
      }
      if (recordedTotal > 0 && Math.abs(requestedPaid - prevPaid) > 0.005) {
        res.status(409).json({
          error: `Amount Paid is locked to recorded payment receipts (${recordedTotal}). Edit or delete the payment receipt(s) instead so the invoice balance stays accurate.`,
          code: 'PAYMENT_LEDGER_LOCKED',
          recordedTotal,
        });
        return;
      }
      updates.paidAmount = Math.min(nextTotalDue, Math.max(0, Number(requestedPaid.toFixed(2))));
    } else if (prevPaid > nextTotalDue) {
      if (recordedTotal > nextTotalDue + 0.005) {
        res.status(409).json({
          error: `Total Due (${nextTotalDue}) cannot be less than recorded payment receipts (${recordedTotal}). Delete or adjust payment receipts first.`,
          code: 'TOTAL_BELOW_PAYMENTS',
          recordedTotal,
        });
        return;
      }
      updates.paidAmount = nextTotalDue;
    }

    const effectivePaid =
      'paidAmount' in updates ? Number(updates.paidAmount) || 0 : prevPaid;
    const effectiveDueDate =
      typeof updates.dueDate === 'string' ? updates.dueDate : String(existing.dueDate || '');
    const requestedStatus =
      typeof updates.status === 'string' ? updates.status : String(existing.status || 'pending');
    updates.status = computeEffectiveStatus({
      dueDate: effectiveDueDate,
      totalDue: nextTotalDue,
      paidAmount: effectivePaid,
      status: requestedStatus === 'cancelled' ? 'cancelled' : 'pending',
    });
  }

  const updated: Record<string, unknown> = {
    ...existing,
    ...updates,
    updatedAt: nowIso,
  };

  let updatedInvoices: Invoice[] | undefined;
  if (col === 'payments') {
    if ('amount' in updates) {
      const amt = Number(updates.amount);
      if (!Number.isFinite(amt) || amt < 0) {
        res.status(400).json({ error: 'Payment amount must be a valid non-negative number.' });
        return;
      }
      updated.amount = Number(amt.toFixed(2));
      // Keep single-invoice allocation array synced when editing amount directly
      if (
        !('allocations' in updates) &&
        Array.isArray(existing.allocations) &&
        existing.allocations.length === 1 &&
        existing.allocations[0] &&
        typeof existing.allocations[0] === 'object'
      ) {
        updated.allocations = [
          { ...(existing.allocations[0] as Record<string, unknown>), amount: updated.amount },
        ];
      }
    }
    if ('status' in updates && !['completed', 'pending', 'failed'].includes(String(updates.status))) {
      res.status(400).json({ error: 'Invalid payment status.' });
      return;
    }

    const recalc = recalculateInvoicesFromPaymentChange(db, actor.tenantId, existing, updated, nowIso);
    if (recalc.error) {
      res.status(400).json({ error: recalc.error });
      return;
    }
    updatedInvoices = recalc.updatedInvoices;
  }

  table[req.params.id] = updated;
  const updateLabel =
    String(updated.invoiceNo || updated.voucherNo || updated.lpoNo || updated.bookingRef || updated.receiptNo || updated.name || req.params.id).slice(0, 60);
  const affectedSummary =
    updatedInvoices && updatedInvoices.length > 0
      ? ` (recalculated ${updatedInvoices.map((i) => `${i.invoiceNo}: ${i.paidAmount}/${i.totalDue} ${i.status}`).join(', ')})`
      : '';
  recordAuditLog(
    db,
    actor,
    'update',
    col,
    req.params.id,
    col === 'payments' && 'reconciled' in updates && Object.keys(updates).length === 1
      ? `${updates.reconciled ? 'Reconciled' : 'Unreconciled'} payment ${updateLabel}.`
      : `Updated ${col.slice(0, -1)} ${updateLabel}${affectedSummary}.`
  );
  saveDb(db);
  res.json(updatedInvoices ? { item: updated, invoices: updatedInvoices } : { item: updated });
});

app.delete('/api/erp/:collection/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (actor.role === 'superadmin') {
    res.status(403).json({ error: 'Use Superadmin Console endpoints for platform operations.' });
    return;
  }
  const col = req.params.collection as CollectionKey;
  if (!COLLECTION_KEYS.has(col)) {
    res.status(404).json({ error: 'Unknown ERP collection.' });
    return;
  }
  if (!canWriteCollection(actor, col, 'DELETE')) {
    res.status(403).json({ error: 'You do not have permission to delete records in this module.' });
    return;
  }

  const db = getDb();
  const moduleRequired: keyof PackageModules | undefined =
    col === 'vouchers' ? 'vouchers' : col === 'invoices' ? 'advanceInvoices' : undefined;
  const subCheck = enforceTenantOperationMiddleware(req.authTenant!, db, { moduleRequired });
  if (subCheck) {
    res.status(subCheck.status).json({ error: subCheck.error, code: subCheck.code });
    return;
  }
  const table = db[col] as unknown as Record<string, Record<string, unknown>>;
  const existing = table[req.params.id];
  if (!existing || existing.tenantId !== actor.tenantId) {
    res.status(404).json({ error: 'Record not found in this business workspace.' });
    return;
  }

  const deleteLabel =
    String(existing.invoiceNo || existing.voucherNo || existing.lpoNo || existing.bookingRef || existing.receiptNo || existing.name || req.params.id).slice(0, 60);

  // Protect against orphaned child records
  const linkedDeps = findLinkedRecordDependencies(db, actor.tenantId, col, existing);
  if (linkedDeps.length > 0) {
    const summaryParts = linkedDeps.map((d) => `${d.count} ${d.label}`);
    res.status(409).json({
      error: `Cannot delete ${col.slice(0, -1)} ${deleteLabel} because it is still linked to ${summaryParts.join(', ')}. Delete or unlink those records first.`,
      code: 'HAS_LINKED_RECORDS',
      linkedRecords: linkedDeps,
    });
    return;
  }

  let updatedInvoices: Invoice[] | undefined;
  const nowIso = new Date().toISOString();
  if (col === 'payments') {
    const recalc = recalculateInvoicesFromPaymentChange(db, actor.tenantId, existing, null, nowIso);
    if (recalc.error) {
      res.status(400).json({ error: recalc.error });
      return;
    }
    updatedInvoices = recalc.updatedInvoices;
  }

  delete table[req.params.id];
  const affectedSummary =
    updatedInvoices && updatedInvoices.length > 0
      ? ` (recalculated ${updatedInvoices.map((i) => `${i.invoiceNo}: ${i.paidAmount}/${i.totalDue} ${i.status}`).join(', ')})`
      : '';
  recordAuditLog(db, actor, 'delete', col, req.params.id, `Deleted ${col.slice(0, -1)} ${deleteLabel}${affectedSummary}.`);
  saveDb(db);
  res.json(
    updatedInvoices
      ? { deleted: true, id: req.params.id, invoices: updatedInvoices }
      : { deleted: true, id: req.params.id }
  );
});

// ---------------------------------------------------------------------------
// 5. Overdue Email Dispatch & Payment Gateway Authorization
// ---------------------------------------------------------------------------

app.post('/api/emails/send-overdue', requireAuth, async (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (!hasPermission(actor, 'overdue') && !hasPermission(actor, 'invoices')) {
    res.status(403).json({ error: 'You do not have permission to send overdue reminders.' });
    return;
  }
  const subCheck = enforceTenantOperationMiddleware(req.authTenant!, getDb());
  if (subCheck) {
    res.status(subCheck.status).json({ error: subCheck.error, code: subCheck.code });
    return;
  }

  try {
    const {
      invoiceId,
      recipientEmail,
      customerName,
      invoiceNo,
      lpoNo,
      amountDueLabel,
      dueDate,
      portalUrl,
      agencyName,
      agencyEmail,
      agencyPhone,
    } = req.body ?? {};

    if (!isValidEmail(recipientEmail)) {
      res.status(400).json({ error: 'Valid recipientEmail is required.' });
      return;
    }
    if (typeof invoiceNo !== 'string' || !invoiceNo.trim()) {
      res.status(400).json({ error: 'invoiceNo is required.' });
      return;
    }

    const safeAgencyName =
      typeof agencyName === 'string' && agencyName.trim() ? agencyName.trim() : req.authTenant!.name;
    const safeCustomer =
      typeof customerName === 'string' && customerName.trim() ? customerName.trim() : 'Valued Client';
    const safeDue = typeof dueDate === 'string' && dueDate.trim() ? dueDate.trim() : 'Past Due';
    const safeAmount =
      typeof amountDueLabel === 'string' && amountDueLabel.trim() ? amountDueLabel.trim() : 'Balance Due';
    const safePortalUrl =
      typeof portalUrl === 'string' && /^https?:\/\//i.test(portalUrl)
        ? portalUrl
        : `${process.env.APP_URL || ''}`;

    const subject = `Payment Reminder: Overdue Invoice ${invoiceNo} — ${safeAgencyName}`;
    const bodyText = [
      `Dear ${safeCustomer},`,
      '',
      `This is a reminder from ${safeAgencyName} that Invoice ${invoiceNo}${
        lpoNo ? ` (LPO: ${lpoNo})` : ''
      } had a due date of ${safeDue} and currently has an outstanding balance of ${safeAmount}.`,
      '',
      safePortalUrl
        ? `You can view your invoice PDF and complete a secure online payment directly through our client portal:\n${safePortalUrl}`
        : '',
      '',
      `If payment has already been remitted, please share your confirmation reference by replying to ${
        agencyEmail || 'our accounts team'
      }.`,
      '',
      `Warm regards,`,
      `${safeAgencyName}`,
      `${agencyPhone || ''}`,
    ]
      .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
      .join('\n');

    const smtp = getSmtpConfig();
    let deliveryMode: 'smtp_sent' | 'outbox_queued' = 'outbox_queued';

    if (smtp.configured) {
      const transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.port === 465,
        auth: {
          user: smtp.user,
          pass: smtp.pass,
        },
      });

      await transporter.sendMail({
        from: smtp.from,
        replyTo: isValidEmail(agencyEmail) ? agencyEmail : undefined,
        to: recipientEmail,
        subject,
        text: bodyText,
      });
      deliveryMode = 'smtp_sent';
    }

    const db = getDb();
    const nowIso = new Date().toISOString();
    const logId = makeSafeId('elog');
    db.emailLogs[logId] = {
      id: logId,
      tenantId: actor.tenantId,
      invoiceId: typeof invoiceId === 'string' ? invoiceId : '',
      invoiceNo: invoiceNo.trim().slice(0, 40),
      recipientEmail,
      subject: subject.slice(0, 240),
      bodyPreview: bodyText.slice(0, 1950),
      deliveryMode,
      sentByUid: actor.id,
      createdAt: nowIso,
    };

    if (typeof invoiceId === 'string' && db.invoices[invoiceId]?.tenantId === actor.tenantId) {
      const inv = db.invoices[invoiceId];
      inv.lastReminderSentAt = nowIso;
      inv.reminderCount = (inv.reminderCount || 0) + 1;
      inv.updatedAt = nowIso;
    }

    recordAuditLog(
      db,
      actor,
      'email',
      'invoices',
      typeof invoiceId === 'string' && invoiceId ? invoiceId : invoiceNo.trim().slice(0, 40),
      `Dispatched overdue reminder (${deliveryMode === 'smtp_sent' ? 'SMTP' : 'outbox'}) for ${invoiceNo.trim()} to ${recipientEmail}.`
    );
    saveDb(db);

    res.json({
      deliveryMode,
      subject,
      bodyPreview: bodyText.slice(0, 1950),
      smtpConfigured: smtp.configured,
    });
  } catch (error) {
    console.error('Error dispatching overdue reminder:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to process email dispatch.',
    });
  }
});

app.post('/api/erp/overdue/run-scheduled', requireAuth, async (req: AuthedRequest, res: Response) => {
  const actor = req.authUser!;
  if (actor.role === 'superadmin') {
    res.status(403).json({ error: 'Use Superadmin Console endpoints for platform operations.' });
    return;
  }
  if (!hasPermission(actor, 'overdue') && !hasPermission(actor, 'invoices')) {
    res.status(403).json({ error: 'You do not have permission to run scheduled overdue reminders.' });
    return;
  }

  const db = getDb();
  const tenant = db.tenants[actor.tenantId];
  const subCheck = enforceTenantOperationMiddleware(tenant, db, {
    moduleRequired: 'automatedOverdueEmails',
  });
  if (subCheck) {
    res.status(subCheck.status).json({ error: subCheck.error, code: subCheck.code });
    return;
  }

  const sched = tenant.overdueReminderSettings || { enabled: false, frequencyDays: 7, lastAutoRunAt: '' };
  const frequencyDays = Math.min(90, Math.max(1, Math.round(Number(sched.frequencyDays) || 7)));
  const cooldownMs = frequencyDays * 86_400_000;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const originUrl =
    typeof req.body?.portalOrigin === 'string' && /^https?:\/\//i.test(req.body.portalOrigin)
      ? req.body.portalOrigin
      : process.env.APP_URL || '';

  const overdueInvoices = Object.values(db.invoices).filter(
    (inv) => inv.tenantId === tenant.id && computeEffectiveStatus(inv) === 'overdue' && isValidEmail(inv.customerEmail)
  );

  const smtp = getSmtpConfig();
  const transporter = smtp.configured
    ? nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.port === 465,
        auth: { user: smtp.user, pass: smtp.pass },
      })
    : null;

  let processed = 0;
  let smtpSent = 0;
  let outboxQueued = 0;
  let skippedRecent = 0;

  for (const inv of overdueInvoices) {
    const lastSentMs = inv.lastReminderSentAt ? new Date(inv.lastReminderSentAt).getTime() : 0;
    if (lastSentMs && !Number.isNaN(lastSentMs) && nowMs - lastSentMs < cooldownMs) {
      skippedRecent += 1;
      continue;
    }

    const balance = Math.max(0, inv.totalDue - inv.paidAmount);
    const amountDueLabel = formatMoney(balance, inv.currency);
    const portalUrl = originUrl
      ? `${originUrl.replace(/\/$/, '')}/?portal=1&tenant=${encodeURIComponent(tenant.id)}&invoice=${encodeURIComponent(inv.id)}`
      : '';
    const subject = `Payment Reminder: Overdue Invoice ${inv.invoiceNo} — ${tenant.name}`;
    const bodyText = [
      `Dear ${inv.customerName || 'Valued Client'},`,
      '',
      `This is a reminder from ${tenant.name} that Invoice ${inv.invoiceNo}${
        inv.lpoNo ? ` (LPO: ${inv.lpoNo})` : ''
      } had a due date of ${inv.dueDate || 'Past Due'} and currently has an outstanding balance of ${amountDueLabel}.`,
      '',
      portalUrl
        ? `You can view your invoice PDF and complete a secure online payment directly through our client portal:\n${portalUrl}`
        : '',
      '',
      `If payment has already been remitted, please share your confirmation reference by replying to ${
        tenant.email || 'our accounts team'
      }.`,
      '',
      `Warm regards,`,
      `${tenant.name}`,
      `${tenant.phone || ''}`,
    ]
      .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
      .join('\n');

    let deliveryMode: 'smtp_sent' | 'outbox_queued' = 'outbox_queued';
    if (transporter) {
      try {
        await transporter.sendMail({
          from: smtp.from,
          replyTo: isValidEmail(tenant.email) ? tenant.email : undefined,
          to: inv.customerEmail,
          subject,
          text: bodyText,
        });
        deliveryMode = 'smtp_sent';
        smtpSent += 1;
      } catch (err) {
        console.error('Scheduled reminder SMTP failure for', inv.invoiceNo, err);
        outboxQueued += 1;
      }
    } else {
      outboxQueued += 1;
    }

    const logId = makeSafeId('elog');
    db.emailLogs[logId] = {
      id: logId,
      tenantId: tenant.id,
      invoiceId: inv.id,
      invoiceNo: inv.invoiceNo.slice(0, 40),
      recipientEmail: inv.customerEmail,
      subject: subject.slice(0, 240),
      bodyPreview: bodyText.slice(0, 1950),
      deliveryMode,
      sentByUid: actor.id,
      createdAt: nowIso,
    };
    inv.lastReminderSentAt = nowIso;
    inv.reminderCount = (inv.reminderCount || 0) + 1;
    inv.updatedAt = nowIso;
    processed += 1;
  }

  tenant.overdueReminderSettings = {
    enabled: Boolean(sched.enabled),
    frequencyDays,
    lastAutoRunAt: nowIso,
  };
  tenant.updatedAt = nowIso;

  recordAuditLog(
    db,
    actor,
    'email',
    'overdue_schedule',
    tenant.id,
    `Scheduled reminder run processed ${processed} overdue invoice(s) (${smtpSent} SMTP, ${outboxQueued} queued, ${skippedRecent} skipped within ${frequencyDays}d cooldown).`
  );
  saveDb(db);

  res.json({
    processed,
    smtpSent,
    outboxQueued,
    skippedRecent,
    lastAutoRunAt: nowIso,
    overdueReminderSettings: tenant.overdueReminderSettings,
  });
});

app.post('/api/payments/authorize', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const {
      amount,
      currency,
      method,
      invoiceNo,
      payerEmail,
      cardNumber,
      cardExpiry,
      cardCvc,
      mpesaPhone,
      bankReference,
    } = req.body ?? {};

    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      res.status(400).json({ error: 'Payment amount must be greater than zero.' });
      return;
    }
    if (!['card', 'mpesa', 'bank_transfer'].includes(method)) {
      res.status(400).json({ error: 'Unsupported payment method.' });
      return;
    }

    let reference = '';
    if (method === 'card') {
      const digits = String(cardNumber || '').replace(/\s+/g, '');
      if (!/^\d{13,19}$/.test(digits)) {
        res.status(400).json({ error: 'Enter a valid 13–19 digit card number.' });
        return;
      }
      if (!/^\d{2}\/\d{2}$/.test(String(cardExpiry || '').trim())) {
        res.status(400).json({ error: 'Enter expiry in MM/YY format.' });
        return;
      }
      if (!/^\d{3,4}$/.test(String(cardCvc || '').trim())) {
        res.status(400).json({ error: 'Enter a valid 3 or 4 digit security code.' });
        return;
      }
      const last4 = digits.slice(-4);
      reference = `CARD-${last4}-${Date.now().toString(36).toUpperCase()}`;
    } else if (method === 'mpesa') {
      const phone = String(mpesaPhone || '').replace(/[\s-]/g, '');
      if (!/^(\+?254|0)[17]\d{8}$/.test(phone)) {
        res.status(400).json({ error: 'Enter a valid M-Pesa phone number (e.g. +254712345678 or 0712345678).' });
        return;
      }
      reference = `MPESA-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    } else {
      const ref = String(bankReference || '').trim();
      if (ref.length < 4 || ref.length > 80) {
        res.status(400).json({ error: 'Enter a valid bank wire / EFT reference code (4–80 characters).' });
        return;
      }
      reference = `EFT-${ref.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40).toUpperCase()}`;
    }

    res.json({
      authorized: true,
      reference,
      amount: Number(numAmount.toFixed(2)),
      currency: currency || 'USD',
      invoiceNo: String(invoiceNo || ''),
      payerEmail: String(payerEmail || ''),
      authorizedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Payment authorization error:', error);
    res.status(500).json({ error: 'Payment authorization failed.' });
  }
});

async function startServer() {
  const PORT = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  getDb();

  const httpServer = http.createServer(app);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

const IS_SERVERLESS_RUNTIME = Boolean(
  process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT
);

if (!IS_SERVERLESS_RUNTIME) {
  void startServer();
}

export { app };
export default app;
