import type {
  AppPermission,
  AuditLogEntry,
  Booking,
  BookingRequest,
  Contact,
  CurrencyCode,
  EmailLog,
  ErpUser,
  Invoice,
  LedgerAdjustment,
  LocalPurchaseOrder,
  PackageInterval,
  PackageModules,
  Payment,
  PaymentMethod,
  PlatformSettings,
  SubscriptionPackage,
  SubscriptionPaymentMethod,
  SubscriptionStatus,
  SubscriptionTransaction,
  SuperadminOverviewResponse,
  Tenant,
  TripExpense,
  UserRole,
  Voucher,
} from '../types';

const SESSION_TOKEN_KEY = 'tour_erp_session_token';
const OFFLINE_CACHE_KEY = 'tour_erp_offline_snapshot_v1';

export interface OfflineSnapshotEnvelope {
  cachedAt: string;
  userId: string;
  tenantId: string;
  data: BootstrapResponse;
}

function readStoredToken(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    return (
      window.sessionStorage.getItem(SESSION_TOKEN_KEY) ||
      window.localStorage.getItem(SESSION_TOKEN_KEY)
    );
  } catch {
    return null;
  }
}

export function isPersistentSession(): boolean {
  try {
    return typeof window !== 'undefined' && Boolean(window.localStorage.getItem(SESSION_TOKEN_KEY));
  } catch {
    return false;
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
    // Ignore storage restrictions
  }
}

let inMemoryAuthToken: string | null = readStoredToken();
let onUnauthorizedHandler: ((message: string) => void) | null = null;

export function setAuthToken(token: string | null, rememberMe?: boolean): void {
  inMemoryAuthToken = token;
  try {
    if (typeof window !== 'undefined') {
      if (!token) {
        window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
        window.localStorage.removeItem(SESSION_TOKEN_KEY);
        clearOfflineSnapshot();
      } else {
        const persist = rememberMe !== undefined ? rememberMe : isPersistentSession();
        if (persist) {
          window.localStorage.setItem(SESSION_TOKEN_KEY, token);
          window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
        } else {
          window.sessionStorage.setItem(SESSION_TOKEN_KEY, token);
          window.localStorage.removeItem(SESSION_TOKEN_KEY);
        }
      }
    }
  } catch {
    // Ignore storage quota or private browsing restrictions
  }
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function setOnUnauthorizedHandler(handler: ((message: string) => void) | null): void {
  onUnauthorizedHandler = handler;
}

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
  adminPassword: string;
  adminConfirmPassword: string;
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
}

export interface CreateUserPayload {
  prefix: string;
  firstName: string;
  lastName: string;
  email: string;
  username: string;
  password: string;
  confirmPassword: string;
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

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const sentToken = Boolean(inMemoryAuthToken);
  if (inMemoryAuthToken) {
    headers.set('Authorization', `Bearer ${inMemoryAuthToken}`);
  }

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data !== null && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    if (res.status === 401 && sentToken) {
      setAuthToken(null);
      onUnauthorizedHandler?.(errMsg);
    }
    throw new Error(errMsg);
  }

  return data as T;
}

export function apiFetchPublicPlatform(): Promise<{
  platformSettings: PlatformSettings;
  packages: SubscriptionPackage[];
}> {
  return apiFetch('/api/public/platform');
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

export function apiFetchLiveFxRates(
  base: CurrencyCode,
  refresh = false
): Promise<LiveFxRatesResponse> {
  const qs = new URLSearchParams({ base });
  if (refresh) qs.set('refresh', '1');
  return apiFetch<LiveFxRatesResponse>(`/api/fx/rates?${qs.toString()}`);
}

export async function apiLogin(payload: LoginPayload): Promise<AuthResponse> {
  const data = await apiFetch<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAuthToken(data.token, Boolean(payload.rememberMe));
  return data;
}

export async function apiRegisterBusiness(payload: RegisterBusinessPayload): Promise<AuthResponse> {
  const data = await apiFetch<AuthResponse>('/api/auth/register-business', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAuthToken(data.token, true);
  return data;
}

export async function apiStopImpersonation(): Promise<AuthResponse> {
  const data = await apiFetch<AuthResponse>('/api/auth/stop-impersonation', {
    method: 'POST',
  });
  setAuthToken(data.token);
  return data;
}

export async function apiRestoreSession(): Promise<AuthResponse> {
  return apiFetch<AuthResponse>('/api/auth/session');
}

export async function apiFetchBootstrap(): Promise<BootstrapResponse> {
  const data = await apiFetch<BootstrapResponse>('/api/erp/bootstrap');
  saveOfflineSnapshot(data);
  return data;
}

export function apiUpdateTenant(payload: Record<string, unknown>): Promise<{ tenant: Tenant }> {
  return apiFetch<{ tenant: Tenant }>('/api/erp/tenant', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function apiRenewSubscription(payload: {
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
  return apiFetch('/api/erp/subscription-renew', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function apiListUsers(): Promise<{ users: ErpUser[] }> {
  return apiFetch<{ users: ErpUser[] }>('/api/users');
}

export function apiCreateUser(payload: CreateUserPayload): Promise<{ user: ErpUser }> {
  return apiFetch<{ user: ErpUser }>('/api/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function apiUpdateUser(userId: string, payload: UpdateUserPayload): Promise<{ user: ErpUser }> {
  return apiFetch<{ user: ErpUser }>(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function apiDeleteUser(userId: string): Promise<{ deleted: boolean; id: string }> {
  return apiFetch<{ deleted: boolean; id: string }>(`/api/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export function apiCreateDoc<T>(collectionName: string, payload: Record<string, unknown>): Promise<{ item: T }> {
  return apiFetch<{ item: T }>(`/api/erp/${encodeURIComponent(collectionName)}`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function apiUpdateDoc<T>(
  collectionName: string,
  docId: string,
  payload: Record<string, unknown>
): Promise<{ item: T }> {
  return apiFetch<{ item: T }>(
    `/api/erp/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export function apiDeleteDoc(collectionName: string, docId: string): Promise<{ deleted: boolean; id: string }> {
  return apiFetch<{ deleted: boolean; id: string }>(
    `/api/erp/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`,
    {
      method: 'DELETE',
    }
  );
}

export function apiAllocatePayment(payload: {
  receiptNo: string;
  paymentDate: string;
  paymentTime?: string;
  method: PaymentMethod;
  reference: string;
  notes?: string;
  fxRateToBase: number;
  allocations: Array<{ invoiceId: string; amount: number }>;
}): Promise<{ payment: Payment; invoices: Invoice[] }> {
  return apiFetch<{ payment: Payment; invoices: Invoice[] }>('/api/erp/payments/allocate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function apiSendOverdueEmail(payload: Record<string, unknown>): Promise<{
  deliveryMode: 'smtp_sent' | 'outbox_queued';
  subject: string;
  bodyPreview: string;
  smtpConfigured: boolean;
}> {
  return apiFetch('/api/emails/send-overdue', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function apiFetchAuditLogs(params?: {
  action?: string;
  search?: string;
}): Promise<{ logs: AuditLogEntry[] }> {
  const qs = new URLSearchParams();
  if (params?.action && params.action !== 'all') qs.set('action', params.action);
  if (params?.search?.trim()) qs.set('search', params.search.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch<{ logs: AuditLogEntry[] }>(`/api/erp/audit-logs${suffix}`);
}

export function apiRunScheduledOverdue(portalOrigin?: string): Promise<{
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
  return apiFetch('/api/erp/overdue/run-scheduled', {
    method: 'POST',
    body: JSON.stringify({ portalOrigin }),
  });
}

// Superadmin Platform APIs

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
  adminPassword: string;
  adminConfirmPassword: string;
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

export function apiFetchSuperadminOverview(): Promise<SuperadminOverviewResponse> {
  return apiFetch<SuperadminOverviewResponse>('/api/superadmin/overview');
}

export function apiSuperadminCreateTenant(
  payload: SuperadminCreateTenantPayload
): Promise<{ tenant: Tenant; adminUser: ErpUser }> {
  return apiFetch('/api/superadmin/tenants', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function apiSuperadminUpdateTenantStatus(
  tenantId: string,
  payload: { isActive?: boolean; subscriptionStatus?: SubscriptionStatus }
): Promise<{ tenant: Tenant }> {
  return apiFetch(`/api/superadmin/tenants/${encodeURIComponent(tenantId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function apiSuperadminAssignSubscription(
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
  return apiFetch(`/api/superadmin/tenants/${encodeURIComponent(tenantId)}/assign-subscription`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function apiSuperadminUpdateTenantAdmin(
  tenantId: string,
  payload: { isActive?: boolean; newPassword?: string }
): Promise<{ adminUser: ErpUser }> {
  return apiFetch(`/api/superadmin/tenants/${encodeURIComponent(tenantId)}/admin`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function apiSuperadminImpersonateTenant(tenantId: string): Promise<AuthResponse> {
  const data = await apiFetch<AuthResponse>(
    `/api/superadmin/tenants/${encodeURIComponent(tenantId)}/impersonate`,
    { method: 'POST' }
  );
  setAuthToken(data.token);
  return data;
}

export function apiSuperadminDeleteTenant(
  tenantId: string
): Promise<{ deleted: boolean; tenantId: string }> {
  return apiFetch(`/api/superadmin/tenants/${encodeURIComponent(tenantId)}`, {
    method: 'DELETE',
  });
}

export interface SuperadminResetTenantPayload {
  removeSecondaryUsers: boolean;
  resetAdminPassword?: string;
  clearSubscriptionHistory: boolean;
  resetDocumentCounters: boolean;
  seedSampleData: boolean;
}

export function apiSuperadminResetTenant(
  tenantId: string,
  payload: SuperadminResetTenantPayload
): Promise<{
  reset: boolean;
  tenant: Tenant;
  adminUser: ErpUser | null;
  erasedCounts: Record<string, number>;
}> {
  return apiFetch(`/api/superadmin/tenants/${encodeURIComponent(tenantId)}/reset`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function apiSuperadminCreatePackage(
  payload: PackageInputPayload
): Promise<{ package: SubscriptionPackage }> {
  return apiFetch('/api/superadmin/packages', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function apiSuperadminUpdatePackage(
  packageId: string,
  payload: Partial<PackageInputPayload>
): Promise<{ package: SubscriptionPackage }> {
  return apiFetch(`/api/superadmin/packages/${encodeURIComponent(packageId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function apiSuperadminDeletePackage(
  packageId: string
): Promise<{ deleted: boolean; packageId: string }> {
  return apiFetch(`/api/superadmin/packages/${encodeURIComponent(packageId)}`, {
    method: 'DELETE',
  });
}

export function apiSuperadminReviewTransaction(
  txId: string,
  action: 'approve' | 'decline',
  notes?: string
): Promise<{ transaction: SubscriptionTransaction; tenant?: Tenant }> {
  return apiFetch(`/api/superadmin/transactions/${encodeURIComponent(txId)}/review`, {
    method: 'POST',
    body: JSON.stringify({ action, notes }),
  });
}

export function apiSuperadminCreateTransaction(payload: {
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
  return apiFetch('/api/superadmin/transactions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function apiSuperadminUpdateSettings(
  payload: Partial<PlatformSettings>
): Promise<{ platformSettings: PlatformSettings }> {
  return apiFetch('/api/superadmin/settings', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}
