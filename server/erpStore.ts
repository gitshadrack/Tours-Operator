import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AppPermission,
  Booking,
  BookingRequest,
  Contact,
  EmailLog,
  ErpUser,
  Invoice,
  LedgerAdjustment,
  LocalPurchaseOrder,
  PackageModules,
  Payment,
  PlatformSettings,
  SubscriptionInvoice,
  SubscriptionPackage,
  SubscriptionStatus,
  SubscriptionTransaction,
  Tenant,
  TripExpense,
  UserRole,
  Voucher,
} from '../src/types.ts';
import {
  formatDocumentNumber,
  getEffectiveDocumentNumbering,
} from '../src/types.ts';

export interface StoredErpUser extends ErpUser {
  passwordHash: string;
}

export interface ErpDatabase {
  platformSettings: PlatformSettings;
  packages: Record<string, SubscriptionPackage>;
  tenants: Record<string, Tenant>;
  users: Record<string, StoredErpUser>;
  contacts: Record<string, Contact>;
  bookings: Record<string, Booking>;
  bookingRequests: Record<string, BookingRequest>;
  lpos: Record<string, LocalPurchaseOrder>;
  vouchers: Record<string, Voucher>;
  invoices: Record<string, Invoice>;
  payments: Record<string, Payment>;
  tripExpenses: Record<string, TripExpense>;
  adjustments: Record<string, LedgerAdjustment>;
  emailLogs: Record<string, EmailLog>;
  subscriptionTransactions: Record<string, SubscriptionTransaction>;
  subscriptionInvoices: Record<string, SubscriptionInvoice>;
}

const IS_SERVERLESS_RUNTIME = Boolean(
  process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT
);
const DATA_DIR = IS_SERVERLESS_RUNTIME
  ? path.join('/tmp', '.data')
  : path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'erp-store.json');
const TEMP_PATH = path.join(DATA_DIR, 'erp-store.json.tmp');

export const PLATFORM_TENANT_ID = '__platform__';
export const SUPERADMIN_USER_ID = 'usr_superadmin_platform';

export const DEFAULT_MODULES_FULL: PackageModules = {
  vouchers: true,
  advanceInvoices: true,
  statements: true,
  clientPortal: true,
  fleetDispatch: true,
  multiCurrency: true,
  automatedOverdueEmails: true,
};

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  appName: 'Tours & Travels Agency Operations',
  logoUrl: '',
  supportEmail: 'support@toursagencyops.com',
  supportPhone: '+254 700 410 900',
  defaultCurrency: 'USD',
  gracePeriodDays: 3,
  paymentInstructions:
    'M-Pesa Paybill: 522533 · Account: <Your Business ID> | Bank EFT: KCB Bank Kenya, Westlands Branch, USD Acct 1204982104 (Swift: KCBLKENX). Upload or enter your transaction code below for Superadmin approval.',
  enabledGateways: {
    bankTransfer: true,
    mpesa: true,
    card: true,
  },
};

export const PLATFORM_TENANT: Tenant = {
  id: PLATFORM_TENANT_ID,
  name: 'Tours & Travels Agency Operations',
  legalName: 'Tours & Travels Agency Operations Platform',
  poBoxAddress: '',
  voucherAddress: '',
  phone: '+254 700 410 900',
  email: 'support@toursagencyops.com',
  taxPin: '',
  defaultClause: '',
  businessUnits: [],
  currency: 'USD',
  isActive: true,
  packageId: 'enterprise',
  packageName: 'Platform Control Plane',
  plan: 'enterprise',
  subscriptionStatus: 'Active',
  billingCycle: 'annual',
  maxBusinessUnits: 0,
  maxUsers: 0,
  monthlyDocLimit: 0,
  enabledModules: DEFAULT_MODULES_FULL,
  trialEndsAt: '2099-12-31',
  currentPeriodEnd: '2099-12-31',
  ownerUid: SUPERADMIN_USER_ID,
  ownerEmail: 'superadmin@toursagencyops.com',
};

const SESSION_SECRET_PATH = path.join(DATA_DIR, '.session-secret');
let cachedSessionSecret: string | null = null;

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) return envSecret;
  if (cachedSessionSecret) return cachedSessionSecret;

  if (IS_SERVERLESS_RUNTIME) {
    const deployScope = [
      process.env.SITE_ID,
      process.env.NETLIFY_SITE_ID,
      process.env.DEPLOY_ID,
      process.env.AWS_LAMBDA_FUNCTION_NAME,
      process.env.URL,
      process.env.DEPLOY_PRIME_URL,
      process.env.COMMIT_REF,
    ]
      .filter(Boolean)
      .join('|');
    if (deployScope) {
      cachedSessionSecret = crypto
        .createHmac('sha256', 'safariledger-serverless-session')
        .update(deployScope)
        .digest('hex');
      return cachedSessionSecret;
    }
  }

  try {
    if (fs.existsSync(SESSION_SECRET_PATH)) {
      const existing = fs.readFileSync(SESSION_SECRET_PATH, 'utf8').trim();
      if (existing.length >= 32) {
        cachedSessionSecret = existing;
        return cachedSessionSecret;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(SESSION_SECRET_PATH, generated, { encoding: 'utf8', mode: 0o600 });
    cachedSessionSecret = generated;
    return cachedSessionSecret;
  } catch {
    cachedSessionSecret = crypto.randomBytes(32).toString('hex');
    return cachedSessionSecret;
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexKey] = parts;
  if (!salt || !hexKey) return false;
  try {
    const keyBuf = Buffer.from(hexKey, 'hex');
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

export interface SessionTokenPayload {
  userId: string;
  tenantId: string;
  impersonatedBy?: string;
  exp: number;
}

export function signSessionToken(
  userId: string,
  tenantId: string,
  rememberMe: boolean,
  impersonatedBy?: string
): string {
  const ttlMs = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
  const payload: SessionTokenPayload = {
    userId,
    tenantId,
    ...(impersonatedBy ? { impersonatedBy } : {}),
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', getSessionSecret())
      .update(encoded)
      .digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!parsed || typeof parsed.userId !== 'string' || typeof parsed.tenantId !== 'string') {
      return null;
    }
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function sanitizeUser(u: StoredErpUser): ErpUser {
  const { passwordHash: _ignored, ...safe } = u;
  return {
    ...safe,
    isSuperadmin: safe.role === 'superadmin',
    businessId: safe.role === 'superadmin' ? null : safe.tenantId,
  };
}

export function defaultPermissionsForRole(role: UserRole): AppPermission[] {
  switch (role) {
    case 'superadmin':
      return ['dashboard', 'users', 'settings'];
    case 'admin':
      return [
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
      ];
    case 'reservations':
      return ['dashboard', 'contacts', 'bookings', 'vouchers', 'reports', 'portal'];
    case 'accounts':
      return ['dashboard', 'contacts', 'invoices', 'reports', 'overdue', 'portal'];
    case 'driver_guide':
      return ['dashboard', 'bookings', 'reports'];
    case 'client':
      return ['portal'];
    case 'custom':
    default:
      return ['dashboard', 'bookings'];
  }
}

export function addDaysIso(baseDateStr: string, days: number): string {
  const d = baseDateStr ? new Date(baseDateStr) : new Date();
  if (Number.isNaN(d.getTime())) return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function computeEndDateForInterval(
  startDate: string,
  interval: SubscriptionPackage['interval']
): string {
  switch (interval) {
    case 'Quarterly':
      return addDaysIso(startDate, 90);
    case 'Yearly':
      return addDaysIso(startDate, 365);
    case 'Lifetime':
      return '2099-12-31';
    case 'Monthly':
    default:
      return addDaysIso(startDate, 30);
  }
}

export function evaluateTenantSubscription(
  tenant: Tenant,
  gracePeriodDays = 3
): { effectiveStatus: SubscriptionStatus; isLocked: boolean; lockReason?: string } {
  const today = new Date().toISOString().slice(0, 10);
  const grace = Math.max(0, Number(gracePeriodDays) || 0);

  if (!tenant.isActive || tenant.subscriptionStatus === 'Inactive') {
    return {
      effectiveStatus: 'Inactive',
      isLocked: true,
      lockReason: `Workspace "${tenant.name}" has been deactivated by Platform Superadmin.`,
    };
  }

  if (tenant.subscriptionStatus === 'Waiting Approval') {
    return {
      effectiveStatus: 'Waiting Approval',
      isLocked: true,
      lockReason: 'Your renewal payment is awaiting Platform Superadmin verification.',
    };
  }

  if (tenant.subscriptionStatus === 'Expired') {
    return {
      effectiveStatus: 'Expired',
      isLocked: true,
      lockReason: `Your subscription expired on ${tenant.currentPeriodEnd || 'record'}. Renew a plan to restore operations.`,
    };
  }

  if (tenant.subscriptionStatus === 'Trial') {
    if (tenant.trialEndsAt) {
      const deadlineWithGrace = addDaysIso(tenant.trialEndsAt, grace);
      if (deadlineWithGrace < today) {
        return {
          effectiveStatus: 'Expired',
          isLocked: true,
          lockReason: `Your trial ended on ${tenant.trialEndsAt} (grace period ended ${deadlineWithGrace}).`,
        };
      }
    }
    return { effectiveStatus: 'Trial', isLocked: false };
  }

  // Active status — verify expiry + grace
  if (tenant.currentPeriodEnd) {
    const deadlineWithGrace = addDaysIso(tenant.currentPeriodEnd, grace);
    if (deadlineWithGrace < today) {
      return {
        effectiveStatus: 'Expired',
        isLocked: true,
        lockReason: `Subscription ended on ${tenant.currentPeriodEnd} (grace period ended ${deadlineWithGrace}).`,
      };
    }
  }

  return { effectiveStatus: 'Active', isLocked: false };
}

export function createDefaultPackages(): Record<string, SubscriptionPackage> {
  const nowIso = new Date().toISOString();
  return {
    starter: {
      id: 'starter',
      name: 'Starter Tour Plan',
      description: 'Essential booking files, hotel vouchers, and advance invoicing for boutique safari operators.',
      price: 39,
      currency: 'USD',
      interval: 'Monthly',
      trialDays: 14,
      maxBusinessUnits: 1,
      maxUsers: 3,
      maxMonthlyDocs: 40,
      modules: {
        vouchers: true,
        advanceInvoices: true,
        statements: true,
        clientPortal: false,
        fleetDispatch: false,
        multiCurrency: false,
        automatedOverdueEmails: false,
      },
      isActive: true,
      isPopular: false,
      sortOrder: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    growth: {
      id: 'growth',
      name: 'Professional Safari ERP',
      description: 'Complete multi-currency tour ERP with Client Portal, Fleet Dispatch, Statements, and Overdue Automation.',
      price: 99,
      currency: 'USD',
      interval: 'Monthly',
      trialDays: 14,
      maxBusinessUnits: 3,
      maxUsers: 12,
      maxMonthlyDocs: 300,
      modules: {
        vouchers: true,
        advanceInvoices: true,
        statements: true,
        clientPortal: true,
        fleetDispatch: true,
        multiCurrency: true,
        automatedOverdueEmails: true,
      },
      isActive: true,
      isPopular: true,
      sortOrder: 2,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    enterprise: {
      id: 'enterprise',
      name: 'Enterprise Multi-Branch',
      description: 'Unlimited branches, unlimited staff & client seats, unlimited monthly documents, and priority settlement.',
      price: 249,
      currency: 'USD',
      interval: 'Yearly',
      trialDays: 30,
      maxBusinessUnits: 0,
      maxUsers: 0,
      maxMonthlyDocs: 0,
      modules: { ...DEFAULT_MODULES_FULL },
      isActive: true,
      isPopular: false,
      sortOrder: 3,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    kenya_local: {
      id: 'kenya_local',
      name: 'East Africa Operator KES Plan',
      description: 'Regional Kenyan Shilling quarterly billing package for domestic safaris & coastal operators.',
      price: 28500,
      currency: 'KES',
      interval: 'Quarterly',
      trialDays: 14,
      maxBusinessUnits: 2,
      maxUsers: 8,
      maxMonthlyDocs: 200,
      modules: {
        vouchers: true,
        advanceInvoices: true,
        statements: true,
        clientPortal: true,
        fleetDispatch: true,
        multiCurrency: true,
        automatedOverdueEmails: true,
      },
      isActive: true,
      isPopular: false,
      sortOrder: 4,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  };
}

export function seedSampleTenantData(
  db: ErpDatabase,
  tenant: Tenant,
  createdByUid: string,
  demoClientContactId: string,
  demoClientEmail: string,
  options: {
    clientName?: string;
    invoiceNo?: string;
    secondInvoiceNo?: string;
    voucherNo?: string;
    bookingRefNum?: string;
    guestName?: string;
  } = {}
): void {
  const tenantId = tenant.id;
  const branchCode = tenant.businessUnits[0]?.code || 'ATS';
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  const pastDue = addDaysIso(today, -6);
  const upcomingStart = addDaysIso(today, 7);
  const upcomingEnd = addDaysIso(today, 11);
  const upcomingDue = addDaysIso(today, 10);

  const clientName = options.clientName || 'African Horizons Travel Ltd.';
  const guestName = options.guestName || 'Dr. Elena Vance & Family';
  const bkNum = options.bookingRefNum || '1042';
  const bkSeq = Number(bkNum.replace(/\D/g, '') || 1);
  const inv1No =
    options.invoiceNo ||
    formatDocumentNumber({
      docType: 'invoice',
      tenant,
      branchCode,
      sequenceOverride: 2090,
    });
  const inv2No =
    options.secondInvoiceNo ||
    formatDocumentNumber({
      docType: 'invoice',
      tenant,
      branchCode,
      sequenceOverride: 2091,
    });
  const vchNo = options.voucherNo || '48675';
  const supplierLpoNo = formatDocumentNumber({
    docType: 'lpo',
    tenant,
    branchCode,
    sequenceOverride: 5000 + bkSeq,
  });
  const clientLpoNo = formatDocumentNumber({
    docType: 'lpo',
    tenant,
    branchCode,
    sequenceOverride: bkSeq,
  });

  const clientId = demoClientContactId;
  const supplierId = `sup_sarova_${tenantId}`;
  const supplier2Id = `sup_oltukai_${tenantId}`;
  const bookingId = `bk_${bkNum}_${tenantId}`;
  const inv1Id = `inv_${inv1No.toLowerCase().replace(/[^a-z0-9]/g, '')}_${tenantId}`;
  const inv2Id = `inv_${inv2No.toLowerCase().replace(/[^a-z0-9]/g, '')}_${tenantId}`;
  const voucherId = `vch_${vchNo}_${tenantId}`;
  const payId = `pay_${bkNum}_${tenantId}`;
  const expId = `exp_${bkNum}_${tenantId}`;

  db.contacts[clientId] = {
    id: clientId,
    tenantId,
    type: 'client',
    category: 'Tour Agent',
    name: clientName,
    email: demoClientEmail,
    phone: '+254 722 410 882',
    address: 'P.O. Box 44210 - 00100, Westlands, Nairobi',
    taxPin: 'P051228109M',
    currency: 'USD',
    openingBalance: 0,
    creditLimit: 25000,
    notes: 'Key inbound UK & North America safari agency partner.',
    createdBy: createdByUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.contacts[supplierId] = {
    id: supplierId,
    tenantId,
    type: 'supplier',
    category: 'Safari Camp',
    name: 'Sarova Mara Game Camp',
    email: 'reservations@sarovahotels.com',
    phone: '+254 20 2767000',
    address: 'Maasai Mara National Reserve, Sekenani Gate',
    taxPin: 'P000592114L',
    currency: 'USD',
    openingBalance: 0,
    creditLimit: 0,
    notes: 'Preferred Maasai Mara tented camp allocation.',
    supplierRates: {
      singleRate: 280,
      twinRate: 410,
      doubleRate: 410,
      tripleRate: 540,
      defaultMealPlan: 'FB',
      defaultBillingMode: 'charge_company',
      paymentTermsDays: 14,
    },
    createdBy: createdByUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.contacts[supplier2Id] = {
    id: supplier2Id,
    tenantId,
    type: 'supplier',
    category: 'Hotel / Lodge',
    name: 'Ol Tukai Lodge Amboseli',
    email: 'bookings@oltukailodge.com',
    phone: '+254 20 2248100',
    address: 'Amboseli National Park, Kajiado',
    taxPin: 'P000419201Q',
    currency: 'USD',
    openingBalance: 0,
    creditLimit: 0,
    notes: 'Mt. Kilimanjaro view chalets.',
    supplierRates: {
      singleRate: 240,
      twinRate: 360,
      doubleRate: 360,
      tripleRate: 480,
      defaultMealPlan: 'FB',
      defaultBillingMode: 'charge_company',
      paymentTermsDays: 14,
    },
    createdBy: createdByUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.bookings[bookingId] = {
    id: bookingId,
    tenantId,
    branchCode,
    bookingRef: `${branchCode}-BK-${bkNum}`,
    clientId,
    clientName,
    clientEmail: demoClientEmail,
    favourOf: guestName,
    adults: 4,
    children: 0,
    startDate: upcomingStart,
    endDate: upcomingEnd,
    balanceDueDate: upcomingDue,
    status: 'Confirmed',
    notes: '4x4 Extended Landcruiser with pop-up roof; Wilson-Mara return flight option.',
    dispatch: {
      driverName: 'Samuel Karanja',
      driverPhone: '+254 720 881 402',
      vehicleReg: 'KDK 412M',
      vehicleType: '4x4 Safari Landcruiser',
      pickupTime: '07:30 EAT',
      dropoffTime: '17:00 EAT',
      pickupLocation: 'JKIA / Nairobi Hotel',
      dispatchStatus: 'Assigned',
    },
    createdBy: createdByUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.invoices[inv1Id] = {
    id: inv1Id,
    tenantId,
    branchCode,
    invoiceType: 'Advance',
    bookingId,
    clientId,
    agencySnapshot: {
      name: tenant.name,
      legalName: tenant.legalName,
      address: tenant.poBoxAddress,
      phone: tenant.phone,
      email: tenant.email,
    },
    invoiceNo: inv1No,
    issueDate: addDaysIso(today, -20),
    dueDate: pastDue,
    lpoNo: clientLpoNo,
    customerName: clientName,
    customerEmail: demoClientEmail,
    customerAddress: 'P.O. Box 44210 - 00100, Westlands, Nairobi',
    serviceRenderedSummary:
      '4-Night Maasai Mara & Amboseli Safari Package (Sarova Mara Game Camp + 4x4 Landcruiser)',
    lineItems: [
      { description: 'Sarova Mara Game Camp (2 Twin Tents, Full Board x 4 Nights)', qty: 4, rate: 820, amount: 3280 },
      { description: 'Private 4x4 Safari Landcruiser & Driver-Guide (5 Days)', qty: 5, rate: 260, amount: 1300 },
      { description: 'Maasai Mara Park Conservation Fees (4 Pax)', qty: 4, rate: 200, amount: 800 },
    ],
    totalDue: 5380,
    paidAmount: 2000,
    currency: 'USD',
    fxRateToBase: 1,
    version: 1,
    status: 'overdue',
    portalToken: `ptk_${inv1No}_${tenantId}`,
    lastReminderSentAt: '',
    reminderCount: 0,
    createdBy: createdByUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.payments[payId] = {
    id: payId,
    tenantId,
    invoiceId: inv1Id,
    invoiceNo: inv1No,
    customerEmail: demoClientEmail,
    customerName: clientName,
    amount: 2000,
    currency: 'USD',
    fxRateToBase: 1,
    paymentDate: addDaysIso(today, -15),
    receiptNo: `RCT-${bkNum}A`,
    reconciled: true,
    method: 'bank_transfer',
    reference: `EFT-KCB-${bkNum}A`,
    status: 'completed',
    paidByUid: createdByUid,
    createdAt: nowIso,
  };

  db.invoices[inv2Id] = {
    id: inv2Id,
    tenantId,
    branchCode,
    invoiceType: 'Tax Invoice',
    bookingId: '',
    clientId,
    agencySnapshot: {
      name: tenant.name,
      legalName: tenant.legalName,
      address: tenant.poBoxAddress,
      phone: tenant.phone,
      email: tenant.email,
    },
    invoiceNo: inv2No,
    issueDate: today,
    dueDate: upcomingDue,
    lpoNo: `${clientLpoNo}-B`,
    customerName: clientName,
    customerEmail: demoClientEmail,
    customerAddress: 'P.O. Box 44210 - 00100, Westlands, Nairobi',
    serviceRenderedSummary: 'JKIA Airport VIP Transfers & Nairobi Giraffe Centre Excursion',
    lineItems: [
      { description: 'Private Airport Transfer & Nairobi Excursion (4 Pax)', qty: 1, rate: 640, amount: 640 },
    ],
    totalDue: 640,
    paidAmount: 640,
    currency: 'USD',
    fxRateToBase: 1,
    version: 1,
    status: 'paid',
    portalToken: `ptk_${inv2No}_${tenantId}`,
    lastReminderSentAt: '',
    reminderCount: 0,
    createdBy: createdByUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.vouchers[voucherId] = {
    id: voucherId,
    tenantId,
    branchCode,
    bookingId,
    supplierId,
    voucherNo: vchNo,
    toRecipient: 'Sarova Mara Game Camp\nMaasai Mara National Reserve',
    unit: branchCode,
    ats: `${branchCode}-BK-${bkNum}`,
    favourOf: guestName,
    datesLabel: '4 Nights',
    actionType: 'RESERVE',
    dateRequiredIn: upcomingStart,
    dateRequiredOut: upcomingEnd,
    nights: 4,
    amendedFromIn: '',
    amendedFromOut: '',
    twinWb: '2',
    singleWb: '',
    doubleWb: '',
    tripleWb: '',
    amendedTwinWb: '',
    amendedSingleWb: '',
    amendedDoubleWb: '',
    amendedTripleWb: '',
    chargeAloha: true,
    extrasDirectCash: true,
    mealPlan: 'FB',
    specialRequirementsFlag: true,
    specialRequirements:
      'Request adjacent luxury tents near main lounge.\n1 guest vegetarian; early game drive breakfast boxes on Day 3.',
    requestStatus: 'CONFIRMED',
    confirmationRef: `SRV-${vchNo}K`,
    followUpDate: '',
    supplierCost: 3280,
    supplierCurrency: 'USD',
    supplierPaidAmount: 0,
    fxRateToBase: 1,
    version: 1,
    signedBy: 'Reservations Desk',
    company: tenant.name,
    confirmationDate: today,
    copyEdition: 'WHITE',
    linkedInvoiceId: inv1Id,
    createdBy: createdByUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.tripExpenses[expId] = {
    id: expId,
    tenantId,
    bookingId,
    bookingRef: `${branchCode}-BK-${bkNum}`,
    supplierId: '',
    supplierName: 'Narok County Park Gate',
    voucherId: '',
    category: 'Park Fees',
    description: 'Maasai Mara Conservation Park Fees (4 Pax)',
    currency: 'USD',
    amount: 800,
    fxRateToBase: 1,
    expenseDate: today,
    paymentStatus: 'unpaid',
    reference: `KWS-MARA-${bkNum}`,
    createdBy: createdByUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const lpoSupplierId = `lpo_sup_${bkNum}_${tenantId}`;
  const lpoClientId = `lpo_cli_${bkNum}_${tenantId}`;
  db.lpos[lpoSupplierId] = {
    id: lpoSupplierId,
    tenantId,
    branchCode,
    lpoNo: supplierLpoNo,
    category: 'supplier_po',
    status: 'Issued',
    bookingId,
    bookingRef: `${branchCode}-BK-${bkNum}`,
    contactId: supplierId,
    contactName: 'Sarova Mara Game Camp',
    contactEmail: 'reservations@sarovahotels.com',
    contactPhone: '+254 20 2767000',
    contactAddress: 'Maasai Mara National Reserve, Sekenani Gate',
    issueDate: addDaysIso(today, -12),
    requiredDate: upcomingStart,
    validUntil: upcomingEnd,
    paymentTerms: '14 Days from Check-In / Invoice Presentation',
    currency: 'USD',
    fxRateToBase: 1,
    lineItems: [
      {
        description: `2 Twin Luxury Tents — Full Board (${guestName})`,
        serviceDates: `${upcomingStart} to ${upcomingEnd}`,
        qty: 4,
        unitPrice: 820,
        taxRate: 0,
        amount: 3280,
      },
    ],
    subtotal: 3280,
    taxTotal: 0,
    totalAmount: 3280,
    notes: 'Issue official hotel voucher upon final rooming list confirmation.',
    termsAndConditions: '1. Quote LPO number on all supplier invoices.\n2. Extras payable direct by guests unless specified.',
    authorizedBy: 'Reservations & Procurement Desk',
    linkedVoucherId: voucherId,
    linkedInvoiceId: inv1Id,
    createdBy: createdByUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  db.lpos[lpoClientId] = {
    id: lpoClientId,
    tenantId,
    branchCode,
    lpoNo: clientLpoNo,
    category: 'client_lpo',
    status: 'Fulfilled',
    bookingId,
    bookingRef: `${branchCode}-BK-${bkNum}`,
    contactId: clientId,
    contactName: clientName,
    contactEmail: demoClientEmail,
    contactPhone: '+254 722 410 882',
    contactAddress: 'P.O. Box 44210 - 00100, Westlands, Nairobi',
    issueDate: addDaysIso(today, -20),
    requiredDate: upcomingStart,
    validUntil: upcomingDue,
    paymentTerms: '50% Advance Deposit, Balance 7 Days Prior',
    currency: 'USD',
    fxRateToBase: 1,
    lineItems: [
      {
        description: 'Sarova Mara Game Camp (2 Twin Tents, Full Board x 4 Nights)',
        serviceDates: `${upcomingStart} to ${upcomingEnd}`,
        qty: 4,
        unitPrice: 820,
        taxRate: 0,
        amount: 3280,
      },
      {
        description: 'Private 4x4 Safari Landcruiser & Driver-Guide (5 Days)',
        serviceDates: `${upcomingStart} to ${upcomingEnd}`,
        qty: 5,
        unitPrice: 260,
        taxRate: 0,
        amount: 1300,
      },
      {
        description: 'Maasai Mara Park Conservation Fees (4 Pax)',
        serviceDates: upcomingStart,
        qty: 4,
        unitPrice: 200,
        taxRate: 0,
        amount: 800,
      },
    ],
    subtotal: 5380,
    taxTotal: 0,
    totalAmount: 5380,
    notes: 'Corporate / Partner agency LPO authorizing advance safari billing.',
    termsAndConditions: 'Billed against Advance Invoice & attached confirmation voucher.',
    authorizedBy: 'Partner Procurement Office',
    linkedInvoiceId: inv1Id,
    createdBy: createdByUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

function createInitialDatabase(): ErpDatabase {
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);
  const packages = createDefaultPackages();
  const defaultPassHash = hashPassword('123456');

  // Tenant 1: Aloha Tours & Safaris Ltd. (Strictly a regular subscribed tenant business)
  const alohaId = 'aloha_ats';
  const alohaAdminId = 'usr_admin_aloha';
  const alohaResId = 'usr_reservations_aloha';
  const alohaAccId = 'usr_accounts_aloha';
  const alohaClientId = 'usr_client_demo_aloha';
  const alohaClientContactId = `cli_horizons_${alohaId}`;
  const alohaClientEmail = 'bookings@africanhorizons.co.ke';

  const alohaTenant: Tenant = {
    id: alohaId,
    name: 'Aloha Tours & Safaris Ltd.',
    legalName: 'Aloha Tours & Safaris Ltd.',
    poBoxAddress: 'P.O. Box 10248 - 00100, Nairobi, KENYA.',
    voucherAddress: 'P.O. Box 10248 Code 00100 GPO Nairobi',
    phone: '020 4408283 / 020 2716992',
    email: 'Info@alohasafaris.com',
    taxPin: 'P051398421K',
    defaultClause: 'ALL EXTRAS TO BE PAID DIRECT IN CASH BY CLIENT(S)',
    businessUnits: [
      { code: 'ATS', name: 'Nairobi HQ', city: 'Nairobi', invoicePrefix: 'INV-', voucherPrefix: 'VCH-' },
      { code: 'MBA', name: 'Mombasa Coastal Desk', city: 'Mombasa', invoicePrefix: 'MBA-INV-', voucherPrefix: 'MBA-VCH-' },
    ],
    currency: 'USD',
    isActive: true,
    packageId: 'growth',
    packageName: packages.growth.name,
    plan: 'growth',
    subscriptionStatus: 'Active',
    billingCycle: 'monthly',
    maxBusinessUnits: packages.growth.maxBusinessUnits,
    maxUsers: packages.growth.maxUsers,
    monthlyDocLimit: packages.growth.maxMonthlyDocs,
    enabledModules: { ...packages.growth.modules },
    trialEndsAt: addDaysIso(today, -15),
    currentPeriodEnd: addDaysIso(today, 25),
    ownerUid: alohaAdminId,
    ownerEmail: 'admin@alohasafaris.com',
    createdAt: addDaysIso(today, -45) + 'T08:00:00.000Z',
    updatedAt: nowIso,
  };

  // Tenant 2: Savannah Trails & Expeditions Ltd. (Active Starter Tour Plan tenant)
  const savannahId = 'savannah_trails';
  const savannahAdminId = 'usr_admin_savannah';
  const savannahResId = 'usr_res_savannah';
  const savannahClientContactId = `cli_wild_${savannahId}`;

  const savannahTenant: Tenant = {
    id: savannahId,
    name: 'Savannah Trails & Expeditions Ltd.',
    legalName: 'Savannah Trails & Expeditions Ltd.',
    poBoxAddress: 'P.O. Box 67120 - 00200, Westlands, Nairobi',
    voucherAddress: 'P.O. Box 67120 - 00200 Nairobi',
    phone: '+254 711 290 440',
    email: 'reservations@savannahtrails.co.ke',
    taxPin: 'P051908332W',
    defaultClause: 'ALL EXTRAS TO BE PAID DIRECT IN CASH BY CLIENT(S)',
    businessUnits: [
      { code: 'NBO', name: 'Westlands HQ', city: 'Nairobi', invoicePrefix: 'ST-INV-', voucherPrefix: 'ST-VCH-' },
    ],
    currency: 'KES',
    isActive: true,
    packageId: 'starter',
    packageName: packages.starter.name,
    plan: 'starter',
    subscriptionStatus: 'Active',
    billingCycle: 'monthly',
    maxBusinessUnits: packages.starter.maxBusinessUnits,
    maxUsers: packages.starter.maxUsers,
    monthlyDocLimit: packages.starter.maxMonthlyDocs,
    enabledModules: { ...packages.starter.modules },
    trialEndsAt: addDaysIso(today, -5),
    currentPeriodEnd: addDaysIso(today, 19),
    ownerUid: savannahAdminId,
    ownerEmail: 'director@savannahtrails.co.ke',
    createdAt: addDaysIso(today, -20) + 'T09:00:00.000Z',
    updatedAt: nowIso,
  };

  // Tenant 3: Kilimanjaro Peaks Adventures (Expired Starter Plan — tests immediate lockout & renewal flow)
  const kiliId = 'kili_peaks';
  const kiliAdminId = 'usr_admin_kili';
  const kiliClientContactId = `cli_nordic_${kiliId}`;

  const kiliTenant: Tenant = {
    id: kiliId,
    name: 'Kilimanjaro Peaks Adventures',
    legalName: 'Kilimanjaro Peaks Adventures Ltd.',
    poBoxAddress: 'P.O. Box 1840, Arusha, Tanzania',
    voucherAddress: 'P.O. Box 1840 Arusha',
    phone: '+255 754 881 200',
    email: 'ops@kilipeaks.co.tz',
    taxPin: 'TIN-104-882-901',
    defaultClause: 'ALL EXTRAS TO BE PAID DIRECT BY GUEST(S)',
    businessUnits: [
      { code: 'JRO', name: 'Arusha Desk', city: 'Arusha', invoicePrefix: 'KP-INV-', voucherPrefix: 'KP-VCH-' },
    ],
    currency: 'USD',
    isActive: true,
    packageId: 'starter',
    packageName: packages.starter.name,
    plan: 'starter',
    subscriptionStatus: 'Expired',
    billingCycle: 'monthly',
    maxBusinessUnits: packages.starter.maxBusinessUnits,
    maxUsers: packages.starter.maxUsers,
    monthlyDocLimit: packages.starter.maxMonthlyDocs,
    enabledModules: { ...packages.starter.modules },
    trialEndsAt: addDaysIso(today, -25),
    currentPeriodEnd: addDaysIso(today, -10),
    ownerUid: kiliAdminId,
    ownerEmail: 'admin@kilipeaks.co.tz',
    createdAt: addDaysIso(today, -40) + 'T10:00:00.000Z',
    updatedAt: nowIso,
  };

  const monthPrev1 = addDaysIso(today, -35);
  const monthPrev2 = addDaysIso(today, -65);

  const db: ErpDatabase = {
    platformSettings: { ...DEFAULT_PLATFORM_SETTINGS },
    packages,
    tenants: {
      [alohaId]: alohaTenant,
      [savannahId]: savannahTenant,
      [kiliId]: kiliTenant,
    },
    users: {
      [SUPERADMIN_USER_ID]: {
        id: SUPERADMIN_USER_ID,
        tenantId: PLATFORM_TENANT_ID,
        businessId: null,
        isSuperadmin: true,
        prefix: '',
        firstName: 'Platform',
        lastName: 'Superadmin',
        displayName: 'Platform Superadmin',
        email: 'superadmin@safariledger.io',
        username: 'superadmin',
        passwordHash: defaultPassHash,
        role: 'superadmin',
        permissions: defaultPermissionsForRole('superadmin'),
        allowedUnitCodes: ['ALL'],
        defaultUnitCode: 'ALL',
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      [alohaAdminId]: {
        id: alohaAdminId,
        tenantId: alohaId,
        businessId: alohaId,
        isSuperadmin: false,
        prefix: 'Mr.',
        firstName: 'Aloha',
        lastName: 'Director',
        displayName: 'Mr. Aloha Director',
        email: 'admin@alohasafaris.com',
        username: 'aloha_admin',
        passwordHash: defaultPassHash,
        role: 'admin',
        permissions: defaultPermissionsForRole('admin'),
        allowedUnitCodes: ['ALL'],
        defaultUnitCode: 'ATS',
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      [alohaResId]: {
        id: alohaResId,
        tenantId: alohaId,
        businessId: alohaId,
        isSuperadmin: false,
        prefix: 'Ms.',
        firstName: 'Grace',
        lastName: 'Wanjiku',
        displayName: 'Ms. Grace Wanjiku',
        email: 'reservations@alohasafaris.com',
        username: 'reservations',
        passwordHash: defaultPassHash,
        role: 'reservations',
        permissions: defaultPermissionsForRole('reservations'),
        allowedUnitCodes: ['ATS', 'MBA'],
        defaultUnitCode: 'ATS',
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      [alohaAccId]: {
        id: alohaAccId,
        tenantId: alohaId,
        businessId: alohaId,
        isSuperadmin: false,
        prefix: 'Mr.',
        firstName: 'David',
        lastName: 'Omondi',
        displayName: 'Mr. David Omondi',
        email: 'accounts@alohasafaris.com',
        username: 'accounts',
        passwordHash: defaultPassHash,
        role: 'accounts',
        permissions: defaultPermissionsForRole('accounts'),
        allowedUnitCodes: ['ATS'],
        defaultUnitCode: 'ATS',
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      [alohaClientId]: {
        id: alohaClientId,
        tenantId: alohaId,
        businessId: alohaId,
        isSuperadmin: false,
        prefix: 'Ms.',
        firstName: 'African Horizons',
        lastName: 'Partner Desk',
        displayName: 'African Horizons Travel Ltd.',
        email: alohaClientEmail,
        username: 'client_demo',
        passwordHash: defaultPassHash,
        role: 'client',
        permissions: defaultPermissionsForRole('client'),
        allowedUnitCodes: ['ATS'],
        defaultUnitCode: 'ATS',
        isActive: true,
        contactId: alohaClientContactId,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      [savannahAdminId]: {
        id: savannahAdminId,
        tenantId: savannahId,
        businessId: savannahId,
        isSuperadmin: false,
        prefix: 'Ms.',
        firstName: 'Amina',
        lastName: 'Hassan',
        displayName: 'Ms. Amina Hassan',
        email: 'director@savannahtrails.co.ke',
        username: 'savannah_admin',
        passwordHash: defaultPassHash,
        role: 'admin',
        permissions: defaultPermissionsForRole('admin'),
        allowedUnitCodes: ['ALL'],
        defaultUnitCode: 'NBO',
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      [savannahResId]: {
        id: savannahResId,
        tenantId: savannahId,
        businessId: savannahId,
        isSuperadmin: false,
        prefix: 'Mr.',
        firstName: 'Peter',
        lastName: 'Mwangi',
        displayName: 'Mr. Peter Mwangi',
        email: 'ops@savannahtrails.co.ke',
        username: 'savannah_res',
        passwordHash: defaultPassHash,
        role: 'reservations',
        permissions: defaultPermissionsForRole('reservations'),
        allowedUnitCodes: ['NBO'],
        defaultUnitCode: 'NBO',
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      [kiliAdminId]: {
        id: kiliAdminId,
        tenantId: kiliId,
        businessId: kiliId,
        isSuperadmin: false,
        prefix: 'Mr.',
        firstName: 'Joseph',
        lastName: 'Moshi',
        displayName: 'Mr. Joseph Moshi',
        email: 'admin@kilipeaks.co.tz',
        username: 'kili_admin',
        passwordHash: defaultPassHash,
        role: 'admin',
        permissions: defaultPermissionsForRole('admin'),
        allowedUnitCodes: ['ALL'],
        defaultUnitCode: 'JRO',
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    },
    contacts: {},
    bookings: {},
    bookingRequests: {},
    lpos: {},
    vouchers: {},
    invoices: {},
    payments: {},
    tripExpenses: {},
    adjustments: {},
    emailLogs: {},
    subscriptionTransactions: {
      sub_tx_1: {
        id: 'sub_tx_1',
        tenantId: alohaId,
        businessName: alohaTenant.name,
        packageId: 'growth',
        packageName: packages.growth.name,
        status: 'Approved',
        startDate: monthPrev2,
        trialEndDate: monthPrev2,
        endDate: monthPrev1,
        paidVia: 'Bank Transfer',
        paymentTransactionRef: 'EFT-ALH-9041',
        amountPaid: 99,
        currency: 'USD',
        createdBy: 'Platform Superadmin',
        createdAt: `${monthPrev2}T10:00:00.000Z`,
        updatedAt: `${monthPrev2}T10:00:00.000Z`,
      },
      sub_tx_2: {
        id: 'sub_tx_2',
        tenantId: alohaId,
        businessName: alohaTenant.name,
        packageId: 'growth',
        packageName: packages.growth.name,
        status: 'Approved',
        startDate: addDaysIso(today, -5),
        trialEndDate: addDaysIso(today, -5),
        endDate: addDaysIso(today, 25),
        paidVia: 'Card',
        paymentTransactionRef: 'CARD-4242-ALH9',
        amountPaid: 99,
        currency: 'USD',
        createdBy: 'Mr. Aloha Director',
        createdAt: `${addDaysIso(today, -5)}T12:15:00.000Z`,
        updatedAt: `${addDaysIso(today, -5)}T12:15:00.000Z`,
      },
      sub_tx_3: {
        id: 'sub_tx_3',
        tenantId: savannahId,
        businessName: savannahTenant.name,
        packageId: 'kenya_local',
        packageName: packages.kenya_local.name,
        status: 'Approved',
        startDate: addDaysIso(today, -11),
        trialEndDate: addDaysIso(today, -11),
        endDate: addDaysIso(today, 19),
        paidVia: 'M-Pesa',
        paymentTransactionRef: 'MPESA-SLQ892K01',
        amountPaid: 28500,
        currency: 'KES',
        createdBy: 'Ms. Amina Hassan',
        createdAt: `${addDaysIso(today, -11)}T14:30:00.000Z`,
        updatedAt: `${addDaysIso(today, -11)}T14:30:00.000Z`,
      },
      sub_tx_4: {
        id: 'sub_tx_4',
        tenantId: kiliId,
        businessName: kiliTenant.name,
        packageId: 'starter',
        packageName: packages.starter.name,
        status: 'Waiting',
        startDate: today,
        trialEndDate: today,
        endDate: addDaysIso(today, 30),
        paidVia: 'M-Pesa',
        paymentTransactionRef: 'MPESA-KILI-7721X',
        amountPaid: 39,
        currency: 'USD',
        notes: 'Submitted M-Pesa renewal confirmation for Starter Tour Plan',
        createdBy: 'Mr. Joseph Moshi',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    },
    subscriptionInvoices: {},
  };

  // Seed Aloha Tours & Safaris Ltd. operational records (Invoice #2090, Voucher #48675, Booking #1042)
  seedSampleTenantData(db, alohaTenant, alohaAdminId, alohaClientContactId, alohaClientEmail);

  // Seed Savannah Trails sample operational records
  seedSampleTenantData(db, savannahTenant, savannahAdminId, savannahClientContactId, 'groups@wildfrontiers.co.uk', {
    clientName: 'Wild Frontiers Safari Club',
    bookingRefNum: '301',
    invoiceNo: 'ST-INV-3010',
    secondInvoiceNo: 'ST-INV-3011',
    voucherNo: '51200',
    guestName: 'Ms. Claire Beaumont Party',
  });

  // Seed Kilimanjaro Peaks sample operational records
  seedSampleTenantData(db, kiliTenant, kiliAdminId, kiliClientContactId, 'nordic@alpine-expeditions.no', {
    clientName: 'Nordic Alpine Expeditions',
    bookingRefNum: '101',
    invoiceNo: 'KP-INV-1010',
    secondInvoiceNo: 'KP-INV-1011',
    voucherNo: '60110',
    guestName: 'Mr. Henrik Lindqvist x 2',
  });

  return db;
}

function ensurePlatformDefaults(db: ErpDatabase): boolean {
  let changed = false;

  if (!db.platformSettings) {
    db.platformSettings = { ...DEFAULT_PLATFORM_SETTINGS };
    changed = true;
  } else if (db.platformSettings.appName === 'SafariLedger SaaS ERP') {
    db.platformSettings.appName = DEFAULT_PLATFORM_SETTINGS.appName;
    if (db.platformSettings.supportEmail === 'billing@safariledger.io') {
      db.platformSettings.supportEmail = DEFAULT_PLATFORM_SETTINGS.supportEmail;
    }
    changed = true;
  }
  if (!db.packages || Object.keys(db.packages).length === 0) {
    db.packages = createDefaultPackages();
    changed = true;
  }
  if (!db.subscriptionTransactions) {
    db.subscriptionTransactions = {};
    changed = true;
  }
  if (!db.subscriptionInvoices) {
    db.subscriptionInvoices = {};
    changed = true;
  }
  if (!db.lpos) {
    db.lpos = {};
    changed = true;
  }

  // Ensure every tenant has normalized fields for packages, quotas, modules, and active flag
  for (const t of Object.values(db.tenants)) {
    if (typeof t.isActive !== 'boolean') {
      t.isActive = true;
      changed = true;
    }
    if (!t.packageId) {
      t.packageId = t.plan || 'growth';
      changed = true;
    }
    const pkg = db.packages[t.packageId] || db.packages.growth;
    if (!t.packageName && pkg) {
      t.packageName = pkg.name;
      changed = true;
    }
    if (!t.enabledModules && pkg) {
      t.enabledModules = { ...pkg.modules };
      changed = true;
    }
    if (typeof t.maxBusinessUnits !== 'number') {
      t.maxBusinessUnits = pkg?.maxBusinessUnits ?? 3;
      changed = true;
    }
    if (typeof t.maxUsers !== 'number') {
      t.maxUsers = pkg?.maxUsers ?? 12;
      changed = true;
    }
    if (!t.documentNumbering) {
      t.documentNumbering = getEffectiveDocumentNumbering(t);
      changed = true;
    }
    // Normalize legacy lowercase statuses if present from earlier store versions
    const rawStatus = String(t.subscriptionStatus);
    if (rawStatus === 'active') {
      t.subscriptionStatus = 'Active';
      changed = true;
    } else if (rawStatus === 'trialing') {
      t.subscriptionStatus = 'Trial';
      changed = true;
    } else if (rawStatus === 'past_due') {
      t.subscriptionStatus = 'Expired';
      changed = true;
    } else if (rawStatus === 'cancelled') {
      t.subscriptionStatus = 'Inactive';
      t.isActive = false;
      changed = true;
    }
  }

  const hasSuperadmin = Object.values(db.users).some((u) => u.role === 'superadmin');
  if (!hasSuperadmin) {
    const nowIso = new Date().toISOString();
    db.users[SUPERADMIN_USER_ID] = {
      id: SUPERADMIN_USER_ID,
      tenantId: PLATFORM_TENANT_ID,
      businessId: null,
      isSuperadmin: true,
      prefix: '',
      firstName: 'Platform',
      lastName: 'Superadmin',
      displayName: 'Platform Superadmin',
      email: 'superadmin@safariledger.io',
      username: 'superadmin',
      passwordHash: hashPassword('123456'),
      role: 'superadmin',
      permissions: defaultPermissionsForRole('superadmin'),
      allowedUnitCodes: ['ALL'],
      defaultUnitCode: 'ALL',
      isActive: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    changed = true;
  }

  return changed;
}

let cachedDb: ErpDatabase | null = null;

export function getDb(): ErpDatabase {
  if (cachedDb) return cachedDb;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as ErpDatabase;
      if (parsed && parsed.tenants && parsed.users) {
        if (ensurePlatformDefaults(parsed)) {
          saveDb(parsed);
        } else {
          cachedDb = parsed;
        }
        return parsed;
      }
    }
  } catch (err) {
    console.warn('Initializing fresh ERP data store:', err);
  }
  const initial = createInitialDatabase();
  ensurePlatformDefaults(initial);
  saveDb(initial);
  return initial;
}

export function saveDb(db: ErpDatabase): void {
  cachedDb = db;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(TEMP_PATH, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(TEMP_PATH, STORE_PATH);
}
