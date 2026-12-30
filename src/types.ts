export type CurrencyCode = 'USD' | 'KES' | 'EUR';
export type SubscriptionPlanId = string;
export type PackageInterval = 'Monthly' | 'Quarterly' | 'Yearly' | 'Lifetime';
export type SubscriptionStatus = 'Active' | 'Trial' | 'Expired' | 'Waiting Approval' | 'Inactive';
export type SubscriptionTxStatus = 'Approved' | 'Waiting' | 'Declined' | 'Expired';
export type SubscriptionPaymentMethod = 'Bank Transfer' | 'M-Pesa' | 'Card' | 'Manual/Admin';
export type BillingCycle = 'monthly' | 'annual';
export type UserRole = 'superadmin' | 'admin' | 'reservations' | 'accounts' | 'driver_guide' | 'client' | 'custom';
export type AppPermission =
  | 'dashboard'
  | 'contacts'
  | 'bookings'
  | 'lpos'
  | 'vouchers'
  | 'invoices'
  | 'reports'
  | 'overdue'
  | 'users'
  | 'settings'
  | 'portal';

export interface PackageModules {
  vouchers: boolean;
  advanceInvoices: boolean;
  statements: boolean;
  clientPortal: boolean;
  fleetDispatch: boolean;
  multiCurrency: boolean;
  automatedOverdueEmails: boolean;
}

export const DEFAULT_PACKAGE_MODULES: PackageModules = {
  vouchers: true,
  advanceInvoices: true,
  statements: true,
  clientPortal: true,
  fleetDispatch: true,
  multiCurrency: true,
  automatedOverdueEmails: true,
};

export interface SubscriptionPackage {
  id: string;
  name: string;
  description: string;
  price: number;
  currency: CurrencyCode;
  interval: PackageInterval;
  trialDays: number;
  maxBusinessUnits: number; // 0 = unlimited
  maxUsers: number; // 0 = unlimited
  maxMonthlyDocs: number; // 0 = unlimited bookings/invoices per month
  modules: PackageModules;
  isActive: boolean;
  isPopular: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface SubscriptionTransaction {
  id: string;
  tenantId: string;
  businessName: string;
  packageId: string;
  packageName: string;
  status: SubscriptionTxStatus;
  startDate: string;
  trialEndDate: string;
  endDate: string;
  paidVia: SubscriptionPaymentMethod;
  paymentTransactionRef: string;
  amountPaid: number;
  currency: CurrencyCode;
  notes?: string;
  createdBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface PlatformSettings {
  appName: string;
  logoUrl: string;
  supportEmail: string;
  supportPhone: string;
  defaultCurrency: CurrencyCode;
  gracePeriodDays: number;
  paymentInstructions: string;
  enabledGateways: {
    bankTransfer: boolean;
    mpesa: boolean;
    card: boolean;
  };
  demoLoginEnabled?: boolean;
  operationsGuideEnabled?: boolean;
}

export interface BusinessUnit {
  code: string;
  name: string;
  city: string;
  invoicePrefix: string;
  voucherPrefix: string;
}

export type InitialsPlacement = 'suffix' | 'prefix' | 'none';

export interface DocumentNumberingPreferences {
  companyInitials: string;
  initialsPlacement: InitialsPlacement;
  separator: '-' | '/';
  includeBranchCode: boolean;
  invoicePrefix: string;
  invoiceNextNumber: number;
  lpoPrefix: string;
  lpoNextNumber: number;
  voucherPrefix: string;
  voucherNextNumber: number;
  bookingPrefix: string;
  bookingNextNumber: number;
  zeroPadDigits: number;
}

export interface SubscriptionPlanSpec {
  id: string;
  name: string;
  audience: string;
  monthlyPriceUsd: number;
  annualMonthlyPriceUsd: number;
  monthlyDocLimit: number;
  teamSeatLimit: number;
  automatedOverdueEmails: boolean;
  customLetterhead: boolean;
  onlinePortalPayments: boolean;
  summary: string;
}

export const SUBSCRIPTION_PLANS: Record<string, SubscriptionPlanSpec> = {
  starter: {
    id: 'starter',
    name: 'Starter Tour Plan',
    audience: 'For boutique safari operators',
    monthlyPriceUsd: 39,
    annualMonthlyPriceUsd: 32,
    monthlyDocLimit: 40,
    teamSeatLimit: 3,
    automatedOverdueEmails: false,
    customLetterhead: true,
    onlinePortalPayments: false,
    summary: 'Core bookings, vouchers, and advance invoicing for small operator teams (up to 3 users, 1 branch).',
  },
  growth: {
    id: 'growth',
    name: 'Professional Safari ERP',
    audience: 'For scaling tour agencies',
    monthlyPriceUsd: 99,
    annualMonthlyPriceUsd: 79,
    monthlyDocLimit: 300,
    teamSeatLimit: 12,
    automatedOverdueEmails: true,
    customLetterhead: true,
    onlinePortalPayments: true,
    summary: 'Full multi-currency ERP, vouchers, client portal, fleet dispatch, statements, and up to 12 staff seats.',
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise Multi-Branch',
    audience: 'For multi-branch DMCs',
    monthlyPriceUsd: 249,
    annualMonthlyPriceUsd: 199,
    monthlyDocLimit: 0,
    teamSeatLimit: 0,
    automatedOverdueEmails: true,
    customLetterhead: true,
    onlinePortalPayments: true,
    summary: 'Unlimited branches, unlimited users, unlimited monthly bookings & invoices, and full module suite.',
  },
};

export interface OverdueReminderSettings {
  enabled: boolean;
  frequencyDays: number;
  lastAutoRunAt?: string;
}

export interface AuditLogEntry {
  id: string;
  tenantId: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  action: 'create' | 'update' | 'delete' | 'payment' | 'email' | 'settings' | 'reset' | 'auth';
  entityType: string;
  entityId: string;
  summary: string;
  createdAt: string;
}

export type ThemePaletteId = 'emerald' | 'ocean' | 'slate' | 'terracotta' | 'amber' | 'plum';
export type ThemeFontFamily = 'modern' | 'clean' | 'humanist' | 'classic' | 'editorial';
export type ThemeFontSize = 'compact' | 'normal' | 'comfortable';
export type ThemeFontStyle = 'regular' | 'crisp' | 'bold';
export type ThemeIconStyle = 'thin' | 'standard' | 'bold' | 'tinted';

export interface TenantAppearance {
  palette: ThemePaletteId;
  fontFamily: ThemeFontFamily;
  fontSize: ThemeFontSize;
  fontStyle: ThemeFontStyle;
  iconStyle: ThemeIconStyle;
}

export interface Tenant {
  id: string;
  name: string;
  legalName: string;
  logoUrl?: string;
  poBoxAddress: string;
  voucherAddress: string;
  phone: string;
  email: string;
  taxPin: string;
  defaultClause: string;
  businessUnits: BusinessUnit[];
  currency: CurrencyCode;
  isActive: boolean;
  packageId: string;
  packageName: string;
  plan: string;
  subscriptionStatus: SubscriptionStatus;
  billingCycle: BillingCycle;
  maxBusinessUnits: number; // 0 = unlimited
  maxUsers: number; // 0 = unlimited
  monthlyDocLimit: number; // 0 = unlimited
  enabledModules: PackageModules;
  documentNumbering?: DocumentNumberingPreferences;
  overdueReminderSettings?: OverdueReminderSettings;
  appearance?: TenantAppearance;
  trialEndsAt: string;
  currentPeriodEnd: string;
  ownerUid: string;
  ownerEmail: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ErpUser {
  id: string;
  tenantId: string;
  businessId?: string | null;
  isSuperadmin?: boolean;
  prefix: string;
  firstName: string;
  lastName: string;
  displayName: string;
  email: string;
  username: string;
  role: UserRole;
  customRoleName?: string;
  permissions: AppPermission[];
  allowedUnitCodes: string[];
  defaultUnitCode: string;
  isActive: boolean;
  contactId?: string;
  lastLoginAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ContactType = 'client' | 'supplier';
export type SupplierBillingMode = 'charge_company' | 'client_direct';

export interface SupplierRates {
  singleRate: number;
  twinRate: number;
  doubleRate: number;
  tripleRate: number;
  defaultMealPlan: MealPlan;
  defaultBillingMode: SupplierBillingMode;
  paymentTermsDays: number;
}

export interface Contact {
  id: string;
  tenantId: string;
  type: ContactType;
  category: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  taxPin: string;
  currency: CurrencyCode;
  openingBalance: number;
  creditLimit: number;
  notes: string;
  supplierRates?: SupplierRates;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type BookingStatus = 'Inquiry' | 'Confirmed' | 'Amended' | 'Cancelled' | 'Completed';
export type DispatchStatus = 'Unassigned' | 'Assigned' | 'En Route' | 'Completed';

export interface BookingDispatch {
  driverName: string;
  driverPhone: string;
  vehicleReg: string;
  vehicleType: string;
  pickupTime: string;
  dropoffTime: string;
  pickupLocation: string;
  dispatchStatus: DispatchStatus;
}

export interface AmendmentHistoryEntry {
  date: string;
  summary: string;
  oldDates: string;
  newDates: string;
  oldRooms: string;
  newRooms: string;
  feeAmount: number;
  feeCurrency: CurrencyCode;
}

export interface Booking {
  id: string;
  tenantId: string;
  branchCode: string;
  bookingRef: string;
  clientId: string;
  clientName: string;
  clientEmail: string;
  favourOf: string;
  adults: number;
  children: number;
  startDate: string;
  endDate: string;
  balanceDueDate: string;
  status: BookingStatus;
  notes: string;
  dispatch?: BookingDispatch;
  amendmentHistory?: AmendmentHistoryEntry[];
  cancellationFee?: number;
  refundAmount?: number;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type BookingRequestType = 'amendment' | 'cancellation';
export type BookingRequestStatus = 'pending' | 'approved' | 'declined';

export interface BookingRequest {
  id: string;
  tenantId: string;
  bookingId: string;
  bookingRef: string;
  clientId: string;
  clientName: string;
  clientEmail: string;
  requestType: BookingRequestType;
  preferredDates: string;
  message: string;
  status: BookingRequestStatus;
  staffNotes: string;
  requestedByUid: string;
  resolvedByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AgencySnapshot {
  name: string;
  legalName: string;
  address: string;
  phone: string;
  email: string;
  logoUrl?: string;
}

export interface InvoiceLineItem {
  description: string;
  qty: number;
  rate: number;
  amount: number;
}

export type InvoiceStatus = 'pending' | 'partial' | 'paid' | 'overdue' | 'cancelled';
export type InvoiceType = 'Advance' | 'Proforma' | 'Tax Invoice';

export interface Invoice {
  id: string;
  tenantId: string;
  branchCode: string;
  invoiceType: InvoiceType;
  bookingId: string;
  clientId: string;
  agencySnapshot: AgencySnapshot;
  invoiceNo: string;
  issueDate: string;
  dueDate: string;
  lpoNo: string;
  customerName: string;
  customerEmail: string;
  customerAddress: string;
  serviceRenderedSummary: string;
  lineItems: InvoiceLineItem[];
  taxEnabled?: boolean;
  taxRate?: number;
  subtotal?: number;
  taxAmount?: number;
  totalDue: number;
  paidAmount: number;
  currency: CurrencyCode;
  fxRateToBase?: number;
  version?: number;
  status: InvoiceStatus;
  portalToken: string;
  lastReminderSentAt: string;
  reminderCount: number;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type VoucherAction = 'RESERVE' | 'AMEND' | 'CANCEL';
export type MealPlan = 'BB' | 'HB' | 'FB' | 'AI' | 'NONE';
export type VoucherRequestStatus = 'CONFIRMED' | 'CANCELLED' | 'WAITLISTED' | 'PENDING' | 'AMENDED';
export type VoucherCopyEdition = 'WHITE' | 'BLUE' | 'YELLOW';

export interface Voucher {
  id: string;
  tenantId: string;
  branchCode: string;
  bookingId: string;
  supplierId: string;
  voucherNo: string;
  toRecipient: string;
  unit: string;
  ats: string;
  favourOf: string;
  datesLabel: string;
  actionType: VoucherAction;
  dateRequiredIn: string;
  dateRequiredOut: string;
  nights: number;
  amendedFromIn: string;
  amendedFromOut: string;
  twinWb: string;
  singleWb: string;
  doubleWb: string;
  tripleWb: string;
  amendedTwinWb: string;
  amendedSingleWb: string;
  amendedDoubleWb: string;
  amendedTripleWb: string;
  chargeAloha: boolean;
  extrasDirectCash: boolean;
  customBillingClause?: string;
  mealPlan: MealPlan;
  specialRequirementsFlag: boolean;
  specialRequirements: string;
  requestStatus: VoucherRequestStatus;
  confirmationRef?: string;
  followUpDate?: string;
  supplierCost?: number;
  supplierCurrency?: CurrencyCode;
  supplierPaidAmount?: number;
  fxRateToBase?: number;
  version?: number;
  amendmentHistory?: AmendmentHistoryEntry[];
  signedBy: string;
  company: string;
  confirmationDate: string;
  copyEdition: VoucherCopyEdition;
  linkedInvoiceId: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type LpoCategory = 'supplier_po' | 'client_lpo';
export type LpoStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Issued' | 'Fulfilled' | 'Cancelled';

export interface LpoLineItem {
  description: string;
  serviceDates?: string;
  qty: number;
  unitPrice: number;
  taxRate: number;
  amount: number;
}

export interface LocalPurchaseOrder {
  id: string;
  tenantId: string;
  branchCode: string;
  lpoNo: string;
  category: LpoCategory;
  status: LpoStatus;
  bookingId: string;
  bookingRef: string;
  contactId: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  contactAddress: string;
  issueDate: string;
  requiredDate: string;
  validUntil: string;
  paymentTerms: string;
  currency: CurrencyCode;
  fxRateToBase: number;
  lineItems: LpoLineItem[];
  subtotal: number;
  taxTotal: number;
  totalAmount: number;
  notes: string;
  termsAndConditions: string;
  authorizedBy: string;
  linkedVoucherId?: string;
  linkedInvoiceId?: string;
  linkedExpenseId?: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PaymentMethod = 'card' | 'mpesa' | 'bank_transfer' | 'cash';

export interface PaymentAllocation {
  invoiceId: string;
  invoiceNo: string;
  amount: number;
}

export interface Payment {
  id: string;
  tenantId: string;
  invoiceId: string;
  invoiceNo: string;
  customerEmail: string;
  customerName: string;
  amount: number;
  currency?: CurrencyCode;
  fxRateToBase?: number;
  paymentDate?: string;
  paymentTime?: string;
  paidAt?: string;
  receiptNo?: string;
  reconciled?: boolean;
  allocations?: PaymentAllocation[];
  method: PaymentMethod;
  reference: string;
  notes?: string;
  recordedByName?: string;
  status: 'completed' | 'pending' | 'failed';
  paidByUid: string;
  createdAt?: unknown;
}

export type TripExpenseCategory =
  | 'Accommodation'
  | 'Transport / Fuel'
  | 'Park Fees'
  | 'Guide / Driver'
  | 'Flights / Transfers'
  | 'Misc';

export interface TripExpense {
  id: string;
  tenantId: string;
  bookingId: string;
  bookingRef: string;
  supplierId: string;
  supplierName: string;
  voucherId: string;
  category: TripExpenseCategory;
  description: string;
  currency: CurrencyCode;
  amount: number;
  fxRateToBase: number;
  expenseDate: string;
  paymentStatus: 'unpaid' | 'paid';
  reference: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AdjustmentType =
  | 'credit_note'
  | 'refund'
  | 'amendment_fee'
  | 'cancellation_fee'
  | 'supplier_settlement';

export interface LedgerAdjustment {
  id: string;
  tenantId: string;
  contactId: string;
  contactName: string;
  contactType: ContactType;
  bookingId: string;
  invoiceId: string;
  adjustmentType: AdjustmentType;
  reference: string;
  currency: CurrencyCode;
  amount: number;
  fxRateToBase: number;
  issueDate: string;
  reason: string;
  reconciled: boolean;
  createdBy: string;
  createdAt?: unknown;
}

export interface EmailLog {
  id: string;
  tenantId: string;
  invoiceId: string;
  invoiceNo: string;
  recipientEmail: string;
  subject: string;
  bodyPreview: string;
  deliveryMode: 'smtp_sent' | 'outbox_queued' | 'failed';
  sentByUid: string;
  createdAt?: unknown;
}

export interface SubscriptionInvoice {
  id: string;
  tenantId: string;
  plan: SubscriptionPlanId;
  billingCycle: BillingCycle;
  amount: number;
  currency: 'USD';
  method: 'card' | 'mpesa' | 'bank_transfer';
  reference: string;
  status: 'paid' | 'trialing';
  paidByUid: string;
  createdAt?: unknown;
}

export interface LedgerEntry {
  date: string;
  reference: string;
  type: 'Opening' | 'Invoice' | 'Payment' | 'Voucher' | 'Credit Note' | 'Refund' | 'Fee' | 'Expense' | 'Settlement';
  description: string;
  debit: number;
  credit: number;
  runningBalance: number;
  fxNote?: string;
  reconciled?: boolean;
}

export interface AgingBuckets {
  contactId: string;
  contactName: string;
  currency: CurrencyCode;
  current: number;
  days31To60: number;
  days61To90: number;
  days90Plus: number;
  total: number;
}

export interface SuperadminTenantSummary {
  tenant: Tenant;
  effectiveStatus: SubscriptionStatus;
  isLocked: boolean;
  lockReason?: string;
  adminUsername: string;
  adminEmail: string;
  adminDisplayName: string;
  adminUserId: string;
  adminIsActive: boolean;
  usersCount: number;
  activeUsersCount: number;
  unitsCount: number;
  contactsCount: number;
  bookingsCount: number;
  invoicesCount: number;
  vouchersCount: number;
  monthlyDocsUsed: number;
  revenueByCurrency: Partial<Record<CurrencyCode, number>>;
}

export interface MonthlyEarningsPoint {
  month: string;
  USD: number;
  KES: number;
  EUR: number;
  count: number;
}

export interface YearlyEarningsPoint {
  year: string;
  USD: number;
  KES: number;
  EUR: number;
  count: number;
}

export interface SuperadminOverviewResponse {
  tenants: SuperadminTenantSummary[];
  packages: SubscriptionPackage[];
  transactions: SubscriptionTransaction[];
  platformSettings: PlatformSettings;
  stats: {
    totalBusinesses: number;
    activeBusinesses: number;
    trialBusinesses: number;
    expiredOrInactiveBusinesses: number;
    newSubscriptionsThisMonth: number;
    newSubscriptionsThisYear: number;
    pendingPaymentsCount: number;
    earningsByCurrency: Partial<Record<CurrencyCode, number>>;
    pendingPaymentsByCurrency: Partial<Record<CurrencyCode, number>>;
    monthlyEarningsChart: MonthlyEarningsPoint[];
    yearlyEarningsSummary: YearlyEarningsPoint[];
  };
}

export const ROLE_LABELS: Record<UserRole, string> = {
  superadmin: 'Platform Superadmin',
  admin: 'Admin',
  reservations: 'Reservations',
  accounts: 'Accounts',
  driver_guide: 'Driver / Guide',
  client: 'Client Portal',
  custom: 'Custom Role',
};

export const ALL_PERMISSIONS: Array<{ id: AppPermission; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'contacts', label: 'Contacts (Clients & Suppliers)' },
  { id: 'bookings', label: 'Bookings & Dispatch' },
  { id: 'lpos', label: 'Local Purchase Orders (LPOs)' },
  { id: 'vouchers', label: 'Hotel Vouchers' },
  { id: 'invoices', label: 'Invoices & Payments' },
  { id: 'reports', label: 'Reports & Statements' },
  { id: 'overdue', label: 'Overdue Email Alerts' },
  { id: 'users', label: 'User Management' },
  { id: 'settings', label: 'Settings & Subscriptions' },
  { id: 'portal', label: 'Client Portal Preview' },
];

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, AppPermission[]> = {
  superadmin: ['dashboard', 'users', 'settings'],
  admin: ['dashboard', 'contacts', 'bookings', 'lpos', 'vouchers', 'invoices', 'reports', 'overdue', 'users', 'settings', 'portal'],
  reservations: ['dashboard', 'contacts', 'bookings', 'lpos', 'vouchers', 'reports', 'portal'],
  accounts: ['dashboard', 'contacts', 'lpos', 'invoices', 'reports', 'overdue', 'portal'],
  driver_guide: ['dashboard', 'bookings', 'reports'],
  client: ['portal'],
  custom: ['dashboard', 'bookings'],
};

export function canAccessSection(
  role: UserRole,
  section: string,
  permissions?: AppPermission[]
): boolean {
  if (role === 'superadmin') return false;
  if (role === 'client') return section === 'portal';
  if (role === 'admin') return true;
  const effective = permissions && permissions.length > 0 ? permissions : DEFAULT_ROLE_PERMISSIONS[role] || [];
  if (section === 'statements') return effective.includes('reports');
  return effective.includes(section as AppPermission);
}

export const FIELD_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  DOC_NO_PATTERN: /^[A-Za-z0-9_/-]+$/,
  MAX_INVOICE_NO: 40,
  MAX_DATE: 20,
  MAX_LPO: 60,
  MAX_NAME: 160,
  MAX_EMAIL: 160,
  MAX_ADDRESS: 400,
  MAX_SUMMARY: 1000,
  MAX_LINE_ITEMS: 25,
  MAX_SPECIAL_REQ: 800,
};

export function deriveCompanyInitials(companyName: string): string {
  if (!companyName || typeof companyName !== 'string') return 'ORG';
  const stopWords = new Set(['ltd', 'limited', 'inc', 'llc', 'co', 'plc', 'corp', 'the', 'and', 'of']);
  const cleaned = companyName.replace(/[^a-zA-Z0-9\s]/g, ' ').trim();
  const words = cleaned
    .split(/\s+/)
    .filter((w) => w.length > 0 && !stopWords.has(w.toLowerCase()));
  if (words.length >= 2) {
    return words
      .slice(0, 5)
      .map((w) => w[0].toUpperCase())
      .join('');
  }
  if (words.length === 1) {
    return words[0].slice(0, 3).toUpperCase();
  }
  return 'ORG';
}

export function getEffectiveDocumentNumbering(
  tenant?: Pick<Tenant, 'name' | 'documentNumbering'> | null
): DocumentNumberingPreferences {
  const derived = deriveCompanyInitials(tenant?.name || 'Agency');
  const raw = tenant?.documentNumbering;
  const sanitizeInitials = (val: unknown) =>
    typeof val === 'string' && val.trim()
      ? val.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || derived
      : derived;
  const sanitizePrefix = (val: unknown, fallback: string) =>
    typeof val === 'string' && val.trim()
      ? val.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').replace(/[-_]+$/g, '').slice(0, 12) || fallback
      : fallback;

  return {
    companyInitials: sanitizeInitials(raw?.companyInitials),
    initialsPlacement:
      raw?.initialsPlacement === 'prefix' || raw?.initialsPlacement === 'none' || raw?.initialsPlacement === 'suffix'
        ? raw.initialsPlacement
        : 'suffix',
    separator: raw?.separator === '/' ? '/' : '-',
    includeBranchCode: Boolean(raw?.includeBranchCode),
    invoicePrefix: sanitizePrefix(raw?.invoicePrefix, 'INV'),
    invoiceNextNumber: Math.max(1, Math.floor(Number(raw?.invoiceNextNumber) || 1)),
    lpoPrefix: sanitizePrefix(raw?.lpoPrefix, 'LPO'),
    lpoNextNumber: Math.max(1, Math.floor(Number(raw?.lpoNextNumber) || 1)),
    voucherPrefix: sanitizePrefix(raw?.voucherPrefix, 'VCH'),
    voucherNextNumber: Math.max(1, Math.floor(Number(raw?.voucherNextNumber) || 1)),
    bookingPrefix: sanitizePrefix(raw?.bookingPrefix, 'BK'),
    bookingNextNumber: Math.max(1, Math.floor(Number(raw?.bookingNextNumber) || 1)),
    zeroPadDigits:
      raw?.zeroPadDigits !== undefined
        ? Math.min(6, Math.max(0, Math.floor(Number(raw.zeroPadDigits) || 0)))
        : 4,
  };
}

export function extractSequenceNumber(docNo: string): number {
  if (!docNo || typeof docNo !== 'string') return 0;
  const numParts = docNo
    .trim()
    .split(/[-/\s]+/)
    .filter((part) => /^\d+$/.test(part));
  if (numParts.length > 0) {
    const parsed = Number(numParts[numParts.length - 1]);
    return Number.isFinite(parsed) && parsed < 10_000_000 ? parsed : 0;
  }
  const trailingMatch = /(\d+)$/.exec(docNo.trim());
  if (trailingMatch) {
    const parsed = Number(trailingMatch[1]);
    return Number.isFinite(parsed) && parsed < 10_000_000 ? parsed : 0;
  }
  return 0;
}

export function formatDocumentNumber(params: {
  docType: 'invoice' | 'lpo' | 'voucher' | 'booking';
  tenant?: Pick<Tenant, 'name' | 'documentNumbering'> | null;
  existingNumbers?: string[];
  branchCode?: string;
  sequenceOverride?: number;
}): string {
  const prefs = getEffectiveDocumentNumbering(params.tenant);
  let prefix = prefs.invoicePrefix;
  let minNext = prefs.invoiceNextNumber;
  if (params.docType === 'lpo') {
    prefix = prefs.lpoPrefix;
    minNext = prefs.lpoNextNumber;
  } else if (params.docType === 'voucher') {
    prefix = prefs.voucherPrefix;
    minNext = prefs.voucherNextNumber;
  } else if (params.docType === 'booking') {
    prefix = prefs.bookingPrefix;
    minNext = prefs.bookingNextNumber;
  }

  let seq = minNext;
  if (typeof params.sequenceOverride === 'number' && params.sequenceOverride > 0) {
    seq = Math.floor(params.sequenceOverride);
  } else if (params.existingNumbers && params.existingNumbers.length > 0) {
    let maxExisting = 0;
    for (const raw of params.existingNumbers) {
      const n = extractSequenceNumber(raw);
      if (n > maxExisting) maxExisting = n;
    }
    seq = Math.max(minNext, maxExisting + 1);
  }

  const seqStr = prefs.zeroPadDigits > 0 ? String(seq).padStart(prefs.zeroPadDigits, '0') : String(seq);
  const sep = prefs.separator;
  const cleanBranch =
    prefs.includeBranchCode && params.branchCode
      ? params.branchCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
      : '';
  const initials = prefs.initialsPlacement !== 'none' ? prefs.companyInitials : '';

  const parts: string[] = [];
  if (prefs.initialsPlacement === 'prefix' && initials) {
    parts.push(initials);
  }
  if (cleanBranch && (cleanBranch !== initials || prefs.initialsPlacement === 'none')) {
    parts.push(cleanBranch);
  }
  if (prefix) {
    parts.push(prefix);
  }
  parts.push(seqStr);
  if (prefs.initialsPlacement === 'suffix' && initials) {
    parts.push(initials);
  }
  return parts.join(sep);
}

export const DEFAULT_DISPATCH: BookingDispatch = {
  driverName: '',
  driverPhone: '',
  vehicleReg: '',
  vehicleType: '4x4 Safari Landcruiser',
  pickupTime: '',
  dropoffTime: '',
  pickupLocation: '',
  dispatchStatus: 'Unassigned',
};

export interface LiveFxSnapshot {
  base: CurrencyCode;
  rates: Record<CurrencyCode, number>;
  inverseToBase: Record<CurrencyCode, number>;
  provider: string;
  updatedAt: string;
  isLive: boolean;
}

let activeLiveFxSnapshot: LiveFxSnapshot | null = null;

export function setLiveFxRates(snapshot: LiveFxSnapshot | null): void {
  activeLiveFxSnapshot = snapshot;
}

export function getLiveFxSnapshot(): LiveFxSnapshot | null {
  return activeLiveFxSnapshot;
}

export function getDefaultFxRate(docCurrency: CurrencyCode, baseCurrency: CurrencyCode): number {
  if (docCurrency === baseCurrency) return 1;

  if (activeLiveFxSnapshot?.rates) {
    const snap = activeLiveFxSnapshot;
    if (snap.base === baseCurrency && snap.inverseToBase?.[docCurrency]) {
      return Number(snap.inverseToBase[docCurrency].toFixed(6));
    }
    const docInSnap = snap.rates[docCurrency];
    const baseInSnap = snap.rates[baseCurrency];
    if (docInSnap && baseInSnap) {
      return Number((baseInSnap / docInSnap).toFixed(6));
    }
  }

  // Fallback approximate conversion rate: 1 unit of docCurrency = X units of baseCurrency
  const usdValues: Record<CurrencyCode, number> = {
    USD: 1,
    KES: 1 / 129,
    EUR: 1.08,
  };
  return Number((usdValues[docCurrency] / usdValues[baseCurrency]).toFixed(6));
}

export function convertCurrencyAmount(
  amount: number,
  fromCurrency: CurrencyCode,
  toCurrency: CurrencyCode
): number {
  const num = Number(amount);
  if (!Number.isFinite(num) || num === 0) return 0;
  if (fromCurrency === toCurrency) return Number(num.toFixed(2));

  if (activeLiveFxSnapshot?.rates) {
    const snap = activeLiveFxSnapshot;
    const fromInSnap = snap.rates[fromCurrency];
    const toInSnap = snap.rates[toCurrency];
    if (fromInSnap && toInSnap) {
      return Number(((num * toInSnap) / fromInSnap).toFixed(2));
    }
  }

  const usdValues: Record<CurrencyCode, number> = {
    USD: 1,
    KES: 1 / 129,
    EUR: 1.08,
  };
  return Number(((num * usdValues[fromCurrency]) / usdValues[toCurrency]).toFixed(2));
}

export function calculateNights(checkIn: string, checkOut: string): number {
  if (!checkIn || !checkOut) return 0;
  const start = new Date(checkIn);
  const end = new Date(checkOut);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  const diff = Math.round((end.getTime() - start.getTime()) / 86400000);
  return diff > 0 ? diff : 0;
}

export function formatMoney(amount: number, currency: CurrencyCode = 'USD'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function isInvoiceOverdue(invoice: Pick<Invoice, 'dueDate' | 'totalDue' | 'paidAmount' | 'status'>): boolean {
  if (invoice.status === 'paid' || invoice.status === 'cancelled') return false;
  if (invoice.paidAmount >= invoice.totalDue) return false;
  if (!invoice.dueDate) return false;
  const today = new Date().toISOString().slice(0, 10);
  return invoice.dueDate < today;
}

export function computeEffectiveStatus(invoice: Pick<Invoice, 'dueDate' | 'totalDue' | 'paidAmount' | 'status'>): InvoiceStatus {
  if (invoice.status === 'cancelled') return 'cancelled';
  if (invoice.paidAmount >= invoice.totalDue && invoice.totalDue > 0) return 'paid';
  if (isInvoiceOverdue(invoice)) return 'overdue';
  if (invoice.paidAmount > 0) return 'partial';
  return 'pending';
}

export function computeDaysPastDue(dueDate: string, refDate = new Date().toISOString().slice(0, 10)): number {
  if (!dueDate) return 0;
  const due = new Date(dueDate);
  const ref = new Date(refDate);
  if (Number.isNaN(due.getTime()) || Number.isNaN(ref.getTime())) return 0;
  const diff = Math.floor((ref.getTime() - due.getTime()) / 86400000);
  return diff > 0 ? diff : 0;
}

export function sanitizeIdSegment(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return cleaned.slice(0, 80) || 'doc';
}

export function generateSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${sanitizeIdSegment(prefix)}_${Date.now().toString(36)}_${rand}`;
}

export function formatPaymentMethodLabel(method: PaymentMethod): string {
  if (method === 'bank_transfer') return 'Bank Transfer';
  if (method === 'mpesa') return 'M-Pesa';
  if (method === 'card') return 'Card';
  return 'Cash';
}

export function formatPaymentTimestamp(
  p: Pick<Payment, 'paymentDate' | 'paymentTime' | 'paidAt' | 'createdAt'>
): { date: string; time: string; label: string; sortKey: string } {
  const createdStr = typeof p.createdAt === 'string' ? p.createdAt : '';
  const paidAtStr = typeof p.paidAt === 'string' ? p.paidAt : '';

  let date = typeof p.paymentDate === 'string' && p.paymentDate.trim() ? p.paymentDate.trim().slice(0, 10) : '';
  if (!date && paidAtStr.length >= 10) date = paidAtStr.slice(0, 10);
  if (!date && createdStr.length >= 10) date = createdStr.slice(0, 10);
  if (!date) date = '-';

  let time = typeof p.paymentTime === 'string' && p.paymentTime.trim() ? p.paymentTime.trim().slice(0, 5) : '';
  if (!time && paidAtStr.includes('T') && paidAtStr.length >= 16) {
    time = paidAtStr.slice(11, 16);
  }
  if (!time && createdStr) {
    const parsed = new Date(createdStr);
    if (!Number.isNaN(parsed.getTime())) {
      const hh = String(parsed.getHours()).padStart(2, '0');
      const mm = String(parsed.getMinutes()).padStart(2, '0');
      time = `${hh}:${mm}`;
    }
  }
  if (!time) time = '--:--';

  const sortTime = time === '--:--' ? '00:00' : time;
  const sortKey = `${date}T${sortTime}|${createdStr || paidAtStr}`;
  const label = time !== '--:--' ? `${date} · ${time}` : date;
  return { date, time, label, sortKey };
}

export interface InvoiceInstallmentRow {
  payment: Payment;
  installmentNumber: number;
  allocatedAmount: number;
  date: string;
  time: string;
  timestampLabel: string;
  cumulativePaid: number;
  remainingAfter: number;
}

export function getInvoicePaymentInstallments(
  invoice: Pick<Invoice, 'id' | 'totalDue' | 'paidAmount'>,
  payments: Payment[]
): InvoiceInstallmentRow[] {
  const matched: Array<{ payment: Payment; allocatedAmount: number; sortKey: string; date: string; time: string; label: string }> = [];

  for (const p of payments) {
    if (p.status === 'failed') continue;
    const alloc = p.allocations?.find((a) => a.invoiceId === invoice.id);
    let allocatedAmount = 0;
    if (alloc) {
      allocatedAmount = Number(alloc.amount) || 0;
    } else if (p.invoiceId === invoice.id) {
      allocatedAmount = Number(p.amount) || 0;
    }
    if (allocatedAmount <= 0) continue;

    const ts = formatPaymentTimestamp(p);
    matched.push({
      payment: p,
      allocatedAmount: Number(allocatedAmount.toFixed(2)),
      sortKey: ts.sortKey,
      date: ts.date,
      time: ts.time,
      label: ts.label,
    });
  }

  matched.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  const recordedTotal = Number(matched.reduce((s, m) => s + m.allocatedAmount, 0).toFixed(2));
  const priorUnloggedPaid = Math.max(0, Number(((invoice.paidAmount || 0) - recordedTotal).toFixed(2)));
  let cumulative = priorUnloggedPaid;

  return matched.map((item, idx) => {
    cumulative = Number((cumulative + item.allocatedAmount).toFixed(2));
    const remainingAfter = Math.max(0, Number(((invoice.totalDue || 0) - cumulative).toFixed(2)));
    return {
      payment: item.payment,
      installmentNumber: idx + 1,
      allocatedAmount: item.allocatedAmount,
      date: item.date,
      time: item.time,
      timestampLabel: item.label,
      cumulativePaid: cumulative,
      remainingAfter,
    };
  });
}

export const MAX_LOGO_DATA_URL_LENGTH = 350_000;

export function sanitizeLogoUrl(raw: unknown): string | null {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > MAX_LOGO_DATA_URL_LENGTH) return null;

  // Strict base64 raster image data URL only (explicitly excludes svg+xml)
  if (trimmed.startsWith('data:')) {
    if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
      return trimmed;
    }
    return null;
  }

  // Safe local path (single leading slash, no protocol-relative //)
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    if (/^\/[A-Za-z0-9._\-/]+$/.test(trimmed)) {
      return trimmed;
    }
    return null;
  }

  // Strict http/https URL
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function computeInvoiceTotals(
  lineItems: Array<{ qty: number; rate: number }>,
  taxEnabled?: boolean,
  taxRate?: number
): { subtotal: number; taxRate: number; taxAmount: number; totalDue: number } {
  const subtotal = Number(
    lineItems
      .reduce((sum, item) => sum + (Number(item.qty) || 0) * (Number(item.rate) || 0), 0)
      .toFixed(2)
  );
  const safeRate = taxEnabled ? Math.min(100, Math.max(0, Number(taxRate) || 0)) : 0;
  const taxAmount = safeRate > 0 ? Number(((subtotal * safeRate) / 100).toFixed(2)) : 0;
  const totalDue = Number((subtotal + taxAmount).toFixed(2));
  return { subtotal, taxRate: safeRate, taxAmount, totalDue };
}

