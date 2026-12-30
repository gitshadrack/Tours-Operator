import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { normalizeAppearance } from '../utils/theme';
import {
  demoCreateDoc,
  demoCreateUser,
  demoDeleteDoc,
  demoDeleteUser,
  demoFetchAuditLogs,
  demoSendOverdueEmail,
  demoUpdateDoc,
  demoUpdateTenant,
  demoUpdateUser,
  enterDemoMode,
  exitDemoMode,
  getDemoBootstrap,
  isDemoMode,
} from './demoMode';
import {
  computeEffectiveStatus,
  DEFAULT_PACKAGE_MODULES,
  DEFAULT_ROLE_PERMISSIONS,
  generateSafeId,
  sanitizeIdSegment,
  sanitizeLogoUrl,
  SUBSCRIPTION_PLANS,
  type AppPermission,
  type AuditLogEntry,
  type Booking,
  type BookingRequest,
  type Contact,
  type CurrencyCode,
  type EmailLog,
  type ErpUser,
  type Invoice,
  type LedgerAdjustment,
  type LocalPurchaseOrder,
  type MonthlyEarningsPoint,
  type PackageInterval,
  type PackageModules,
  type Payment,
  type PaymentAllocation,
  type PaymentMethod,
  type PlatformSettings,
  type SubscriptionPackage,
  type SubscriptionPaymentMethod,
  type SubscriptionStatus,
  type SubscriptionTransaction,
  type SuperadminOverviewResponse,
  type SuperadminTenantSummary,
  type Tenant,
  type TripExpense,
  type UserRole,
  type Voucher,
  type YearlyEarningsPoint,
} from '../types';

export { isDemoMode };

export function apiEnterDemoMode(): AuthResponse {
  const res = enterDemoMode();
  inMemoryToken = res.token;
  return res;
}

export const SUPERADMIN_EMAIL = 'sysnettechs@gmail.com';
const OFFLINE_CACHE_KEY = 'tour_erp_offline_snapshot_v1';
const ACTIVE_TENANT_KEY = 'tour_erp_active_tenant_id';
const IMPERSONATED_TENANT_KEY = 'tour_erp_impersonated_tenant_id';
const QUERY_LIMIT = 500;

export interface OfflineSnapshotEnvelope {
  cachedAt: string;
  userId: string;
  tenantId: string;
  data: BootstrapResponse;
}

export interface PendingWorkspaceInvite {
  id: string;
  tenantId: string;
  tenantName: string;
  prefix: string;
  firstName: string;
  lastName: string;
  displayName: string;
  email: string;
  username: string;
  role: Exclude<UserRole, 'superadmin'>;
  customRoleName?: string;
  permissions: AppPermission[];
  allowedUnitCodes: string[];
  defaultUnitCode: string;
  contactId?: string;
  status: 'pending' | 'accepted' | 'revoked';
}

export interface WorkspaceDiscoveryResult {
  firebaseUser: FirebaseUser;
  emailVerified: boolean;
  isSuperadmin: boolean;
  alohaExists: boolean;
  memberships: Array<{ tenant: Tenant; user: ErpUser }>;
  pendingInvites: PendingWorkspaceInvite[];
}

// --- Session / Storage Helpers (kept compatible with existing imports) ---
let inMemoryToken: string | null = null;
let onUnauthorizedHandler: ((message: string) => void) | null = null;

export function setAuthToken(token: string | null, _rememberMe?: boolean): void {
  inMemoryToken = token;
  if (!token) {
    clearActiveTenantSelection();
    clearOfflineSnapshot();
  }
}

export function getAuthToken(): string | null {
  return inMemoryToken || (auth.currentUser ? auth.currentUser.uid : null);
}

export function isPersistentSession(): boolean {
  return true;
}

export function setOnUnauthorizedHandler(handler: ((message: string) => void) | null): void {
  onUnauthorizedHandler = handler;
}

export function getActiveTenantId(): string | null {
  try {
    return (
      window.sessionStorage.getItem(IMPERSONATED_TENANT_KEY) ||
      window.localStorage.getItem(ACTIVE_TENANT_KEY) ||
      null
    );
  } catch {
    return null;
  }
}

export function setActiveTenantId(tenantId: string | null, impersonating = false): void {
  try {
    if (impersonating) {
      if (tenantId) window.sessionStorage.setItem(IMPERSONATED_TENANT_KEY, tenantId);
      else window.sessionStorage.removeItem(IMPERSONATED_TENANT_KEY);
    } else {
      window.sessionStorage.removeItem(IMPERSONATED_TENANT_KEY);
      if (tenantId) window.localStorage.setItem(ACTIVE_TENANT_KEY, tenantId);
      else window.localStorage.removeItem(ACTIVE_TENANT_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getImpersonatedTenantId(): string | null {
  try {
    return window.sessionStorage.getItem(IMPERSONATED_TENANT_KEY) || null;
  } catch {
    return null;
  }
}

function clearActiveTenantSelection(): void {
  try {
    window.sessionStorage.removeItem(IMPERSONATED_TENANT_KEY);
    window.localStorage.removeItem(ACTIVE_TENANT_KEY);
  } catch {
    // Ignore
  }
}

export function saveOfflineSnapshot(data: BootstrapResponse): void {
  try {
    if (typeof window === 'undefined') return;
    if (!data?.user?.id || !data?.tenant?.id || data.subscriptionState?.isLocked) return;
    const envelope: OfflineSnapshotEnvelope = {
      cachedAt: new Date().toISOString(),
      userId: data.user.id,
      tenantId: data.tenant.id,
      data,
    };
    window.localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(envelope));
  } catch {
    // Ignore storage quota restrictions
  }
}

export function loadOfflineSnapshot(
  expectedUserId?: string,
  expectedTenantId?: string
): OfflineSnapshotEnvelope | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(OFFLINE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineSnapshotEnvelope;
    if (!parsed?.cachedAt || !parsed?.data?.user || !parsed?.data?.tenant) return null;
    if (expectedUserId && parsed.userId !== expectedUserId) return null;
    if (expectedTenantId && parsed.tenantId !== expectedTenantId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearOfflineSnapshot(): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(OFFLINE_CACHE_KEY);
    }
  } catch {
    // Ignore
  }
}

// --- Data Normalization & Defaults ---
function normalizeValue(val: unknown): unknown {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (Array.isArray(val)) {
    return val.map(normalizeValue);
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = normalizeValue(v);
      }
    }
    return out;
  }
  return val;
}

function normalizeDoc<T>(id: string, data: DocumentData): T {
  const norm = normalizeValue(data) as Record<string, unknown>;
  if (!norm.id) norm.id = id;
  if (typeof norm.role === 'string' && ('uid' in norm || 'email' in norm || 'username' in norm)) {
    const rawRole = norm.role.trim().toLowerCase();
    if (rawRole === 'owner') {
      norm.role = 'admin';
    }
    const role = (norm.role as UserRole) || 'reservations';
    if (!Array.isArray(norm.allowedUnitCodes) || norm.allowedUnitCodes.length === 0) {
      norm.allowedUnitCodes = ['ALL'];
    }
    if (!Array.isArray(norm.permissions) || norm.permissions.length === 0) {
      norm.permissions = DEFAULT_ROLE_PERMISSIONS[role] || ['dashboard'];
    }
    if (typeof norm.isActive !== 'boolean') {
      const legacyStatus = String(norm.status || '').trim().toLowerCase();
      norm.isActive =
        norm.active === false ||
        legacyStatus === 'inactive' ||
        legacyStatus === 'disabled' ||
        legacyStatus === 'suspended'
          ? false
          : true;
    }
    if (typeof norm.defaultUnitCode !== 'string' || !norm.defaultUnitCode) norm.defaultUnitCode = 'HQ';
    if (typeof norm.displayName !== 'string' || !norm.displayName) {
      norm.displayName = String(norm.username || norm.email || 'User');
    }
    if (typeof norm.username !== 'string' || !norm.username) {
      norm.username = String(norm.email || 'user').split('@')[0];
    }
    if (typeof norm.firstName !== 'string') norm.firstName = String(norm.displayName);
    if (typeof norm.lastName !== 'string') norm.lastName = '';
  }
  if (typeof norm.subscriptionStatus === 'string' && 'ownerUid' in norm) {
    if (!Array.isArray(norm.businessUnits) || norm.businessUnits.length === 0) {
      norm.businessUnits = [
        { code: 'HQ', name: 'Headquarters', city: '', invoicePrefix: 'INV', voucherPrefix: 'VCH' },
      ];
    }
    if (!norm.enabledModules || typeof norm.enabledModules !== 'object') {
      norm.enabledModules = { ...DEFAULT_PACKAGE_MODULES };
    } else {
      norm.enabledModules = { ...DEFAULT_PACKAGE_MODULES, ...(norm.enabledModules as Record<string, boolean>) };
    }
    if (typeof norm.isActive !== 'boolean') norm.isActive = true;
    if (typeof norm.packageName !== 'string' || !norm.packageName) {
      norm.packageName = String(norm.plan || norm.packageId || '');
    }
    const rawSubStatus = String(norm.subscriptionStatus || '').trim().toLowerCase();
    if (rawSubStatus === 'trialing' || rawSubStatus === 'trial') {
      norm.subscriptionStatus = 'Trial';
    } else if (rawSubStatus === 'paid' || rawSubStatus === 'active') {
      norm.subscriptionStatus = 'Active';
    } else if (rawSubStatus === 'waiting approval' || rawSubStatus === 'pending') {
      norm.subscriptionStatus = 'Waiting Approval';
    } else if (rawSubStatus === 'expired') {
      norm.subscriptionStatus = 'Expired';
    } else if (rawSubStatus === 'inactive') {
      norm.subscriptionStatus = 'Inactive';
    }
  }
  return norm as T;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Timestamp) && !(v instanceof Date)) {
      // Preserve FieldValue objects (like serverTimestamp())
      if ('_methodName' in v) {
        out[k] = v;
      } else {
        out[k] = stripUndefined(v as Record<string, unknown>);
      }
    } else if (Array.isArray(v)) {
      out[k] = v.map((item) =>
        item && typeof item === 'object' && !Array.isArray(item)
          ? stripUndefined(item as Record<string, unknown>)
          : item
      );
    } else {
      out[k] = v;
    }
  }
  return out;
}

function defaultPlatformSettings(): PlatformSettings {
  return {
    appName: 'Tours & Travels Agency Operations',
    logoUrl: '',
    supportEmail: SUPERADMIN_EMAIL,
    supportPhone: '',
    defaultCurrency: 'USD',
    gracePeriodDays: 3,
    paymentInstructions:
      'Pay via Bank Transfer or M-Pesa and enter the transaction reference in Settings → Subscriptions for approval.',
    enabledGateways: {
      bankTransfer: true,
      mpesa: true,
      card: true,
    },
    demoLoginEnabled: true,
    operationsGuideEnabled: true,
  };
}

function defaultPackages(): SubscriptionPackage[] {
  return (['starter', 'growth', 'enterprise'] as const).map((k, idx) => {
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
        ...DEFAULT_PACKAGE_MODULES,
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
}

function isCurrentUserSuperadmin(): boolean {
  const user = auth.currentUser;
  return Boolean(user?.emailVerified && user.email?.toLowerCase() === SUPERADMIN_EMAIL);
}

function makeSuperadminUser(fbUser: FirebaseUser): ErpUser {
  const email = (fbUser.email || SUPERADMIN_EMAIL).toLowerCase();
  return {
    id: fbUser.uid,
    tenantId: 'platform',
    isSuperadmin: true,
    prefix: '',
    firstName: 'Platform',
    lastName: 'Superadmin',
    displayName: fbUser.displayName || 'Platform Superadmin',
    email,
    username: email.split('@')[0] || 'superadmin',
    role: 'superadmin',
    permissions: ['dashboard', 'users', 'settings'],
    allowedUnitCodes: ['ALL'],
    defaultUnitCode: 'HQ',
    isActive: true,
  };
}

function makePlaceholderPlatformTenant(): Tenant {
  return {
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
    enabledModules: { ...DEFAULT_PACKAGE_MODULES },
    trialEndsAt: '',
    currentPeriodEnd: '2099-12-31',
    ownerUid: auth.currentUser?.uid || '',
    ownerEmail: SUPERADMIN_EMAIL,
  };
}

function computeSubscriptionState(tenant: Tenant, graceDays = 3): SubscriptionStateInfo {
  if (!tenant.isActive) {
    return { effectiveStatus: 'Inactive', isLocked: true, lockReason: 'This agency workspace has been deactivated by the administrator.' };
  }
  const today = new Date().toISOString().slice(0, 10);
  const status = String(tenant.subscriptionStatus || '').trim().toLowerCase();
  if (status === 'waiting approval' || status === 'pending') {
    return { effectiveStatus: 'Waiting Approval', isLocked: false };
  }
  if (status === 'trial' || status === 'trialing') {
    const trialEnd = tenant.trialEndsAt || tenant.currentPeriodEnd;
    if (trialEnd && trialEnd.slice(0, 10) < today) {
      const graceEnd = new Date(`${trialEnd.slice(0, 10)}T00:00:00Z`);
      graceEnd.setUTCDate(graceEnd.getUTCDate() + Math.max(0, graceDays));
      if (new Date() > graceEnd) {
        return {
          effectiveStatus: 'Expired',
          isLocked: true,
          lockReason: `Trial period ended on ${trialEnd.slice(0, 10)}. Please renew to continue.`,
        };
      }
    }
    return { effectiveStatus: 'Trial', isLocked: false };
  }
  if (status === 'active' || status === 'paid') {
    if (tenant.currentPeriodEnd && tenant.currentPeriodEnd.slice(0, 10) < today) {
      const graceEnd = new Date(`${tenant.currentPeriodEnd.slice(0, 10)}T00:00:00Z`);
      graceEnd.setUTCDate(graceEnd.getUTCDate() + Math.max(0, graceDays));
      if (new Date() > graceEnd) {
        return {
          effectiveStatus: 'Expired',
          isLocked: true,
          lockReason: `Subscription ended on ${tenant.currentPeriodEnd.slice(0, 10)}. Please renew to continue.`,
        };
      }
    }
    return { effectiveStatus: 'Active', isLocked: false };
  }
  if (status === 'expired') {
    return { effectiveStatus: 'Expired', isLocked: true, lockReason: 'Your subscription has expired. Please renew to restore access.' };
  }
  return { effectiveStatus: 'Inactive', isLocked: true, lockReason: 'Workspace is inactive.' };
}

function addIntervalDays(interval: PackageInterval): number {
  if (interval === 'Quarterly') return 90;
  if (interval === 'Yearly') return 365;
  if (interval === 'Lifetime') return 36500;
  return 30;
}

function addDaysIso(startIso: string, days: number): string {
  const base = startIso ? new Date(`${startIso.slice(0, 10)}T00:00:00Z`) : new Date();
  if (Number.isNaN(base.getTime())) return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function requireSignedInVerified(): FirebaseUser {
  const user = auth.currentUser;
  if (!user) {
    onUnauthorizedHandler?.('Please sign in to continue.');
    throw new Error('Please sign in to continue.');
  }
  if (!user.emailVerified) {
    throw new Error('Please verify your email address first before accessing workspace data.');
  }
  return user;
}

async function ensureAuthTokenReady(forceRefresh = false): Promise<FirebaseUser> {
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const user = requireSignedInVerified();
  try {
    await user.getIdToken(forceRefresh);
  } catch (err) {
    if (!auth.currentUser) {
      onUnauthorizedHandler?.('Your sign-in session ended. Please sign in again.');
      throw new Error('Your sign-in session ended. Please sign in again.');
    }
    throw err;
  }
  return user;
}

function isPermissionDeniedError(err: unknown): boolean {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
  const msg = err instanceof Error ? err.message : String(err);
  return code === 'permission-denied' || msg.toLowerCase().includes('missing or insufficient permissions');
}

function requireActiveTenantId(): string {
  const tid = getActiveTenantId();
  if (!tid || tid === 'platform') {
    throw new Error('No active company workspace selected.');
  }
  return tid;
}

async function writeAuditLog(
  tenantId: string,
  action: AuditLogEntry['action'],
  entityType: string,
  entityId: string,
  summary: string
): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !tenantId || tenantId === 'platform') return;
  try {
    const id = generateSafeId('aud');
    await setDoc(doc(db, 'tenants', tenantId, 'auditLogs', id), {
      id,
      tenantId,
      actorUid: fbUser.uid,
      actorName: fbUser.displayName || fbUser.email || 'User',
      actorRole: isCurrentUserSuperadmin() ? 'superadmin' : 'admin',
      action,
      entityType: entityType.slice(0, 60),
      entityId: String(entityId || '').slice(0, 100),
      summary: summary.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit trail write
  }
}

async function fetchPlatformPackagesAndSettings(): Promise<{
  packages: SubscriptionPackage[];
  settings: PlatformSettings;
}> {
  let settings = defaultPlatformSettings();
  let packages = defaultPackages();
  try {
    const [settingsSnap, pkgsSnap] = await Promise.all([
      getDoc(doc(db, 'platformSettings', 'default')),
      getDocs(query(collection(db, 'platformPackages'), limit(50))),
    ]);
    if (settingsSnap.exists()) {
      settings = { ...settings, ...normalizeDoc<PlatformSettings>('default', settingsSnap.data()) };
    }
    if (!pkgsSnap.empty) {
      packages = pkgsSnap.docs
        .map((d) => normalizeDoc<SubscriptionPackage>(d.id, d.data()))
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    }
  } catch {
    // Fallback cleanly to defaults if platform docs haven't been initialized yet
  }
  return { packages, settings };
}

function formatAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-in is not yet enabled in Firebase Console. Enable it under Authentication → Sign-in method → Email/Password, or use Continue with Google.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Sign-in popup was closed before completing.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Invalid email or password.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Try signing in instead.';
  }
  if (code === 'auth/weak-password') {
    return 'Password should be at least 6 characters.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many failed attempts. Please wait a moment and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return `This domain ("${host}") is not yet authorized in Firebase Authentication. Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains, then try signing in again.`;
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while reaching Firebase Authentication.';
  }
  return err instanceof Error ? err.message : 'Authentication failed.';
}

// --- Public Exported Types (matching existing components) ---
export interface LoginPayload {
  username: string;
  password: string;
  rememberMe?: boolean;
}

export interface RegisterBusinessPayload {
  name: string;
  legalName: string;
  branchCode: string;
  poBoxAddress: string;
  voucherAddress: string;
  phone: string;
  email: string;
  taxPin: string;
  currency: CurrencyCode;
  packageId: string;
  plan?: string;
  seedSampleData: boolean;
  adminPrefix: string;
  adminFirstName: string;
  adminLastName: string;
  adminUsername: string;
  adminPassword?: string;
  adminConfirmPassword?: string;
}

export interface AuthResponse {
  token: string;
  user: ErpUser;
  tenant: Tenant;
  impersonatedBy?: ErpUser | null;
}

export interface SubscriptionStateInfo {
  effectiveStatus: SubscriptionStatus;
  isLocked: boolean;
  lockReason?: string;
}

export interface BootstrapResponse {
  user: ErpUser;
  tenant: Tenant;
  impersonatedBy?: ErpUser | null;
  subscriptionState: SubscriptionStateInfo;
  availablePackages: SubscriptionPackage[];
  platformSettings: PlatformSettings;
  myTransactions: SubscriptionTransaction[];
  contacts: Contact[];
  bookings: Booking[];
  bookingRequests: BookingRequest[];
  lpos: LocalPurchaseOrder[];
  invoices: Invoice[];
  vouchers: Voucher[];
  payments: Payment[];
  tripExpenses: TripExpense[];
  adjustments: LedgerAdjustment[];
  emailLogs: EmailLog[];
  users: ErpUser[];
  loadWarnings?: string[];
}

export interface CreateUserPayload {
  prefix: string;
  firstName: string;
  lastName: string;
  email: string;
  username: string;
  password?: string;
  confirmPassword?: string;
  role: UserRole;
  customRoleName?: string;
  permissions: AppPermission[];
  allowedUnitCodes: string[];
  defaultUnitCode: string;
  isActive: boolean;
  contactId?: string;
}

export interface UpdateUserPayload {
  prefix?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  username?: string;
  newPassword?: string;
  confirmPassword?: string;
  role?: UserRole;
  customRoleName?: string;
  permissions?: AppPermission[];
  allowedUnitCodes?: string[];
  defaultUnitCode?: string;
  isActive?: boolean;
  contactId?: string;
}

export interface LiveFxRatesResponse {
  base: CurrencyCode;
  rates: Record<CurrencyCode, number>;
  inverseToBase: Record<CurrencyCode, number>;
  provider: string;
  updatedAt: string;
  isLive: boolean;
  cached: boolean;
}

// --- Express Stateless External Proxy (FX Rates & Best-Effort SMTP) ---
export async function apiFetchLiveFxRates(
  base: CurrencyCode,
  refresh = false
): Promise<LiveFxRatesResponse> {
  const qs = new URLSearchParams({ base });
  if (refresh) qs.set('refresh', '1');
  const res = await fetch(`/api/fx/rates?${qs.toString()}`);
  if (!res.ok) throw new Error(`FX rates unavailable (${res.status})`);
  return (await res.json()) as LiveFxRatesResponse;
}

export async function apiFetchPublicPlatform(): Promise<{
  platformSettings: PlatformSettings;
  packages: SubscriptionPackage[];
}> {
  if (auth.currentUser?.emailVerified) {
    const { packages, settings } = await fetchPlatformPackagesAndSettings();
    return { platformSettings: settings, packages };
  }
  const settings = defaultPlatformSettings();
  try {
    const flagSnap = await getDoc(doc(db, 'publicConfig', 'features'));
    if (flagSnap.exists()) {
      const data = flagSnap.data();
      if (typeof data.demoLoginEnabled === 'boolean') {
        settings.demoLoginEnabled = data.demoLoginEnabled;
      }
      if (typeof data.operationsGuideEnabled === 'boolean') {
        settings.operationsGuideEnabled = data.operationsGuideEnabled;
      }
    }
  } catch {
    // Keep defaults if offline or rules not yet deployed
  }
  return {
    platformSettings: settings,
    packages: defaultPackages(),
  };
}

// --- Firebase Auth Methods ---
export async function apiSignInWithGoogle(rememberMe = true): Promise<FirebaseUser> {
  try {
    await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(auth, provider);
    await cred.user.getIdToken(true).catch(() => undefined);
    inMemoryToken = cred.user.uid;
    return cred.user;
  } catch (err) {
    throw new Error(formatAuthError(err));
  }
}

export async function apiSignInWithEmail(
  email: string,
  password: string,
  rememberMe = true
): Promise<FirebaseUser> {
  try {
    await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
    const cred = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
    await cred.user.getIdToken(true).catch(() => undefined);
    inMemoryToken = cred.user.uid;
    return cred.user;
  } catch (err) {
    throw new Error(formatAuthError(err));
  }
}

export async function apiRegisterWithEmail(
  email: string,
  password: string,
  rememberMe = true
): Promise<FirebaseUser> {
  try {
    await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
    const cred = await createUserWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
    try {
      await sendEmailVerification(cred.user);
    } catch {
      // Allow UI to trigger manual resend if needed
    }
    inMemoryToken = cred.user.uid;
    return cred.user;
  } catch (err) {
    throw new Error(formatAuthError(err));
  }
}

export async function apiSendPasswordReset(email: string): Promise<void> {
  try {
    await sendPasswordResetEmail(auth, email.trim().toLowerCase());
  } catch (err) {
    throw new Error(formatAuthError(err));
  }
}

export async function apiSendVerificationEmail(): Promise<void> {
  if (!auth.currentUser) throw new Error('Sign in first to verify your email.');
  try {
    await sendEmailVerification(auth.currentUser);
  } catch (err) {
    throw new Error(formatAuthError(err));
  }
}

export async function apiSignOut(): Promise<void> {
  if (isDemoMode()) {
    exitDemoMode();
    clearActiveTenantSelection();
    clearOfflineSnapshot();
    inMemoryToken = null;
    return;
  }
  clearActiveTenantSelection();
  clearOfflineSnapshot();
  inMemoryToken = null;
  await firebaseSignOut(auth);
}

// Legacy wrapper (kept so any existing imports compile)
export async function apiLogin(payload: LoginPayload): Promise<AuthResponse> {
  const email = payload.username.trim();
  if (!email.includes('@')) {
    throw new Error(
      'On free Firebase, please sign in with your Email Address (or Continue with Google). Custom usernames are shown inside your workspace as your handle.'
    );
  }
  const fbUser = await apiSignInWithEmail(email, payload.password, Boolean(payload.rememberMe));
  const discovery = await apiDiscoverWorkspaces(fbUser);
  if (!discovery.emailVerified) {
    throw new Error('Please check your inbox and verify your email address before signing in.');
  }
  if (discovery.isSuperadmin && !getImpersonatedTenantId()) {
    return {
      token: fbUser.uid,
      user: makeSuperadminUser(fbUser),
      tenant: makePlaceholderPlatformTenant(),
    };
  }
  if (discovery.memberships.length > 0) {
    const first = discovery.memberships[0];
    setActiveTenantId(first.tenant.id);
    return { token: fbUser.uid, user: first.user, tenant: first.tenant };
  }
  throw new Error('No workspace assigned yet. Accept your email invite or register a new business.');
}

// --- Workspace Discovery & Onboarding ---
export async function apiDiscoverWorkspaces(
  fbUserParam?: FirebaseUser | null
): Promise<WorkspaceDiscoveryResult> {
  const fbUser = fbUserParam ?? auth.currentUser;
  if (!fbUser) {
    throw new Error('Not signed in.');
  }
  await fbUser.reload().catch(() => undefined);
  if (fbUser.emailVerified) {
    await fbUser.getIdToken(true).catch(() => undefined);
  }
  const email = (fbUser.email || '').toLowerCase();
  const isSuperadmin = Boolean(fbUser.emailVerified && email === SUPERADMIN_EMAIL);

  if (!fbUser.emailVerified) {
    return {
      firebaseUser: fbUser,
      emailVerified: false,
      isSuperadmin: false,
      alohaExists: false,
      memberships: [],
      pendingInvites: [],
    };
  }

  let alohaExists = false;
  if (isSuperadmin) {
    try {
      const alohaSnap = await getDoc(doc(db, 'tenants', 'aloha_ats'));
      alohaExists = alohaSnap.exists();
    } catch {
      alohaExists = false;
    }
  }

  const memberships: Array<{ tenant: Tenant; user: ErpUser }> = [];
  try {
    const memSnap = await getDocs(
      query(collectionGroup(db, 'members'), where('uid', '==', fbUser.uid), limit(20))
    );
    for (const d of memSnap.docs) {
      const member = normalizeDoc<ErpUser>(d.id, d.data());
      if (!member.tenantId || member.isActive === false) continue;
      try {
        const tSnap = await getDoc(doc(db, 'tenants', member.tenantId));
        if (tSnap.exists()) {
          memberships.push({
            tenant: normalizeDoc<Tenant>(tSnap.id, tSnap.data()),
            user: { ...member, isSuperadmin },
          });
        }
      } catch {
        // Ignore unreadable tenant
      }
    }
  } catch (err) {
    console.warn('Workspace membership lookup warning:', err);
  }

  const pendingInvites: PendingWorkspaceInvite[] = [];
  if (email) {
    try {
      const invSnap = await getDocs(
        query(collectionGroup(db, 'invites'), where('email', '==', email), limit(20))
      );
      for (const d of invSnap.docs) {
        const inv = normalizeDoc<PendingWorkspaceInvite>(d.id, d.data());
        if (inv.status === 'pending' && !memberships.some((m) => m.tenant.id === inv.tenantId)) {
          pendingInvites.push(inv);
        }
      }
    } catch (err) {
      console.warn('Workspace invite lookup warning:', err);
    }
  }

  return {
    firebaseUser: fbUser,
    emailVerified: fbUser.emailVerified,
    isSuperadmin,
    alohaExists,
    memberships,
    pendingInvites,
  };
}

export async function apiAcceptInvite(invite: PendingWorkspaceInvite): Promise<AuthResponse> {
  const fbUser = requireSignedInVerified();
  const email = (fbUser.email || '').toLowerCase();
  if (invite.email.toLowerCase() !== email) {
    throw new Error('This invitation belongs to a different email address.');
  }
  const memberRef = doc(db, 'tenants', invite.tenantId, 'members', fbUser.uid);
  const inviteRef = doc(db, 'tenants', invite.tenantId, 'invites', invite.id);
  const displayName =
    invite.displayName ||
    [invite.prefix, invite.firstName, invite.lastName].filter(Boolean).join(' ').trim() ||
    fbUser.displayName ||
    email.split('@')[0];

  const memberPayload: Record<string, unknown> = stripUndefined({
    id: fbUser.uid,
    uid: fbUser.uid,
    tenantId: invite.tenantId,
    inviteId: invite.id,
    isSuperadmin: false,
    prefix: invite.prefix || '',
    firstName: invite.firstName || displayName,
    lastName: invite.lastName || '',
    displayName,
    email,
    username: invite.username || email.split('@')[0].slice(0, 40),
    role: invite.role,
    customRoleName: invite.customRoleName || '',
    permissions: invite.permissions || DEFAULT_ROLE_PERMISSIONS[invite.role] || ['dashboard'],
    allowedUnitCodes: invite.allowedUnitCodes || ['ALL'],
    defaultUnitCode: invite.defaultUnitCode || 'HQ',
    isActive: true,
    contactId: invite.contactId || '',
    lastLoginAt: new Date().toISOString(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    const batch = writeBatch(db);
    batch.set(memberRef, memberPayload);
    batch.update(inviteRef, {
      status: 'accepted',
      acceptedByUid: fbUser.uid,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tenants/${invite.tenantId}/invites/${invite.id}`);
  }

  const tenantSnap = await getDoc(doc(db, 'tenants', invite.tenantId));
  if (!tenantSnap.exists()) {
    throw new Error('Workspace could not be loaded after accepting invite.');
  }
  const tenant = normalizeDoc<Tenant>(tenantSnap.id, tenantSnap.data());
  const user = normalizeDoc<ErpUser>(fbUser.uid, {
    ...memberPayload,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  setActiveTenantId(tenant.id);
  await writeAuditLog(tenant.id, 'auth', 'member', fbUser.uid, `${displayName} accepted email invite as ${invite.role}.`);
  return { token: fbUser.uid, user, tenant };
}

export async function apiInitializeAlohaWorkspace(): Promise<AuthResponse> {
  const fbUser = await ensureAuthTokenReady();
  if (!isCurrentUserSuperadmin()) {
    throw new Error('Only the platform owner can initialize the Aloha Tours & Safaris workspace.');
  }

  const tenantId = 'aloha_ats';
  const tenantRef = doc(db, 'tenants', tenantId);
  const existing = await getDoc(tenantRef);
  const pkgs = defaultPackages();
  const settings = defaultPlatformSettings();

  const batch = writeBatch(db);

  // Ensure platform settings & default packages exist
  batch.set(
    doc(db, 'platformSettings', 'default'),
    stripUndefined({
      ...settings,
      updatedAt: serverTimestamp(),
    }),
    { merge: true }
  );
  for (const pkg of pkgs) {
    batch.set(
      doc(db, 'platformPackages', pkg.id),
      stripUndefined({
        ...pkg,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      { merge: true }
    );
  }

  let tenant: Tenant;
  if (!existing.exists()) {
    tenant = {
      id: tenantId,
      name: 'Aloha Tours & Safaris',
      legalName: 'Aloha Tours & Safaris Ltd.',
      logoUrl: '',
      poBoxAddress: 'P.O. Box 12345 - 00100, Nairobi, Kenya',
      voucherAddress: 'P.O. Box 12345 - 00100, Nairobi, Kenya',
      phone: '+254 700 000 000',
      email: SUPERADMIN_EMAIL,
      taxPin: '',
      defaultClause: 'Please confirm reservation and invoice Aloha Tours & Safaris. Extras payable direct by guest.',
      businessUnits: [
        { code: 'ATS', name: 'Aloha HQ (Nairobi)', city: 'Nairobi', invoicePrefix: 'INV', voucherPrefix: 'VCH' },
        { code: 'MSA', name: 'Mombasa Coast Desk', city: 'Mombasa', invoicePrefix: 'MSA-INV', voucherPrefix: 'MSA-VCH' },
      ],
      currency: 'USD',
      isActive: true,
      packageId: 'enterprise',
      packageName: 'Enterprise Multi-Branch',
      plan: 'enterprise',
      subscriptionStatus: 'Active',
      billingCycle: 'annual',
      maxBusinessUnits: 0,
      maxUsers: 0,
      monthlyDocLimit: 0,
      enabledModules: { ...DEFAULT_PACKAGE_MODULES },
      trialEndsAt: '',
      currentPeriodEnd: '2035-12-31',
      ownerUid: fbUser.uid,
      ownerEmail: SUPERADMIN_EMAIL,
    };
    batch.set(
      tenantRef,
      stripUndefined({
        ...tenant,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  } else {
    tenant = normalizeDoc<Tenant>(existing.id, existing.data());
  }

  const memberPayload: Record<string, unknown> = stripUndefined({
    id: fbUser.uid,
    uid: fbUser.uid,
    tenantId,
    isSuperadmin: true,
    prefix: '',
    firstName: 'Aloha',
    lastName: 'Admin',
    displayName: fbUser.displayName || 'Aloha Admin',
    email: SUPERADMIN_EMAIL,
    username: 'aloha_admin',
    role: 'admin',
    permissions: DEFAULT_ROLE_PERMISSIONS.admin,
    allowedUnitCodes: ['ALL'],
    defaultUnitCode: tenant.businessUnits[0]?.code || 'ATS',
    isActive: true,
    lastLoginAt: new Date().toISOString(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'tenants', tenantId, 'members', fbUser.uid), memberPayload, { merge: true });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tenants/${tenantId}`);
  }

  setActiveTenantId(tenantId, false);
  await writeAuditLog(tenantId, 'settings', 'tenant', tenantId, 'Initialized Aloha Tours & Safaris workspace in Firestore.');
  return {
    token: fbUser.uid,
    user: normalizeDoc<ErpUser>(fbUser.uid, { ...memberPayload, createdAt: new Date().toISOString() }),
    tenant,
  };
}

export async function apiRegisterBusiness(payload: RegisterBusinessPayload): Promise<AuthResponse> {
  const fbUser = requireSignedInVerified();
  const email = (fbUser.email || '').toLowerCase();
  const { packages } = await fetchPlatformPackagesAndSettings();
  const pkg = packages.find((p) => p.id === payload.packageId) || packages[0] || defaultPackages()[0];

  const slugBase = sanitizeIdSegment(payload.name.toLowerCase()).slice(0, 36) || 'agency';
  const tenantId = `${slugBase}_${Date.now().toString(36).slice(-4)}`;
  const unitCode = (payload.branchCode || 'HQ').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'HQ';
  const trialEndsAt = addDaysIso(new Date().toISOString(), pkg.trialDays || 14);

  const tenant: Tenant = {
    id: tenantId,
    name: payload.name.trim(),
    legalName: payload.legalName.trim() || `${payload.name.trim()} Ltd.`,
    logoUrl: '',
    poBoxAddress: payload.poBoxAddress.trim(),
    voucherAddress: (payload.voucherAddress || payload.poBoxAddress).trim(),
    phone: payload.phone.trim(),
    email: (payload.email || email).trim(),
    taxPin: payload.taxPin.trim(),
    defaultClause: 'Extras payable directly by the guest. Please invoice the agency for contracted services.',
    businessUnits: [
      { code: unitCode, name: `${payload.name.trim()} (${unitCode})`, city: '', invoicePrefix: 'INV', voucherPrefix: 'VCH' },
    ],
    currency: payload.currency || 'USD',
    isActive: true,
    packageId: pkg.id,
    packageName: pkg.name,
    plan: pkg.id,
    subscriptionStatus: 'Trial',
    billingCycle: 'monthly',
    maxBusinessUnits: pkg.maxBusinessUnits ?? 0,
    maxUsers: pkg.maxUsers ?? 0,
    monthlyDocLimit: pkg.maxMonthlyDocs ?? 0,
    enabledModules: pkg.modules || { ...DEFAULT_PACKAGE_MODULES },
    trialEndsAt,
    currentPeriodEnd: trialEndsAt,
    ownerUid: fbUser.uid,
    ownerEmail: email,
  };

  const displayName =
    [payload.adminPrefix, payload.adminFirstName, payload.adminLastName].filter(Boolean).join(' ').trim() ||
    fbUser.displayName ||
    'Agency Admin';
  const member: ErpUser = {
    id: fbUser.uid,
    tenantId,
    prefix: payload.adminPrefix || '',
    firstName: payload.adminFirstName.trim() || 'Admin',
    lastName: payload.adminLastName.trim(),
    displayName,
    email,
    username: (payload.adminUsername || email.split('@')[0]).trim().slice(0, 40),
    role: 'admin',
    permissions: DEFAULT_ROLE_PERMISSIONS.admin,
    allowedUnitCodes: ['ALL'],
    defaultUnitCode: unitCode,
    isActive: true,
    lastLoginAt: new Date().toISOString(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'tenants', tenantId),
      stripUndefined({
        ...tenant,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    batch.set(
      doc(db, 'tenants', tenantId, 'members', fbUser.uid),
      stripUndefined({
        ...member,
        uid: fbUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tenants/${tenantId}`);
  }

  setActiveTenantId(tenantId, false);
  await writeAuditLog(tenantId, 'create', 'tenant', tenantId, `Created agency workspace "${tenant.name}".`);
  return { token: fbUser.uid, user: member, tenant };
}

export async function apiEnterTenantWorkspace(tenantId: string): Promise<AuthResponse> {
  const fbUser = await ensureAuthTokenReady();
  const [tenantSnap, memberSnap] = await Promise.all([
    getDoc(doc(db, 'tenants', tenantId)),
    getDoc(doc(db, 'tenants', tenantId, 'members', fbUser.uid)),
  ]);
  if (!tenantSnap.exists()) throw new Error('Workspace not found.');
  const tenant = normalizeDoc<Tenant>(tenantSnap.id, tenantSnap.data());
  let user: ErpUser;
  if (memberSnap.exists()) {
    user = {
      ...normalizeDoc<ErpUser>(memberSnap.id, memberSnap.data()),
      isSuperadmin: isCurrentUserSuperadmin(),
    };
    await updateDoc(doc(db, 'tenants', tenantId, 'members', fbUser.uid), {
      lastLoginAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);
  } else if (isCurrentUserSuperadmin()) {
    user = {
      ...makeSuperadminUser(fbUser),
      tenantId,
      role: 'admin',
      permissions: DEFAULT_ROLE_PERMISSIONS.admin,
      defaultUnitCode: tenant.businessUnits[0]?.code || 'HQ',
    };
  } else {
    throw new Error('You do not have access to this workspace.');
  }
  setActiveTenantId(tenantId, false);
  return { token: fbUser.uid, user, tenant };
}

export async function apiStopImpersonation(): Promise<AuthResponse> {
  const fbUser = requireSignedInVerified();
  if (!isCurrentUserSuperadmin()) {
    throw new Error('Only superadmin can return to the platform console.');
  }
  clearActiveTenantSelection();
  return {
    token: fbUser.uid,
    user: makeSuperadminUser(fbUser),
    tenant: makePlaceholderPlatformTenant(),
    impersonatedBy: null,
  };
}

export async function apiRestoreSession(): Promise<AuthResponse> {
  if (isDemoMode()) {
    const boot = getDemoBootstrap();
    inMemoryToken = boot.user.id;
    return {
      token: boot.user.id,
      user: boot.user,
      tenant: boot.tenant,
      impersonatedBy: null,
    };
  }
  const fbUser = await ensureAuthTokenReady();
  const impersonatedId = getImpersonatedTenantId();
  if (impersonatedId && isCurrentUserSuperadmin()) {
    const tSnap = await getDoc(doc(db, 'tenants', impersonatedId));
    if (tSnap.exists()) {
      const tenant = normalizeDoc<Tenant>(tSnap.id, tSnap.data());
      return {
        token: fbUser.uid,
        user: {
          ...makeSuperadminUser(fbUser),
          tenantId: tenant.id,
          role: 'admin',
          permissions: DEFAULT_ROLE_PERMISSIONS.admin,
          defaultUnitCode: tenant.businessUnits[0]?.code || 'HQ',
        },
        tenant,
        impersonatedBy: makeSuperadminUser(fbUser),
      };
    }
    setActiveTenantId(null, true);
  }
  const savedTenantId = getActiveTenantId();
  if (savedTenantId && savedTenantId !== 'platform') {
    try {
      return await apiEnterTenantWorkspace(savedTenantId);
    } catch {
      clearActiveTenantSelection();
    }
  }
  if (isCurrentUserSuperadmin()) {
    return {
      token: fbUser.uid,
      user: makeSuperadminUser(fbUser),
      tenant: makePlaceholderPlatformTenant(),
    };
  }
  const discovery = await apiDiscoverWorkspaces(fbUser);
  if (discovery.memberships.length > 0) {
    const first = discovery.memberships[0];
    setActiveTenantId(first.tenant.id);
    return { token: fbUser.uid, user: first.user, tenant: first.tenant };
  }
  throw new Error('NO_WORKSPACE');
}

// --- Bootstrap (Loads Entire Active Tenant From Firestore) ---
async function readSubcollection<T>(
  tenantId: string,
  subName: string,
  extraConstraints: ReturnType<typeof where>[] = [],
  warnings?: string[]
): Promise<T[]> {
  const runQuery = async () => {
    const q = query(collection(db, 'tenants', tenantId, subName), ...extraConstraints, limit(QUERY_LIMIT));
    const snap = await getDocs(q);
    return snap.docs.map((d) => normalizeDoc<T>(d.id, d.data()));
  };
  try {
    return await runQuery();
  } catch (err) {
    if (isPermissionDeniedError(err) && auth.currentUser) {
      try {
        await auth.currentUser.getIdToken(true);
        return await runQuery();
      } catch (retryErr) {
        const msg = retryErr instanceof Error ? retryErr.message : String(retryErr);
        console.warn(`Failed reading ${tenantId}/${subName}:`, retryErr);
        warnings?.push(`${subName}: ${msg}`);
        return [];
      }
    }
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`Failed reading ${tenantId}/${subName}:`, err);
    warnings?.push(`${subName}: ${msg}`);
    return [];
  }
}

export async function apiFetchBootstrap(): Promise<BootstrapResponse> {
  if (isDemoMode()) {
    return getDemoBootstrap();
  }
  const fbUser = await ensureAuthTokenReady();
  const tenantId = requireActiveTenantId();
  const impersonatedId = getImpersonatedTenantId();
  const isSuper = isCurrentUserSuperadmin();

  const [tenantSnap, memberSnap, platform] = await Promise.all([
    getDoc(doc(db, 'tenants', tenantId)),
    getDoc(doc(db, 'tenants', tenantId, 'members', fbUser.uid)),
    fetchPlatformPackagesAndSettings(),
  ]);

  if (!tenantSnap.exists()) {
    handleFirestoreError(new Error('Tenant document not found'), OperationType.GET, `tenants/${tenantId}`);
  }

  const tenant = normalizeDoc<Tenant>(tenantSnap.id, tenantSnap.data());
  let currentUser: ErpUser;
  if (impersonatedId && isSuper) {
    currentUser = {
      ...makeSuperadminUser(fbUser),
      tenantId,
      role: 'admin',
      permissions: DEFAULT_ROLE_PERMISSIONS.admin,
      defaultUnitCode: tenant.businessUnits[0]?.code || 'HQ',
    };
  } else if (memberSnap.exists()) {
    currentUser = {
      ...normalizeDoc<ErpUser>(memberSnap.id, memberSnap.data()),
      isSuperadmin: isSuper,
    };
  } else if (isSuper) {
    currentUser = {
      ...makeSuperadminUser(fbUser),
      tenantId,
      role: 'admin',
      permissions: DEFAULT_ROLE_PERMISSIONS.admin,
      defaultUnitCode: tenant.businessUnits[0]?.code || 'HQ',
    };
  } else {
    throw new Error('You do not have an active membership in this workspace.');
  }

  const subscriptionState = computeSubscriptionState(tenant, platform.settings.gracePeriodDays);
  const isClient = currentUser.role === 'client';

  let contacts: Contact[] = [];
  let bookings: Booking[] = [];
  let bookingRequests: BookingRequest[] = [];
  let lpos: LocalPurchaseOrder[] = [];
  let invoices: Invoice[] = [];
  let vouchers: Voucher[] = [];
  let payments: Payment[] = [];
  let tripExpenses: TripExpense[] = [];
  let adjustments: LedgerAdjustment[] = [];
  let emailLogs: EmailLog[] = [];
  let users: ErpUser[] = [];
  let myTransactions: SubscriptionTransaction[] = [];

  const loadWarnings: string[] = [];
  if (!isSuper && currentUser.isActive === false) {
    loadWarnings.push(
      `Your member account (${currentUser.email || fbUser.email}) is marked inactive in workspace "${tenantId}". Ask a workspace admin to reactivate your user account.`
    );
  } else if (!isSuper && currentUser.role === 'superadmin') {
    loadWarnings.push(
      `Your member record in "${tenantId}" still has role "superadmin", which is blocked by workspace security rules for non-superadmin emails. Ask ${SUPERADMIN_EMAIL} to change your role to "admin" (or another staff role) in User Management.`
    );
  }

  if (isClient) {
    const emailLower = (currentUser.email || '').toLowerCase();
    const clientFilter = currentUser.contactId
      ? [where('clientId', '==', currentUser.contactId)]
      : [where('customerEmail', '==', emailLower)];
    const bookingFilter = currentUser.contactId
      ? [where('clientId', '==', currentUser.contactId)]
      : [where('clientEmail', '==', emailLower)];

    const [cList, bList, brList, iList, pList] = await Promise.all([
      currentUser.contactId
        ? readSubcollection<Contact>(tenantId, 'contacts', [where('id', '==', currentUser.contactId)], loadWarnings)
        : Promise.resolve([]),
      readSubcollection<Booking>(tenantId, 'bookings', bookingFilter, loadWarnings),
      readSubcollection<BookingRequest>(tenantId, 'bookingRequests', [where('requestedByUid', '==', fbUser.uid)], loadWarnings),
      readSubcollection<Invoice>(tenantId, 'invoices', clientFilter, loadWarnings),
      readSubcollection<Payment>(tenantId, 'payments', [where('customerEmail', '==', emailLower)], loadWarnings),
    ]);
    contacts = cList;
    bookings = bList;
    bookingRequests = brList;
    invoices = iList;
    payments = pList;
    users = [currentUser];
  } else {
    const canListInvites = isSuper || currentUser.role === 'admin';
    const [
      cList,
      bList,
      brList,
      lpoList,
      iList,
      vList,
      pList,
      expList,
      adjList,
      emList,
      memList,
      invList,
      txSnap,
    ] = await Promise.all([
      readSubcollection<Contact>(tenantId, 'contacts', [], loadWarnings),
      readSubcollection<Booking>(tenantId, 'bookings', [], loadWarnings),
      readSubcollection<BookingRequest>(tenantId, 'bookingRequests', [], loadWarnings),
      readSubcollection<LocalPurchaseOrder>(tenantId, 'lpos', [], loadWarnings),
      readSubcollection<Invoice>(tenantId, 'invoices', [], loadWarnings),
      readSubcollection<Voucher>(tenantId, 'vouchers', [], loadWarnings),
      readSubcollection<Payment>(tenantId, 'payments', [], loadWarnings),
      readSubcollection<TripExpense>(tenantId, 'tripExpenses', [], loadWarnings),
      readSubcollection<LedgerAdjustment>(tenantId, 'adjustments', [], loadWarnings),
      readSubcollection<EmailLog>(tenantId, 'emailLogs', [], loadWarnings),
      readSubcollection<ErpUser>(tenantId, 'members', [], loadWarnings),
      canListInvites
        ? readSubcollection<PendingWorkspaceInvite>(tenantId, 'invites', [], loadWarnings)
        : Promise.resolve([]),
      getDocs(query(collection(db, 'subscriptionTransactions'), where('tenantId', '==', tenantId), limit(100))).catch(
        () => null
      ),
    ]);

    contacts = cList;
    bookings = bList;
    bookingRequests = brList;
    lpos = lpoList;
    invoices = iList;
    vouchers = vList;
    payments = pList;
    tripExpenses = expList;
    adjustments = adjList;
    emailLogs = emList;
    myTransactions = txSnap
      ? txSnap.docs.map((d) => normalizeDoc<SubscriptionTransaction>(d.id, d.data()))
      : [];

    const pendingAsUsers: ErpUser[] = invList
      .filter((inv) => inv.status === 'pending')
      .map((inv) => ({
        id: `invite:${inv.id}`,
        tenantId,
        prefix: inv.prefix || '',
        firstName: inv.firstName || '',
        lastName: inv.lastName || '',
        displayName: inv.displayName || inv.email,
        email: inv.email,
        username: inv.username || inv.email.split('@')[0],
        role: inv.role,
        customRoleName: inv.customRoleName,
        permissions: inv.permissions || DEFAULT_ROLE_PERMISSIONS[inv.role],
        allowedUnitCodes: inv.allowedUnitCodes || ['ALL'],
        defaultUnitCode: inv.defaultUnitCode || tenant.businessUnits[0]?.code || 'HQ',
        isActive: false,
        contactId: inv.contactId,
        lastLoginAt: 'INVITED',
      }));
    users = [...memList, ...pendingAsUsers];
  }

  const response: BootstrapResponse = {
    user: currentUser,
    tenant,
    impersonatedBy: impersonatedId && isSuper ? makeSuperadminUser(fbUser) : null,
    subscriptionState,
    availablePackages: platform.packages,
    platformSettings: platform.settings,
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
    loadWarnings,
  };
  if (loadWarnings.length === 0) {
    saveOfflineSnapshot(response);
  }
  return response;
}

// --- Tenant Settings Update ---
export async function apiUpdateTenant(payload: Record<string, unknown>): Promise<{ tenant: Tenant }> {
  if (isDemoMode()) return demoUpdateTenant(payload);
  requireSignedInVerified();
  const tenantId = requireActiveTenantId();
  const ref = doc(db, 'tenants', tenantId);
  const existingSnap = await getDoc(ref);
  if (!existingSnap.exists()) throw new Error('Tenant not found.');

  const allowedUpdates: Record<string, unknown> = {};
  const strFields = ['name', 'legalName', 'poBoxAddress', 'voucherAddress', 'phone', 'email', 'taxPin', 'defaultClause'];
  for (const k of strFields) {
    if (typeof payload[k] === 'string') allowedUpdates[k] = (payload[k] as string).trim();
  }
  if (payload.currency === 'USD' || payload.currency === 'KES' || payload.currency === 'EUR') {
    allowedUpdates.currency = payload.currency;
  }
  if ('logoUrl' in payload) {
    const cleanLogo = sanitizeLogoUrl(payload.logoUrl);
    if (cleanLogo === null) {
      throw new Error('Invalid logo image. Upload a PNG, JPEG, or WebP under 250KB or enter a valid https:// URL.');
    }
    allowedUpdates.logoUrl = cleanLogo;
  }
  if (Array.isArray(payload.businessUnits)) {
    allowedUpdates.businessUnits = payload.businessUnits;
  }
  if (payload.documentNumbering && typeof payload.documentNumbering === 'object') {
    allowedUpdates.documentNumbering = payload.documentNumbering;
  }
  if (payload.overdueReminderSettings && typeof payload.overdueReminderSettings === 'object') {
    allowedUpdates.overdueReminderSettings = payload.overdueReminderSettings;
  }
  if (payload.appearance && typeof payload.appearance === 'object') {
    allowedUpdates.appearance = normalizeAppearance(payload.appearance as Record<string, unknown>);
  }

  try {
    await updateDoc(ref, stripUndefined({ ...allowedUpdates, updatedAt: serverTimestamp() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `tenants/${tenantId}`);
  }
  await writeAuditLog(tenantId, 'settings', 'tenant', tenantId, 'Updated agency settings & preferences.');
  const refreshed = await getDoc(ref);
  return { tenant: normalizeDoc<Tenant>(refreshed.id, refreshed.data()!) };
}

export async function apiRenewSubscription(payload: {
  packageId: string;
  paidVia: 'Bank Transfer' | 'M-Pesa' | 'Card';
  paymentTransactionRef?: string;
  cardNumber?: string;
  cardExpiry?: string;
  cardCvc?: string;
  notes?: string;
}): Promise<{
  tenant: Tenant;
  transaction: SubscriptionTransaction;
  approvedImmediately: boolean;
}> {
  const fbUser = requireSignedInVerified();
  const tenantId = requireActiveTenantId();
  const tenantSnap = await getDoc(doc(db, 'tenants', tenantId));
  if (!tenantSnap.exists()) throw new Error('Tenant not found.');
  const tenant = normalizeDoc<Tenant>(tenantSnap.id, tenantSnap.data());
  const { packages } = await fetchPlatformPackagesAndSettings();
  const pkg = packages.find((p) => p.id === payload.packageId) || packages[0];
  const txId = generateSafeId('subtx');
  const today = new Date().toISOString().slice(0, 10);
  const endDate = addDaysIso(today, addIntervalDays(pkg.interval));

  const tx: SubscriptionTransaction = {
    id: txId,
    tenantId,
    businessName: tenant.name,
    packageId: pkg.id,
    packageName: pkg.name,
    status: 'Waiting',
    startDate: today,
    trialEndDate: '',
    endDate,
    paidVia: payload.paidVia,
    paymentTransactionRef: (payload.paymentTransactionRef || `REQ-${txId.slice(-6).toUpperCase()}`).trim(),
    amountPaid: pkg.price,
    currency: pkg.currency,
    notes: (payload.notes || '').trim(),
    createdBy: fbUser.email || fbUser.uid,
  };

  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'subscriptionTransactions', txId),
      stripUndefined({
        ...tx,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    batch.update(doc(db, 'tenants', tenantId), {
      subscriptionStatus: 'Waiting Approval',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `subscriptionTransactions/${txId}`);
  }
  await writeAuditLog(tenantId, 'settings', 'subscription', txId, `Submitted renewal request for ${pkg.name} (${payload.paidVia}).`);
  const updatedSnap = await getDoc(doc(db, 'tenants', tenantId));
  return {
    tenant: normalizeDoc<Tenant>(updatedSnap.id, updatedSnap.data()!),
    transaction: tx,
    approvedImmediately: false,
  };
}

// --- User & Email Invite Management (No plaintext passwords stored!) ---
export async function apiListUsers(): Promise<{ users: ErpUser[] }> {
  const boot = await apiFetchBootstrap();
  return { users: boot.users };
}

export async function apiCreateUser(payload: CreateUserPayload): Promise<{ user: ErpUser }> {
  if (isDemoMode()) return demoCreateUser(payload);
  const fbUser = requireSignedInVerified();
  const tenantId = requireActiveTenantId();
  const email = (payload.email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) {
    throw new Error('A valid email address is required so this user can sign in with Google or Email/Password.');
  }
  if (payload.role === 'superadmin') {
    throw new Error('Cannot assign superadmin role.');
  }

  const tenantSnap = await getDoc(doc(db, 'tenants', tenantId));
  const tenantName = tenantSnap.exists() ? String(tenantSnap.data().name || '') : '';
  const inviteId = generateSafeId('inv');
  const displayName =
    [payload.prefix, payload.firstName, payload.lastName].filter(Boolean).join(' ').trim() ||
    payload.username ||
    email.split('@')[0];

  const inviteDoc: Record<string, unknown> = stripUndefined({
    id: inviteId,
    tenantId,
    tenantName,
    prefix: payload.prefix || '',
    firstName: payload.firstName.trim(),
    lastName: payload.lastName.trim(),
    displayName,
    email,
    username: (payload.username || email.split('@')[0]).trim().slice(0, 40),
    role: payload.role,
    customRoleName: payload.role === 'custom' ? (payload.customRoleName || '').trim() : '',
    permissions: payload.permissions?.length ? payload.permissions : DEFAULT_ROLE_PERMISSIONS[payload.role],
    allowedUnitCodes: payload.allowedUnitCodes?.length ? payload.allowedUnitCodes : ['ALL'],
    defaultUnitCode: payload.defaultUnitCode || 'HQ',
    contactId: payload.role === 'client' ? payload.contactId || '' : '',
    isActive: payload.isActive !== false,
    status: 'pending',
    invitedByUid: fbUser.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(doc(db, 'tenants', tenantId, 'invites', inviteId), inviteDoc);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `tenants/${tenantId}/invites/${inviteId}`);
  }
  await writeAuditLog(tenantId, 'create', 'user_invite', inviteId, `Invited ${email} as ${payload.role}.`);

  return {
    user: {
      id: `invite:${inviteId}`,
      tenantId,
      prefix: payload.prefix || '',
      firstName: payload.firstName.trim(),
      lastName: payload.lastName.trim(),
      displayName,
      email,
      username: (payload.username || email.split('@')[0]).trim(),
      role: payload.role,
      customRoleName: payload.customRoleName,
      permissions: (inviteDoc.permissions as AppPermission[]) || [],
      allowedUnitCodes: (inviteDoc.allowedUnitCodes as string[]) || ['ALL'],
      defaultUnitCode: String(inviteDoc.defaultUnitCode || 'HQ'),
      isActive: false,
      contactId: String(inviteDoc.contactId || ''),
      lastLoginAt: 'INVITED',
    },
  };
}

export async function apiUpdateUser(userId: string, payload: UpdateUserPayload): Promise<{ user: ErpUser }> {
  if (isDemoMode()) return demoUpdateUser(userId, payload);
  requireSignedInVerified();
  const tenantId = requireActiveTenantId();
  const isInvite = userId.startsWith('invite:');
  const realId = isInvite ? userId.slice('invite:'.length) : userId;
  const subCol = isInvite ? 'invites' : 'members';
  const ref = doc(db, 'tenants', tenantId, subCol, realId);

  // Free password reset via Firebase Auth email link
  if (payload.newPassword && payload.email) {
    await apiSendPasswordReset(payload.email).catch(() => undefined);
  }

  const updates: Record<string, unknown> = {};
  if (typeof payload.prefix === 'string') updates.prefix = payload.prefix;
  if (typeof payload.firstName === 'string') updates.firstName = payload.firstName.trim();
  if (typeof payload.lastName === 'string') updates.lastName = payload.lastName.trim();
  if (typeof payload.email === 'string') updates.email = payload.email.trim().toLowerCase();
  if (typeof payload.username === 'string') updates.username = payload.username.trim();
  if (payload.role && payload.role !== 'superadmin') updates.role = payload.role;
  if (typeof payload.customRoleName === 'string') updates.customRoleName = payload.customRoleName.trim();
  if (Array.isArray(payload.permissions)) updates.permissions = payload.permissions;
  if (Array.isArray(payload.allowedUnitCodes)) updates.allowedUnitCodes = payload.allowedUnitCodes;
  if (typeof payload.defaultUnitCode === 'string') updates.defaultUnitCode = payload.defaultUnitCode;
  if (typeof payload.isActive === 'boolean' && !isInvite) updates.isActive = payload.isActive;
  if (typeof payload.contactId === 'string') updates.contactId = payload.contactId;

  if (payload.firstName !== undefined || payload.lastName !== undefined || payload.prefix !== undefined) {
    const curSnap = await getDoc(ref);
    const cur = curSnap.exists() ? curSnap.data() : {};
    updates.displayName = [
      updates.prefix ?? cur.prefix,
      updates.firstName ?? cur.firstName,
      updates.lastName ?? cur.lastName,
    ]
      .filter(Boolean)
      .join(' ')
      .trim();
  }

  try {
    await updateDoc(ref, stripUndefined({ ...updates, updatedAt: serverTimestamp() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `tenants/${tenantId}/${subCol}/${realId}`);
  }
  await writeAuditLog(tenantId, 'update', isInvite ? 'user_invite' : 'user', realId, `Updated ${isInvite ? 'invite' : 'user'} ${realId}.`);
  const refreshed = await getDoc(ref);
  const norm = normalizeDoc<ErpUser>(refreshed.id, refreshed.data()!);
  return { user: isInvite ? { ...norm, id: `invite:${realId}`, lastLoginAt: 'INVITED' } : norm };
}

export async function apiDeleteUser(userId: string): Promise<{ deleted: boolean; id: string }> {
  if (isDemoMode()) return demoDeleteUser(userId);
  requireSignedInVerified();
  const tenantId = requireActiveTenantId();
  const isInvite = userId.startsWith('invite:');
  const realId = isInvite ? userId.slice('invite:'.length) : userId;
  const subCol = isInvite ? 'invites' : 'members';

  try {
    await deleteDoc(doc(db, 'tenants', tenantId, subCol, realId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `tenants/${tenantId}/${subCol}/${realId}`);
  }
  await writeAuditLog(tenantId, 'delete', isInvite ? 'user_invite' : 'user', realId, `Removed ${isInvite ? 'invite' : 'user'} ${realId}.`);
  return { deleted: true, id: userId };
}

// --- Payment Balance Recalculation & Orphan Record Protection ---
function getPaymentAllocatedAmountForInvoice(p: Payment, invoiceId: string): number {
  if (p.status === 'failed') return 0;
  const alloc = Array.isArray(p.allocations)
    ? p.allocations.find((a) => a.invoiceId === invoiceId)
    : undefined;
  if (alloc) return Math.max(0, Number(alloc.amount) || 0);
  if (p.invoiceId === invoiceId) return Math.max(0, Number(p.amount) || 0);
  return 0;
}

function getAffectedInvoiceIds(p: Partial<Payment> | undefined): string[] {
  const ids = new Set<string>();
  if (!p) return [];
  if (p.invoiceId) ids.add(p.invoiceId);
  if (Array.isArray(p.allocations)) {
    for (const a of p.allocations) {
      if (a?.invoiceId) ids.add(a.invoiceId);
    }
  }
  return Array.from(ids);
}

async function computeInvoiceRecalcUpdates(
  tenantId: string,
  invoiceIds: string[],
  overridePayment?: { id: string; next: Payment | null }
): Promise<Array<{ invoice: Invoice; paidAmount: number; status: Invoice['status'] }>> {
  if (invoiceIds.length === 0) return [];
  const allPayments = await readSubcollection<Payment>(tenantId, 'payments');
  const merged = allPayments
    .filter((p) => !(overridePayment && p.id === overridePayment.id))
    .concat(overridePayment?.next ? [overridePayment.next] : []);

  const updates: Array<{ invoice: Invoice; paidAmount: number; status: Invoice['status'] }> = [];
  for (const invId of invoiceIds) {
    const snap = await getDoc(doc(db, 'tenants', tenantId, 'invoices', invId));
    if (!snap.exists()) continue;
    const inv = normalizeDoc<Invoice>(snap.id, snap.data());
    const paidSum = Number(
      merged.reduce((sum, p) => sum + getPaymentAllocatedAmountForInvoice(p, invId), 0).toFixed(2)
    );
    const nextStatus =
      inv.status === 'cancelled'
        ? 'cancelled'
        : computeEffectiveStatus({
            dueDate: inv.dueDate,
            totalDue: inv.totalDue,
            paidAmount: paidSum,
            status: 'pending',
          });
    updates.push({ invoice: { ...inv, paidAmount: paidSum, status: nextStatus }, paidAmount: paidSum, status: nextStatus });
  }
  return updates;
}

async function findLinkedRecordDependencies(
  tenantId: string,
  collectionName: string,
  docId: string
): Promise<string[]> {
  const deps: string[] = [];
  if (collectionName === 'contacts') {
    const [bookings, invoices, vouchers, lpos, expenses, adjustments] = await Promise.all([
      readSubcollection<Booking>(tenantId, 'bookings'),
      readSubcollection<Invoice>(tenantId, 'invoices'),
      readSubcollection<Voucher>(tenantId, 'vouchers'),
      readSubcollection<LocalPurchaseOrder>(tenantId, 'lpos'),
      readSubcollection<TripExpense>(tenantId, 'tripExpenses'),
      readSubcollection<LedgerAdjustment>(tenantId, 'adjustments'),
    ]);
    const bCount = bookings.filter((x) => x.clientId === docId).length;
    const iCount = invoices.filter((x) => x.clientId === docId).length;
    const vCount = vouchers.filter((x) => x.supplierId === docId).length;
    const lCount = lpos.filter((x) => x.contactId === docId).length;
    const eCount = expenses.filter((x) => x.supplierId === docId).length;
    const aCount = adjustments.filter((x) => x.contactId === docId).length;
    if (bCount) deps.push(`${bCount} booking(s)`);
    if (iCount) deps.push(`${iCount} invoice(s)`);
    if (vCount) deps.push(`${vCount} voucher(s)`);
    if (lCount) deps.push(`${lCount} LPO(s)`);
    if (eCount) deps.push(`${eCount} trip expense(s)`);
    if (aCount) deps.push(`${aCount} adjustment(s)`);
  } else if (collectionName === 'bookings') {
    const [invoices, vouchers, lpos, expenses, reqs] = await Promise.all([
      readSubcollection<Invoice>(tenantId, 'invoices'),
      readSubcollection<Voucher>(tenantId, 'vouchers'),
      readSubcollection<LocalPurchaseOrder>(tenantId, 'lpos'),
      readSubcollection<TripExpense>(tenantId, 'tripExpenses'),
      readSubcollection<BookingRequest>(tenantId, 'bookingRequests'),
    ]);
    const iCount = invoices.filter((x) => x.bookingId === docId).length;
    const vCount = vouchers.filter((x) => x.bookingId === docId).length;
    const lCount = lpos.filter((x) => x.bookingId === docId).length;
    const eCount = expenses.filter((x) => x.bookingId === docId).length;
    const rCount = reqs.filter((x) => x.bookingId === docId).length;
    if (iCount) deps.push(`${iCount} invoice(s)`);
    if (vCount) deps.push(`${vCount} voucher(s)`);
    if (lCount) deps.push(`${lCount} LPO(s)`);
    if (eCount) deps.push(`${eCount} trip expense(s)`);
    if (rCount) deps.push(`${rCount} client request(s)`);
  } else if (collectionName === 'invoices') {
    const payments = await readSubcollection<Payment>(tenantId, 'payments');
    const pCount = payments.filter(
      (p) => p.status !== 'failed' && getPaymentAllocatedAmountForInvoice(p, docId) > 0
    ).length;
    if (pCount) deps.push(`${pCount} payment receipt(s)`);
  } else if (collectionName === 'vouchers') {
    const [expenses, lpos] = await Promise.all([
      readSubcollection<TripExpense>(tenantId, 'tripExpenses'),
      readSubcollection<LocalPurchaseOrder>(tenantId, 'lpos'),
    ]);
    const eCount = expenses.filter((x) => x.voucherId === docId).length;
    const lCount = lpos.filter((x) => x.linkedVoucherId === docId).length;
    if (eCount) deps.push(`${eCount} trip expense(s)`);
    if (lCount) deps.push(`${lCount} LPO(s)`);
  } else if (collectionName === 'lpos') {
    const lpoSnap = await getDoc(doc(db, 'tenants', tenantId, 'lpos', docId));
    if (lpoSnap.exists()) {
      const lpo = lpoSnap.data() as LocalPurchaseOrder;
      if (lpo.linkedVoucherId) deps.push('linked hotel voucher');
      if (lpo.linkedInvoiceId) deps.push('linked invoice');
    }
  }
  return deps;
}

// --- Generic Tenant CRUD ---
export async function apiCreateDoc<T>(collectionName: string, payload: Record<string, unknown>): Promise<{ item: T }> {
  if (isDemoMode()) return demoCreateDoc<T>(collectionName, payload);
  const fbUser = requireSignedInVerified();
  const tenantId = requireActiveTenantId();
  const docId =
    typeof payload.id === 'string' && payload.id.trim()
      ? sanitizeIdSegment(payload.id)
      : generateSafeId(collectionName.slice(0, 4));

  const docData: Record<string, unknown> = stripUndefined({
    ...payload,
    id: docId,
    tenantId,
    createdBy: typeof payload.createdBy === 'string' && payload.createdBy ? payload.createdBy : fbUser.uid,
    ...(collectionName === 'payments' ? { paidByUid: payload.paidByUid || fbUser.uid } : {}),
    ...(collectionName === 'bookingRequests' ? { requestedByUid: payload.requestedByUid || fbUser.uid } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Lowercase contact/invoice/booking emails for client-portal exact-match security rules
  if (typeof docData.email === 'string' && collectionName === 'contacts') {
    docData.email = docData.email.trim().toLowerCase();
  }
  if (typeof docData.customerEmail === 'string') {
    docData.customerEmail = docData.customerEmail.trim().toLowerCase();
  }
  if (typeof docData.clientEmail === 'string') {
    docData.clientEmail = docData.clientEmail.trim().toLowerCase();
  }

  try {
    if (collectionName === 'payments') {
      const paymentObj = normalizeDoc<Payment>(docId, docData);
      const affected = getAffectedInvoiceIds(paymentObj);
      const recalcs = await computeInvoiceRecalcUpdates(tenantId, affected, { id: docId, next: paymentObj });
      const batch = writeBatch(db);
      batch.set(doc(db, 'tenants', tenantId, collectionName, docId), docData);
      for (const r of recalcs) {
        batch.update(doc(db, 'tenants', tenantId, 'invoices', r.invoice.id), {
          paidAmount: r.paidAmount,
          status: r.status,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } else {
      await setDoc(doc(db, 'tenants', tenantId, collectionName, docId), docData);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `tenants/${tenantId}/${collectionName}/${docId}`);
  }

  await writeAuditLog(
    tenantId,
    collectionName === 'payments' ? 'payment' : 'create',
    collectionName,
    docId,
    `Created ${collectionName} record ${docData.invoiceNo || docData.voucherNo || docData.lpoNo || docData.bookingRef || docData.name || docId}.`
  );

  const created = normalizeDoc<T>(docId, {
    ...docData,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  return { item: created };
}

export async function apiUpdateDoc<T>(
  collectionName: string,
  docId: string,
  payload: Record<string, unknown>
): Promise<{ item: T }> {
  if (isDemoMode()) return demoUpdateDoc<T>(collectionName, docId, payload);
  requireSignedInVerified();
  const tenantId = requireActiveTenantId();
  const ref = doc(db, 'tenants', tenantId, collectionName, docId);
  const existingSnap = await getDoc(ref);
  if (!existingSnap.exists()) {
    throw new Error(`Record not found in ${collectionName}.`);
  }
  const existing = normalizeDoc<Record<string, unknown>>(existingSnap.id, existingSnap.data());

  const updates: Record<string, unknown> = stripUndefined({ ...payload });
  delete updates.id;
  delete updates.tenantId;
  delete updates.createdAt;
  if (typeof updates.customerEmail === 'string') updates.customerEmail = updates.customerEmail.trim().toLowerCase();
  if (typeof updates.clientEmail === 'string') updates.clientEmail = updates.clientEmail.trim().toLowerCase();
  if (typeof updates.email === 'string' && collectionName === 'contacts') updates.email = updates.email.trim().toLowerCase();

  // Guard: lock manual paidAmount edits and prevent totalDue dropping below recorded payments
  if (collectionName === 'invoices') {
    const payments = await readSubcollection<Payment>(tenantId, 'payments');
    const recordedTotal = Number(
      payments.reduce((sum, p) => sum + getPaymentAllocatedAmountForInvoice(p, docId), 0).toFixed(2)
    );
    if (recordedTotal > 0) {
      if (
        'paidAmount' in updates &&
        Math.abs(Number(updates.paidAmount) - Number(existing.paidAmount || 0)) > 0.01
      ) {
        throw new Error(
          `Cannot manually edit Amount Paid when ${recordedTotal.toFixed(2)} is backed by recorded payment receipts. Edit or delete the payment receipt instead.`
        );
      }
      if ('totalDue' in updates && Number(updates.totalDue) < recordedTotal - 0.01) {
        throw new Error(
          `Invoice total (${Number(updates.totalDue).toFixed(2)}) cannot be less than recorded payments (${recordedTotal.toFixed(2)}).`
        );
      }
    }
  }

  try {
    if (collectionName === 'payments') {
      const nextPayment = normalizeDoc<Payment>(docId, { ...existing, ...updates });
      const affected = Array.from(
        new Set([...getAffectedInvoiceIds(existing as unknown as Payment), ...getAffectedInvoiceIds(nextPayment)])
      );
      const recalcs = await computeInvoiceRecalcUpdates(tenantId, affected, { id: docId, next: nextPayment });
      const batch = writeBatch(db);
      batch.update(ref, { ...updates, updatedAt: serverTimestamp() });
      for (const r of recalcs) {
        batch.update(doc(db, 'tenants', tenantId, 'invoices', r.invoice.id), {
          paidAmount: r.paidAmount,
          status: r.status,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } else {
      await updateDoc(ref, { ...updates, updatedAt: serverTimestamp() });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `tenants/${tenantId}/${collectionName}/${docId}`);
  }

  await writeAuditLog(
    tenantId,
    collectionName === 'payments' ? 'payment' : 'update',
    collectionName,
    docId,
    `Updated ${collectionName} record ${existing.invoiceNo || existing.voucherNo || existing.lpoNo || existing.bookingRef || existing.name || docId}.`
  );

  const refreshed = await getDoc(ref);
  return { item: normalizeDoc<T>(refreshed.id, refreshed.data()!) };
}

export async function apiDeleteDoc(collectionName: string, docId: string): Promise<{ deleted: boolean; id: string }> {
  if (isDemoMode()) return demoDeleteDoc(collectionName, docId);
  requireSignedInVerified();
  const tenantId = requireActiveTenantId();
  const ref = doc(db, 'tenants', tenantId, collectionName, docId);
  const existingSnap = await getDoc(ref);
  if (!existingSnap.exists()) {
    return { deleted: true, id: docId };
  }
  const existing = normalizeDoc<Record<string, unknown>>(existingSnap.id, existingSnap.data());

  const deps = await findLinkedRecordDependencies(tenantId, collectionName, docId);
  if (deps.length > 0) {
    throw new Error(
      `Cannot delete this record because it is linked to ${deps.join(', ')}. Delete or unlink the dependent records first.`
    );
  }

  try {
    if (collectionName === 'payments') {
      const affected = getAffectedInvoiceIds(existing as unknown as Payment);
      const recalcs = await computeInvoiceRecalcUpdates(tenantId, affected, { id: docId, next: null });
      const batch = writeBatch(db);
      batch.delete(ref);
      for (const r of recalcs) {
        batch.update(doc(db, 'tenants', tenantId, 'invoices', r.invoice.id), {
          paidAmount: r.paidAmount,
          status: r.status,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } else {
      await deleteDoc(ref);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `tenants/${tenantId}/${collectionName}/${docId}`);
  }

  await writeAuditLog(
    tenantId,
    'delete',
    collectionName,
    docId,
    `Deleted ${collectionName} record ${existing.invoiceNo || existing.voucherNo || existing.lpoNo || existing.bookingRef || existing.name || docId}.`
  );

  return { deleted: true, id: docId };
}

export async function apiAllocatePayment(payload: {
  receiptNo: string;
  paymentDate: string;
  paymentTime?: string;
  method: PaymentMethod;
  reference: string;
  notes?: string;
  fxRateToBase: number;
  allocations: Array<{ invoiceId: string; amount: number }>;
}): Promise<{ payment: Payment; invoices: Invoice[] }> {
  const fbUser = requireSignedInVerified();
  const tenantId = requireActiveTenantId();

  const validAllocs = payload.allocations
    .map((a) => ({ invoiceId: a.invoiceId, amount: Number(Number(a.amount).toFixed(2)) }))
    .filter((a) => a.invoiceId && a.amount > 0);
  if (validAllocs.length === 0) {
    throw new Error('Provide at least one positive invoice allocation amount.');
  }

  const resolvedAllocs: PaymentAllocation[] = [];
  let firstInv: Invoice | null = null;
  for (const a of validAllocs) {
    const snap = await getDoc(doc(db, 'tenants', tenantId, 'invoices', a.invoiceId));
    if (!snap.exists()) throw new Error(`Invoice ${a.invoiceId} not found.`);
    const inv = normalizeDoc<Invoice>(snap.id, snap.data());
    if (!firstInv) firstInv = inv;
    resolvedAllocs.push({ invoiceId: inv.id, invoiceNo: inv.invoiceNo, amount: a.amount });
  }

  const totalAmount = Number(resolvedAllocs.reduce((sum, a) => sum + a.amount, 0).toFixed(2));
  const payId = generateSafeId('pay');
  const nowIso = new Date().toISOString();
  const paymentDate = payload.paymentDate || nowIso.slice(0, 10);
  const paymentTime = payload.paymentTime || nowIso.slice(11, 16);

  const payment: Payment = {
    id: payId,
    tenantId,
    invoiceId: resolvedAllocs[0].invoiceId,
    invoiceNo: resolvedAllocs.map((a) => a.invoiceNo).join(', '),
    customerEmail: (firstInv?.customerEmail || '').toLowerCase(),
    customerName: firstInv?.customerName || '',
    amount: totalAmount,
    currency: firstInv?.currency || 'USD',
    fxRateToBase: Number(payload.fxRateToBase) || 1,
    paymentDate,
    paymentTime,
    paidAt: `${paymentDate}T${paymentTime}:00Z`,
    receiptNo: payload.receiptNo.trim() || `RCP-${Date.now().toString(36).toUpperCase()}`,
    reconciled: false,
    allocations: resolvedAllocs,
    method: payload.method,
    reference: payload.reference.trim(),
    notes: (payload.notes || '').trim(),
    recordedByName: fbUser.displayName || fbUser.email || 'Staff',
    status: 'completed',
    paidByUid: fbUser.uid,
  };

  const affectedIds = resolvedAllocs.map((a) => a.invoiceId);
  const recalcs = await computeInvoiceRecalcUpdates(tenantId, affectedIds, { id: payId, next: payment });

  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'tenants', tenantId, 'payments', payId),
      stripUndefined({
        ...payment,
        createdAt: serverTimestamp(),
      })
    );
    for (const r of recalcs) {
      batch.update(doc(db, 'tenants', tenantId, 'invoices', r.invoice.id), {
        paidAmount: r.paidAmount,
        status: r.status,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tenants/${tenantId}/payments/${payId}`);
  }

  await writeAuditLog(
    tenantId,
    'payment',
    'payment',
    payId,
    `Recorded ${payment.method} payment ${payment.receiptNo} (${payment.currency} ${totalAmount.toFixed(2)}) for ${payment.invoiceNo}.`
  );

  return { payment, invoices: recalcs.map((r) => r.invoice) };
}

// --- Audit Logs ---
export async function apiFetchAuditLogs(params?: {
  action?: string;
  search?: string;
}): Promise<{ logs: AuditLogEntry[] }> {
  if (isDemoMode()) return demoFetchAuditLogs(params);
  requireSignedInVerified();
  const tenantId = requireActiveTenantId();
  let logs: AuditLogEntry[] = [];
  try {
    const q = query(collection(db, 'tenants', tenantId, 'auditLogs'), orderBy('createdAt', 'desc'), limit(200));
    const snap = await getDocs(q);
    logs = snap.docs.map((d) => normalizeDoc<AuditLogEntry>(d.id, d.data()));
  } catch {
    logs = await readSubcollection<AuditLogEntry>(tenantId, 'auditLogs');
    logs.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }

  if (params?.action && params.action !== 'all') {
    logs = logs.filter((l) => l.action === params.action);
  }
  if (params?.search?.trim()) {
    const q = params.search.trim().toLowerCase();
    logs = logs.filter(
      (l) =>
        l.summary.toLowerCase().includes(q) ||
        l.actorName.toLowerCase().includes(q) ||
        l.entityType.toLowerCase().includes(q)
    );
  }
  return { logs };
}

// --- Overdue Email Dispatch (Best-Effort SMTP Proxy + Firestore Log) ---
export async function apiSendOverdueEmail(payload: Record<string, unknown>): Promise<{
  deliveryMode: 'smtp_sent' | 'outbox_queued';
  subject: string;
  bodyPreview: string;
  smtpConfigured: boolean;
}> {
  if (isDemoMode()) return demoSendOverdueEmail(payload);
  const fbUser = requireSignedInVerified();
  const tenantId = requireActiveTenantId();
  const invoiceNo = String(payload.invoiceNo || '');
  const invoiceId = String(payload.invoiceId || '');
  const recipientEmail = String(payload.recipientEmail || '');
  const amountDueLabel = String(payload.amountDueLabel || '');
  const dueDate = String(payload.dueDate || '');
  const agencyName = String(payload.agencyName || 'Tours & Travels Agency');

  let deliveryMode: 'smtp_sent' | 'outbox_queued' = 'outbox_queued';
  let smtpConfigured = false;
  let subject = `Payment Reminder: Invoice ${invoiceNo} (${amountDueLabel} overdue)`;
  let bodyPreview = `Dear ${String(payload.customerName || 'Client')}, Invoice ${invoiceNo} for ${amountDueLabel} was due on ${dueDate}. Please settle at your earliest convenience. — ${agencyName}`;

  try {
    const res = await fetch('/api/emails/send-overdue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.deliveryMode === 'smtp_sent' || data.deliveryMode === 'outbox_queued') {
        deliveryMode = data.deliveryMode;
      }
      smtpConfigured = Boolean(data.smtpConfigured);
      if (data.subject) subject = String(data.subject);
      if (data.bodyPreview) bodyPreview = String(data.bodyPreview);
    }
  } catch {
    // SMTP server optional; still log cleanly to Firestore outbox
  }

  const logId = generateSafeId('eml');
  const nowIso = new Date().toISOString();
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'tenants', tenantId, 'emailLogs', logId), {
      id: logId,
      tenantId,
      invoiceId,
      invoiceNo,
      recipientEmail,
      subject: subject.slice(0, 240),
      bodyPreview: bodyPreview.slice(0, 2000),
      deliveryMode,
      sentByUid: fbUser.uid,
      createdAt: serverTimestamp(),
    });
    if (invoiceId) {
      const invRef = doc(db, 'tenants', tenantId, 'invoices', invoiceId);
      const invSnap = await getDoc(invRef);
      if (invSnap.exists()) {
        const curCount = Number(invSnap.data().reminderCount || 0);
        batch.update(invRef, {
          lastReminderSentAt: nowIso,
          reminderCount: curCount + 1,
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tenants/${tenantId}/emailLogs/${logId}`);
  }

  await writeAuditLog(tenantId, 'email', 'invoice', invoiceId, `Overdue reminder (${deliveryMode}) logged for ${invoiceNo} → ${recipientEmail}.`);
  return { deliveryMode, subject, bodyPreview, smtpConfigured };
}

export async function apiRunScheduledOverdue(portalOrigin?: string): Promise<{
  processed: number;
  smtpSent: number;
  outboxQueued: number;
  skippedRecent: number;
  lastAutoRunAt: string;
  overdueReminderSettings: {
    enabled: boolean;
    frequencyDays: number;
    lastAutoRunAt?: string;
  };
}> {
  requireSignedInVerified();
  const tenantId = requireActiveTenantId();
  const [tenantSnap, invoices] = await Promise.all([
    getDoc(doc(db, 'tenants', tenantId)),
    readSubcollection<Invoice>(tenantId, 'invoices'),
  ]);
  if (!tenantSnap.exists()) throw new Error('Tenant not found.');
  const tenant = normalizeDoc<Tenant>(tenantSnap.id, tenantSnap.data());
  const settings = {
    enabled: tenant.overdueReminderSettings?.enabled ?? false,
    frequencyDays: Math.max(1, Number(tenant.overdueReminderSettings?.frequencyDays || 7)),
  };

  let processed = 0;
  let smtpSent = 0;
  let outboxQueued = 0;
  let skippedRecent = 0;
  const today = new Date().toISOString().slice(0, 10);
  const cooldownMs = settings.frequencyDays * 86400000;

  for (const inv of invoices) {
    const status = computeEffectiveStatus(inv);
    if (status !== 'overdue' || !inv.customerEmail) continue;
    if (inv.lastReminderSentAt) {
      const elapsed = Date.now() - new Date(inv.lastReminderSentAt).getTime();
      if (elapsed >= 0 && elapsed < cooldownMs) {
        skippedRecent += 1;
        continue;
      }
    }
    if (inv.dueDate >= today) continue;
    const balance = Math.max(0, (inv.totalDue || 0) - (inv.paidAmount || 0));
    const res = await apiSendOverdueEmail({
      invoiceId: inv.id,
      recipientEmail: inv.customerEmail,
      customerName: inv.customerName,
      invoiceNo: inv.invoiceNo,
      lpoNo: inv.lpoNo,
      amountDueLabel: `${inv.currency} ${balance.toFixed(2)}`,
      dueDate: inv.dueDate,
      portalUrl: `${portalOrigin || window.location.origin}/?invoice=${encodeURIComponent(inv.id)}`,
      agencyName: tenant.name,
      agencyEmail: tenant.email,
      agencyPhone: tenant.phone,
    });
    processed += 1;
    if (res.deliveryMode === 'smtp_sent') smtpSent += 1;
    else outboxQueued += 1;
  }

  const lastAutoRunAt = new Date().toISOString();
  const nextSettings = { ...settings, lastAutoRunAt };
  await updateDoc(doc(db, 'tenants', tenantId), {
    overdueReminderSettings: nextSettings,
    updatedAt: serverTimestamp(),
  }).catch(() => undefined);

  return {
    processed,
    smtpSent,
    outboxQueued,
    skippedRecent,
    lastAutoRunAt,
    overdueReminderSettings: nextSettings,
  };
}

// --- Superadmin Platform APIs ---
export interface SuperadminCreateTenantPayload {
  name: string;
  legalName: string;
  branchCode: string;
  poBoxAddress: string;
  voucherAddress: string;
  phone: string;
  email: string;
  taxPin: string;
  currency: CurrencyCode;
  packageId: string;
  subscriptionStatus: SubscriptionStatus;
  paidVia?: SubscriptionPaymentMethod;
  paymentTransactionRef?: string;
  amountPaid?: number;
  seedSampleData: boolean;
  adminPrefix: string;
  adminFirstName: string;
  adminLastName: string;
  adminUsername: string;
  adminPassword?: string;
  adminConfirmPassword?: string;
}

export interface PackageInputPayload {
  name: string;
  description: string;
  price: number;
  currency: CurrencyCode;
  interval: PackageInterval;
  trialDays: number;
  maxBusinessUnits: number;
  maxUsers: number;
  maxMonthlyDocs: number;
  modules: PackageModules;
  isActive: boolean;
  isPopular: boolean;
}

async function deleteSubcollectionDocs(tenantId: string, subName: string): Promise<number> {
  const snap = await getDocs(collection(db, 'tenants', tenantId, subName));
  if (snap.empty) return 0;
  let count = 0;
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = writeBatch(db);
    const slice = snap.docs.slice(i, i + 400);
    for (const d of slice) {
      batch.delete(d.ref);
      count += 1;
    }
    await batch.commit();
  }
  return count;
}

export async function apiFetchSuperadminOverview(): Promise<SuperadminOverviewResponse> {
  const fbUser = await ensureAuthTokenReady();
  if (!isCurrentUserSuperadmin()) {
    throw new Error('Platform Superadmin access required.');
  }

  let tenantsSnap;
  const tenantsQuery = query(collection(db, 'tenants'), limit(100));
  try {
    tenantsSnap = await getDocs(tenantsQuery);
  } catch (err) {
    if (!auth.currentUser) {
      onUnauthorizedHandler?.('Your sign-in session ended. Please sign in again.');
      throw new Error('Your sign-in session ended. Please sign in again.');
    }
    if (isPermissionDeniedError(err) && isCurrentUserSuperadmin()) {
      try {
        await fbUser.getIdToken(true);
        tenantsSnap = await getDocs(tenantsQuery);
      } catch (retryErr) {
        if (!auth.currentUser) {
          onUnauthorizedHandler?.('Your sign-in session ended. Please sign in again.');
          throw new Error('Your sign-in session ended. Please sign in again.');
        }
        handleFirestoreError(retryErr, OperationType.LIST, 'tenants');
      }
    } else {
      handleFirestoreError(err, OperationType.LIST, 'tenants');
    }
  }
  const [platform, txSnap] = await Promise.all([
    fetchPlatformPackagesAndSettings(),
    getDocs(query(collection(db, 'subscriptionTransactions'), limit(200))).catch(() => null),
  ]);

  const transactions = txSnap
    ? txSnap.docs.map((d) => normalizeDoc<SubscriptionTransaction>(d.id, d.data()))
    : [];

  const summaries: SuperadminTenantSummary[] = [];
  for (const tDoc of tenantsSnap.docs) {
    const tenant = normalizeDoc<Tenant>(tDoc.id, tDoc.data());
    const [memList, cList, bList, iList, vList] = await Promise.all([
      readSubcollection<ErpUser>(tenant.id, 'members'),
      readSubcollection<Contact>(tenant.id, 'contacts'),
      readSubcollection<Booking>(tenant.id, 'bookings'),
      readSubcollection<Invoice>(tenant.id, 'invoices'),
      readSubcollection<Voucher>(tenant.id, 'vouchers'),
    ]);
    const admin = memList.find((m) => m.role === 'admin') || memList[0];
    const subState = computeSubscriptionState(tenant, platform.settings.gracePeriodDays);
    const monthPrefix = new Date().toISOString().slice(0, 7);
    const monthlyDocsUsed =
      bList.filter((b) => String(b.createdAt || b.startDate || '').startsWith(monthPrefix)).length +
      iList.filter((i) => String(i.createdAt || i.issueDate || '').startsWith(monthPrefix)).length;

    const revenueByCurrency: Partial<Record<CurrencyCode, number>> = {};
    for (const inv of iList) {
      if (inv.status === 'cancelled') continue;
      revenueByCurrency[inv.currency] = Number(
        ((revenueByCurrency[inv.currency] || 0) + (inv.paidAmount || 0)).toFixed(2)
      );
    }

    summaries.push({
      tenant,
      effectiveStatus: subState.effectiveStatus,
      isLocked: subState.isLocked,
      lockReason: subState.lockReason,
      adminUsername: admin?.username || '—',
      adminEmail: admin?.email || tenant.ownerEmail || '—',
      adminDisplayName: admin?.displayName || 'Agency Admin',
      adminUserId: admin?.id || '',
      adminIsActive: admin?.isActive ?? true,
      usersCount: memList.length,
      activeUsersCount: memList.filter((m) => m.isActive).length,
      unitsCount: tenant.businessUnits?.length || 1,
      contactsCount: cList.length,
      bookingsCount: bList.length,
      invoicesCount: iList.length,
      vouchersCount: vList.length,
      monthlyDocsUsed,
      revenueByCurrency,
    });
  }

  const earningsByCurrency: Partial<Record<CurrencyCode, number>> = {};
  const pendingPaymentsByCurrency: Partial<Record<CurrencyCode, number>> = {};
  const monthlyMap = new Map<string, MonthlyEarningsPoint>();
  const yearlyMap = new Map<string, YearlyEarningsPoint>();
  let pendingPaymentsCount = 0;

  for (const tx of transactions) {
    if (tx.status === 'Waiting') {
      pendingPaymentsCount += 1;
      pendingPaymentsByCurrency[tx.currency] = (pendingPaymentsByCurrency[tx.currency] || 0) + tx.amountPaid;
    } else if (tx.status === 'Approved') {
      earningsByCurrency[tx.currency] = (earningsByCurrency[tx.currency] || 0) + tx.amountPaid;
      const monthKey = String(tx.startDate || tx.createdAt || '').slice(0, 7) || new Date().toISOString().slice(0, 7);
      const yearKey = monthKey.slice(0, 4);
      const mp = monthlyMap.get(monthKey) || { month: monthKey, USD: 0, KES: 0, EUR: 0, count: 0 };
      mp[tx.currency] += tx.amountPaid;
      mp.count += 1;
      monthlyMap.set(monthKey, mp);
      const yp = yearlyMap.get(yearKey) || { year: yearKey, USD: 0, KES: 0, EUR: 0, count: 0 };
      yp[tx.currency] += tx.amountPaid;
      yp.count += 1;
      yearlyMap.set(yearKey, yp);
    }
  }

  const monthPrefix = new Date().toISOString().slice(0, 7);
  const yearPrefix = new Date().toISOString().slice(0, 4);

  return {
    tenants: summaries,
    packages: platform.packages,
    transactions,
    platformSettings: platform.settings,
    stats: {
      totalBusinesses: summaries.length,
      activeBusinesses: summaries.filter((s) => s.effectiveStatus === 'Active').length,
      trialBusinesses: summaries.filter((s) => s.effectiveStatus === 'Trial').length,
      expiredOrInactiveBusinesses: summaries.filter(
        (s) => s.effectiveStatus === 'Expired' || s.effectiveStatus === 'Inactive'
      ).length,
      newSubscriptionsThisMonth: transactions.filter((t) => String(t.startDate || t.createdAt || '').startsWith(monthPrefix)).length,
      newSubscriptionsThisYear: transactions.filter((t) => String(t.startDate || t.createdAt || '').startsWith(yearPrefix)).length,
      pendingPaymentsCount,
      earningsByCurrency,
      pendingPaymentsByCurrency,
      monthlyEarningsChart: Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month)),
      yearlyEarningsSummary: Array.from(yearlyMap.values()).sort((a, b) => a.year.localeCompare(b.year)),
    },
  };
}

export async function apiSuperadminCreateTenant(
  payload: SuperadminCreateTenantPayload
): Promise<{ tenant: Tenant; adminUser: ErpUser }> {
  const fbUser = requireSignedInVerified();
  if (!isCurrentUserSuperadmin()) throw new Error('Superadmin access required.');

  const { packages } = await fetchPlatformPackagesAndSettings();
  const pkg = packages.find((p) => p.id === payload.packageId) || packages[0] || defaultPackages()[0];
  const tenantId = `${sanitizeIdSegment(payload.name.toLowerCase()).slice(0, 36)}_${Date.now().toString(36).slice(-4)}`;
  const unitCode = (payload.branchCode || 'HQ').trim().toUpperCase().slice(0, 8) || 'HQ';
  const today = new Date().toISOString().slice(0, 10);
  const endDate = addDaysIso(today, addIntervalDays(pkg.interval));

  const tenant: Tenant = {
    id: tenantId,
    name: payload.name.trim(),
    legalName: payload.legalName.trim() || `${payload.name.trim()} Ltd.`,
    logoUrl: '',
    poBoxAddress: payload.poBoxAddress.trim(),
    voucherAddress: (payload.voucherAddress || payload.poBoxAddress).trim(),
    phone: payload.phone.trim(),
    email: payload.email.trim(),
    taxPin: payload.taxPin.trim(),
    defaultClause: 'Extras payable directly by guest.',
    businessUnits: [{ code: unitCode, name: `${payload.name.trim()} (${unitCode})`, city: '', invoicePrefix: 'INV', voucherPrefix: 'VCH' }],
    currency: payload.currency,
    isActive: payload.subscriptionStatus !== 'Inactive',
    packageId: pkg.id,
    packageName: pkg.name,
    plan: pkg.id,
    subscriptionStatus: payload.subscriptionStatus,
    billingCycle: pkg.interval === 'Yearly' ? 'annual' : 'monthly',
    maxBusinessUnits: pkg.maxBusinessUnits,
    maxUsers: pkg.maxUsers,
    monthlyDocLimit: pkg.maxMonthlyDocs,
    enabledModules: pkg.modules || { ...DEFAULT_PACKAGE_MODULES },
    trialEndsAt: payload.subscriptionStatus === 'Trial' ? addDaysIso(today, pkg.trialDays || 14) : '',
    currentPeriodEnd: endDate,
    ownerUid: fbUser.uid,
    ownerEmail: (payload.email || SUPERADMIN_EMAIL).toLowerCase(),
  };

  const adminInviteId = generateSafeId('inv');
  const adminEmail = (payload.email || '').trim().toLowerCase();
  const displayName = [payload.adminPrefix, payload.adminFirstName, payload.adminLastName].filter(Boolean).join(' ').trim() || 'Tenant Admin';

  const batch = writeBatch(db);
  batch.set(doc(db, 'tenants', tenantId), stripUndefined({ ...tenant, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  if (adminEmail.includes('@')) {
    batch.set(
      doc(db, 'tenants', tenantId, 'invites', adminInviteId),
      stripUndefined({
        id: adminInviteId,
        tenantId,
        tenantName: tenant.name,
        prefix: payload.adminPrefix || '',
        firstName: payload.adminFirstName || 'Admin',
        lastName: payload.adminLastName || '',
        displayName,
        email: adminEmail,
        username: payload.adminUsername || adminEmail.split('@')[0],
        role: 'admin',
        permissions: DEFAULT_ROLE_PERMISSIONS.admin,
        allowedUnitCodes: ['ALL'],
        defaultUnitCode: unitCode,
        isActive: true,
        status: 'pending',
        invitedByUid: fbUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  }
  await batch.commit();

  return {
    tenant,
    adminUser: {
      id: `invite:${adminInviteId}`,
      tenantId,
      prefix: payload.adminPrefix || '',
      firstName: payload.adminFirstName || 'Admin',
      lastName: payload.adminLastName || '',
      displayName,
      email: adminEmail,
      username: payload.adminUsername || 'admin',
      role: 'admin',
      permissions: DEFAULT_ROLE_PERMISSIONS.admin,
      allowedUnitCodes: ['ALL'],
      defaultUnitCode: unitCode,
      isActive: true,
      lastLoginAt: 'INVITED',
    },
  };
}

export async function apiSuperadminUpdateTenantStatus(
  tenantId: string,
  payload: { isActive?: boolean; subscriptionStatus?: SubscriptionStatus }
): Promise<{ tenant: Tenant }> {
  requireSignedInVerified();
  if (!isCurrentUserSuperadmin()) throw new Error('Superadmin access required.');
  const ref = doc(db, 'tenants', tenantId);
  const updates: Record<string, unknown> = { ...payload };
  if (payload.isActive === true && !payload.subscriptionStatus) {
    const curSnap = await getDoc(ref);
    const curStatus = String(curSnap.data()?.subscriptionStatus || '').trim().toLowerCase();
    if (!curStatus || curStatus === 'inactive') {
      updates.subscriptionStatus = 'Active';
    }
  }
  await updateDoc(ref, stripUndefined({ ...updates, updatedAt: serverTimestamp() }));
  const snap = await getDoc(ref);
  return { tenant: normalizeDoc<Tenant>(snap.id, snap.data()!) };
}

export async function apiSuperadminAssignSubscription(
  tenantId: string,
  payload: {
    packageId: string;
    status: SubscriptionStatus;
    startDate: string;
    endDate: string;
    trialEndDate?: string;
    paidVia: SubscriptionPaymentMethod;
    paymentTransactionRef?: string;
    amountPaid?: number;
    notes?: string;
  }
): Promise<{ tenant: Tenant; transaction: SubscriptionTransaction }> {
  const fbUser = requireSignedInVerified();
  if (!isCurrentUserSuperadmin()) throw new Error('Superadmin access required.');
  const tRef = doc(db, 'tenants', tenantId);
  const tSnap = await getDoc(tRef);
  if (!tSnap.exists()) throw new Error('Tenant not found.');
  const t = normalizeDoc<Tenant>(tSnap.id, tSnap.data());
  const { packages } = await fetchPlatformPackagesAndSettings();
  const pkg = packages.find((p) => p.id === payload.packageId) || packages[0];

  const txId = generateSafeId('subtx');
  const tx: SubscriptionTransaction = {
    id: txId,
    tenantId,
    businessName: t.name,
    packageId: pkg.id,
    packageName: pkg.name,
    status: payload.status === 'Waiting Approval' ? 'Waiting' : 'Approved',
    startDate: payload.startDate,
    trialEndDate: payload.trialEndDate || '',
    endDate: payload.endDate,
    paidVia: payload.paidVia,
    paymentTransactionRef: payload.paymentTransactionRef || `ADM-${txId.slice(-5).toUpperCase()}`,
    amountPaid: payload.amountPaid ?? pkg.price,
    currency: pkg.currency,
    notes: payload.notes || '',
    createdBy: fbUser.email || SUPERADMIN_EMAIL,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'subscriptionTransactions', txId), stripUndefined({ ...tx, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  batch.update(
    tRef,
    stripUndefined({
      packageId: pkg.id,
      packageName: pkg.name,
      plan: pkg.id,
      subscriptionStatus: payload.status,
      isActive: payload.status !== 'Inactive',
      maxBusinessUnits: pkg.maxBusinessUnits,
      maxUsers: pkg.maxUsers,
      monthlyDocLimit: pkg.maxMonthlyDocs,
      enabledModules: pkg.modules,
      trialEndsAt: payload.trialEndDate || '',
      currentPeriodEnd: payload.endDate,
      updatedAt: serverTimestamp(),
    })
  );
  await batch.commit();

  const updated = await getDoc(tRef);
  return { tenant: normalizeDoc<Tenant>(updated.id, updated.data()!), transaction: tx };
}

export async function apiSuperadminUpdateTenantAdmin(
  tenantId: string,
  payload: { isActive?: boolean; newPassword?: string }
): Promise<{ adminUser: ErpUser }> {
  requireSignedInVerified();
  if (!isCurrentUserSuperadmin()) throw new Error('Superadmin access required.');
  const memList = await readSubcollection<ErpUser>(tenantId, 'members');
  const admin = memList.find((m) => m.role === 'admin') || memList[0];
  if (!admin) throw new Error('No admin user found for this tenant.');
  if (typeof payload.isActive === 'boolean') {
    await updateDoc(doc(db, 'tenants', tenantId, 'members', admin.id), {
      isActive: payload.isActive,
      updatedAt: serverTimestamp(),
    });
    admin.isActive = payload.isActive;
  }
  if (payload.newPassword && admin.email) {
    await apiSendPasswordReset(admin.email).catch(() => undefined);
  }
  return { adminUser: admin };
}

export async function apiSuperadminImpersonateTenant(tenantId: string): Promise<AuthResponse> {
  const fbUser = requireSignedInVerified();
  if (!isCurrentUserSuperadmin()) throw new Error('Superadmin access required.');
  const snap = await getDoc(doc(db, 'tenants', tenantId));
  if (!snap.exists()) throw new Error('Tenant not found.');
  const tenant = normalizeDoc<Tenant>(snap.id, snap.data());
  setActiveTenantId(tenantId, true);
  return {
    token: fbUser.uid,
    user: {
      ...makeSuperadminUser(fbUser),
      tenantId: tenant.id,
      role: 'admin',
      permissions: DEFAULT_ROLE_PERMISSIONS.admin,
      defaultUnitCode: tenant.businessUnits[0]?.code || 'HQ',
    },
    tenant,
    impersonatedBy: makeSuperadminUser(fbUser),
  };
}

export async function apiSuperadminDeleteTenant(tenantId: string): Promise<{ deleted: boolean; tenantId: string }> {
  requireSignedInVerified();
  if (!isCurrentUserSuperadmin()) throw new Error('Superadmin access required.');
  const subs = [
    'contacts',
    'bookings',
    'bookingRequests',
    'lpos',
    'invoices',
    'vouchers',
    'payments',
    'tripExpenses',
    'adjustments',
    'emailLogs',
    'auditLogs',
    'subscriptionInvoices',
    'invites',
    'members',
  ];
  for (const s of subs) {
    await deleteSubcollectionDocs(tenantId, s);
  }
  const txSnap = await getDocs(
    query(collection(db, 'subscriptionTransactions'), where('tenantId', '==', tenantId))
  ).catch(() => null);
  if (txSnap && !txSnap.empty) {
    for (let i = 0; i < txSnap.docs.length; i += 400) {
      const batch = writeBatch(db);
      for (const d of txSnap.docs.slice(i, i + 400)) {
        batch.delete(d.ref);
      }
      await batch.commit();
    }
  }
  await deleteDoc(doc(db, 'tenants', tenantId));
  if (getActiveTenantId() === tenantId) {
    clearActiveTenantSelection();
  }
  return { deleted: true, tenantId };
}

export interface SuperadminResetTenantPayload {
  removeSecondaryUsers: boolean;
  resetAdminPassword?: string;
  clearSubscriptionHistory: boolean;
  resetDocumentCounters: boolean;
  seedSampleData: boolean;
}

export async function apiSuperadminResetTenant(
  tenantId: string,
  payload: SuperadminResetTenantPayload
): Promise<{
  reset: boolean;
  tenant: Tenant;
  adminUser: ErpUser | null;
  erasedCounts: Record<string, number>;
}> {
  requireSignedInVerified();
  if (!isCurrentUserSuperadmin()) throw new Error('Superadmin access required.');
  const subs = ['contacts', 'bookings', 'bookingRequests', 'lpos', 'invoices', 'vouchers', 'payments', 'tripExpenses', 'adjustments', 'emailLogs', 'auditLogs'];
  const erasedCounts: Record<string, number> = {};
  for (const s of subs) {
    erasedCounts[s] = await deleteSubcollectionDocs(tenantId, s);
  }
  if (payload.removeSecondaryUsers) {
    const memList = await readSubcollection<ErpUser>(tenantId, 'members');
    for (const m of memList) {
      if (m.role !== 'admin' && !m.isSuperadmin) {
        await deleteDoc(doc(db, 'tenants', tenantId, 'members', m.id));
      }
    }
    erasedCounts.invites = await deleteSubcollectionDocs(tenantId, 'invites');
  }
  if (payload.clearSubscriptionHistory) {
    const txSnap = await getDocs(query(collection(db, 'subscriptionTransactions'), where('tenantId', '==', tenantId)));
    const batch = writeBatch(db);
    txSnap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
  const tRef = doc(db, 'tenants', tenantId);
  if (payload.resetDocumentCounters) {
    const tSnap = await getDoc(tRef);
    const cur = tSnap.data()?.documentNumbering || {};
    await updateDoc(tRef, {
      documentNumbering: {
        ...cur,
        invoiceNextNumber: 1,
        lpoNextNumber: 1,
        voucherNextNumber: 1,
        bookingNextNumber: 1,
      },
      updatedAt: serverTimestamp(),
    });
  }
  const refreshed = await getDoc(tRef);
  return {
    reset: true,
    tenant: normalizeDoc<Tenant>(refreshed.id, refreshed.data()!),
    adminUser: null,
    erasedCounts,
  };
}

export async function apiSuperadminCreatePackage(
  payload: PackageInputPayload
): Promise<{ package: SubscriptionPackage }> {
  requireSignedInVerified();
  if (!isCurrentUserSuperadmin()) throw new Error('Superadmin access required.');
  const id = sanitizeIdSegment(payload.name.toLowerCase()).slice(0, 40) || generateSafeId('pkg');
  const pkg: SubscriptionPackage = { ...payload, id, sortOrder: Date.now() };
  await setDoc(doc(db, 'platformPackages', id), stripUndefined({ ...pkg, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  return { package: pkg };
}

export async function apiSuperadminUpdatePackage(
  packageId: string,
  payload: Partial<PackageInputPayload>
): Promise<{ package: SubscriptionPackage }> {
  requireSignedInVerified();
  if (!isCurrentUserSuperadmin()) throw new Error('Superadmin access required.');
  const ref = doc(db, 'platformPackages', packageId);
  await updateDoc(ref, stripUndefined({ ...payload, updatedAt: serverTimestamp() }));
  const snap = await getDoc(ref);
  return { package: normalizeDoc<SubscriptionPackage>(snap.id, snap.data()!) };
}

export async function apiSuperadminDeletePackage(packageId: string): Promise<{ deleted: boolean; packageId: string }> {
  requireSignedInVerified();
  if (!isCurrentUserSuperadmin()) throw new Error('Superadmin access required.');
  await deleteDoc(doc(db, 'platformPackages', packageId));
  return { deleted: true, packageId };
}

export async function apiSuperadminReviewTransaction(
  txId: string,
  action: 'approve' | 'decline',
  notes?: string
): Promise<{ transaction: SubscriptionTransaction; tenant?: Tenant }> {
  requireSignedInVerified();
  if (!isCurrentUserSuperadmin()) throw new Error('Superadmin access required.');
  const txRef = doc(db, 'subscriptionTransactions', txId);
  const txSnap = await getDoc(txRef);
  if (!txSnap.exists()) throw new Error('Transaction not found.');
  const tx = normalizeDoc<SubscriptionTransaction>(txSnap.id, txSnap.data());
  const nextStatus = action === 'approve' ? 'Approved' : 'Declined';

  const batch = writeBatch(db);
  batch.update(txRef, stripUndefined({ status: nextStatus, notes: notes ?? tx.notes ?? '', updatedAt: serverTimestamp() }));
  let updatedTenant: Tenant | undefined;
  if (action === 'approve') {
    const { packages } = await fetchPlatformPackagesAndSettings();
    const pkg = packages.find((p) => p.id === tx.packageId);
    const tRef = doc(db, 'tenants', tx.tenantId);
    batch.update(
      tRef,
      stripUndefined({
        subscriptionStatus: 'Active',
        isActive: true,
        packageId: tx.packageId,
        packageName: tx.packageName,
        plan: tx.packageId,
        ...(pkg
          ? {
              maxBusinessUnits: pkg.maxBusinessUnits,
              maxUsers: pkg.maxUsers,
              monthlyDocLimit: pkg.maxMonthlyDocs,
              enabledModules: pkg.modules,
            }
          : {}),
        currentPeriodEnd: tx.endDate,
        updatedAt: serverTimestamp(),
      })
    );
  }
  await batch.commit();
  if (action === 'approve') {
    const tSnap = await getDoc(doc(db, 'tenants', tx.tenantId));
    if (tSnap.exists()) updatedTenant = normalizeDoc<Tenant>(tSnap.id, tSnap.data());
  }
  return { transaction: { ...tx, status: nextStatus }, tenant: updatedTenant };
}

export async function apiSuperadminCreateTransaction(payload: {
  tenantId: string;
  packageId: string;
  paidVia: SubscriptionPaymentMethod;
  paymentTransactionRef?: string;
  amountPaid?: number;
  startDate?: string;
  endDate?: string;
  status?: 'Approved' | 'Waiting';
  notes?: string;
}): Promise<{ transaction: SubscriptionTransaction; tenant: Tenant }> {
  const res = await apiSuperadminAssignSubscription(payload.tenantId, {
    packageId: payload.packageId,
    status: payload.status === 'Waiting' ? 'Waiting Approval' : 'Active',
    startDate: payload.startDate || new Date().toISOString().slice(0, 10),
    endDate: payload.endDate || addDaysIso(new Date().toISOString(), 30),
    paidVia: payload.paidVia,
    paymentTransactionRef: payload.paymentTransactionRef,
    amountPaid: payload.amountPaid,
    notes: payload.notes,
  });
  return res;
}

export async function apiSuperadminUpdateSettings(
  payload: Partial<PlatformSettings>
): Promise<{ platformSettings: PlatformSettings }> {
  requireSignedInVerified();
  if (!isCurrentUserSuperadmin()) throw new Error('Superadmin access required.');
  const merged = { ...defaultPlatformSettings(), ...payload };
  const ref = doc(db, 'platformSettings', 'default');
  const publicFlagsRef = doc(db, 'publicConfig', 'features');
  const batch = writeBatch(db);
  batch.set(ref, stripUndefined({ ...merged, updatedAt: serverTimestamp() }), { merge: true });
  batch.set(
    publicFlagsRef,
    {
      demoLoginEnabled: merged.demoLoginEnabled !== false,
      operationsGuideEnabled: merged.operationsGuideEnabled !== false,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  await batch.commit();
  const snap = await getDoc(ref);
  return { platformSettings: normalizeDoc<PlatformSettings>('default', snap.data()!) };
}
