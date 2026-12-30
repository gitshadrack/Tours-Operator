import {
  DEFAULT_PACKAGE_MODULES,
  DEFAULT_ROLE_PERMISSIONS,
  generateSafeId,
  type AuditLogEntry,
  type Booking,
  type BookingRequest,
  type Contact,
  type EmailLog,
  type ErpUser,
  type Invoice,
  type LedgerAdjustment,
  type LocalPurchaseOrder,
  type Payment,
  type PlatformSettings,
  type SubscriptionPackage,
  type SubscriptionTransaction,
  type Tenant,
  type TripExpense,
  type Voucher,
} from '../types';
import type { AuthResponse, BootstrapResponse, CreateUserPayload, UpdateUserPayload } from './client';
import { normalizeAppearance } from '../utils/theme';

const DEMO_MODE_KEY = 'tour_erp_demo_mode_active';
export const DEMO_TENANT_ID = 'demo_safari';
export const DEMO_USER_ID = 'demo_user_admin';

interface DemoStore {
  tenant: Tenant;
  user: ErpUser;
  platformSettings: PlatformSettings;
  availablePackages: SubscriptionPackage[];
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
  auditLogs: AuditLogEntry[];
}

function isoOffsetDays(daysFromToday: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  return d.toISOString().slice(0, 10);
}

function buildInitialDemoStore(): DemoStore {
  const today = isoOffsetDays(0);
  const plus180 = isoOffsetDays(180);

  const tenant: Tenant = {
    id: DEMO_TENANT_ID,
    name: 'Savannah Horizon Safaris (Demo)',
    legalName: 'Savannah Horizon Safaris Ltd. — Sandbox',
    logoUrl: '',
    poBoxAddress: 'P.O. Box 40120 - 00100, Nairobi, Kenya',
    voucherAddress: 'P.O. Box 40120 - 00100, Westlands, Nairobi',
    phone: '+254 700 123 456',
    email: 'demo@example.invalid',
    taxPin: 'P051DEMO999X',
    defaultClause:
      'Please confirm reservation and invoice Savannah Horizon Safaris. All personal extras payable directly by guest.',
    businessUnits: [
      { code: 'NBO', name: 'Nairobi HQ', city: 'Nairobi', invoicePrefix: 'INV', voucherPrefix: 'VCH' },
      { code: 'MBA', name: 'Mombasa Coast Desk', city: 'Mombasa', invoicePrefix: 'MBA-INV', voucherPrefix: 'MBA-VCH' },
    ],
    currency: 'USD',
    isActive: true,
    packageId: 'growth',
    packageName: 'Growth Multi-Desk',
    plan: 'growth',
    subscriptionStatus: 'Active',
    billingCycle: 'annual',
    maxBusinessUnits: 0,
    maxUsers: 0,
    monthlyDocLimit: 0,
    enabledModules: { ...DEFAULT_PACKAGE_MODULES },
    trialEndsAt: '',
    currentPeriodEnd: plus180,
    ownerUid: DEMO_USER_ID,
    ownerEmail: 'demo@example.invalid',
  };

  const user: ErpUser = {
    id: DEMO_USER_ID,
    tenantId: DEMO_TENANT_ID,
    isSuperadmin: false,
    prefix: 'Ms.',
    firstName: 'Amani',
    lastName: 'Kariuki',
    displayName: 'Amani Kariuki (Demo)',
    email: 'demo@example.invalid',
    username: 'demo_manager',
    role: 'admin',
    permissions: DEFAULT_ROLE_PERMISSIONS.admin,
    allowedUnitCodes: ['ALL'],
    defaultUnitCode: 'NBO',
    isActive: true,
    lastLoginAt: new Date().toISOString(),
  };

  const users: ErpUser[] = [
    user,
    {
      id: 'demo_user_res',
      tenantId: DEMO_TENANT_ID,
      prefix: 'Mr.',
      firstName: 'David',
      lastName: 'Omondi',
      displayName: 'David Omondi',
      email: 'reservations@example.invalid',
      username: 'david_res',
      role: 'reservations',
      permissions: DEFAULT_ROLE_PERMISSIONS.reservations,
      allowedUnitCodes: ['NBO', 'MBA'],
      defaultUnitCode: 'NBO',
      isActive: true,
      lastLoginAt: isoOffsetDays(-1),
    },
    {
      id: 'demo_user_acc',
      tenantId: DEMO_TENANT_ID,
      prefix: 'Mrs.',
      firstName: 'Grace',
      lastName: 'Mwangi',
      displayName: 'Grace Mwangi',
      email: 'accounts@example.invalid',
      username: 'grace_acc',
      role: 'accounts',
      permissions: DEFAULT_ROLE_PERMISSIONS.accounts,
      allowedUnitCodes: ['ALL'],
      defaultUnitCode: 'NBO',
      isActive: true,
      lastLoginAt: isoOffsetDays(-2),
    },
  ];

  const agencySnapshot = {
    name: tenant.name,
    legalName: tenant.legalName,
    address: tenant.poBoxAddress,
    phone: tenant.phone,
    email: tenant.email,
    logoUrl: '',
  };

  const contacts: Contact[] = [
    {
      id: 'demo_c_1',
      tenantId: DEMO_TENANT_ID,
      type: 'client',
      category: 'Corporate',
      name: 'Meridian Global Events',
      email: 'travel@meridian.example.invalid',
      phone: '+44 20 7946 0100',
      address: '24 Bishopsgate, London EC2N 4BQ',
      taxPin: 'VAT-GB-102938',
      currency: 'USD',
      openingBalance: 0,
      creditLimit: 25000,
      notes: 'Annual executive safari retreat partner.',
      createdBy: DEMO_USER_ID,
    },
    {
      id: 'demo_c_2',
      tenantId: DEMO_TENANT_ID,
      type: 'client',
      category: 'Travel Agent',
      name: 'Nordic Trails GmbH',
      email: 'bookings@nordictrails.example.invalid',
      phone: '+49 30 5557 1212',
      address: 'Friedrichstrasse 114A, Berlin',
      taxPin: 'DE-88392011',
      currency: 'USD',
      openingBalance: 0,
      creditLimit: 40000,
      notes: 'Net-14 settlement for confirmed group departures.',
      createdBy: DEMO_USER_ID,
    },
    {
      id: 'demo_c_3',
      tenantId: DEMO_TENANT_ID,
      type: 'client',
      category: 'FIT Guest',
      name: 'Dr. Claire & Mark Bennett',
      email: 'bennett@example.invalid',
      phone: '+1 415 555 0198',
      address: 'San Francisco, CA',
      taxPin: '',
      currency: 'USD',
      openingBalance: 0,
      creditLimit: 10000,
      notes: 'Honeymoon coastal + Mara itinerary.',
      createdBy: DEMO_USER_ID,
    },
    {
      id: 'demo_s_1',
      tenantId: DEMO_TENANT_ID,
      type: 'supplier',
      category: 'Lodge / Camp',
      name: 'Mara River Plains Camp',
      email: 'res@maraplains.example.invalid',
      phone: '+254 711 222 333',
      address: 'Maasai Mara National Reserve, Kenya',
      taxPin: 'P051MARA001A',
      currency: 'USD',
      openingBalance: 0,
      creditLimit: 0,
      notes: 'Contracted full-board green & peak season rates.',
      supplierRates: {
        singleRate: 280,
        twinRate: 220,
        doubleRate: 440,
        tripleRate: 590,
        defaultMealPlan: 'FB',
        defaultBillingMode: 'charge_company',
        paymentTermsDays: 14,
      },
      createdBy: DEMO_USER_ID,
    },
    {
      id: 'demo_s_2',
      tenantId: DEMO_TENANT_ID,
      type: 'supplier',
      category: 'Hotel / Resort',
      name: 'Diani Coral Sands Resort',
      email: 'reservations@coralsands.example.invalid',
      phone: '+254 722 444 555',
      address: 'Diani Beach Road, Ukunda, Kenya',
      taxPin: 'P051DIANI002B',
      currency: 'USD',
      openingBalance: 0,
      creditLimit: 0,
      notes: 'Beachfront deluxe suites, HB contracted.',
      supplierRates: {
        singleRate: 190,
        twinRate: 160,
        doubleRate: 300,
        tripleRate: 420,
        defaultMealPlan: 'HB',
        defaultBillingMode: 'charge_company',
        paymentTermsDays: 7,
      },
      createdBy: DEMO_USER_ID,
    },
    {
      id: 'demo_s_3',
      tenantId: DEMO_TENANT_ID,
      type: 'supplier',
      category: 'Transport / Charter',
      name: 'Rift Valley Safari Fleet',
      email: 'ops@riftfleet.example.invalid',
      phone: '+254 733 666 777',
      address: 'Wilson Airport Hangar 4, Nairobi',
      taxPin: 'P051RIFT003C',
      currency: 'USD',
      openingBalance: 0,
      creditLimit: 0,
      notes: '4x4 Land Cruisers and bush-flight transfers.',
      createdBy: DEMO_USER_ID,
    },
  ];

  const bookings: Booking[] = [
    {
      id: 'demo_b_1',
      tenantId: DEMO_TENANT_ID,
      branchCode: 'NBO',
      bookingRef: 'SHS-2026-101',
      clientId: 'demo_c_1',
      clientName: 'Meridian Global Events',
      clientEmail: 'travel@meridian.example.invalid',
      favourOf: 'Meridian Executive Retreat (8 Pax)',
      adults: 8,
      children: 0,
      startDate: isoOffsetDays(12),
      endDate: isoOffsetDays(16),
      balanceDueDate: isoOffsetDays(5),
      status: 'Confirmed',
      notes: '4 double/twin tents, bush dinner on Night 3, airport VIP meet & greet.',
      dispatch: {
        driverName: 'Samuel Kiprop',
        driverPhone: '+254 720 111 222',
        vehicleReg: 'KDL 402S',
        vehicleType: '4x4 Land Cruiser (Extended)',
        pickupTime: '06:30',
        dropoffTime: '17:00',
        pickupLocation: 'JKIA Terminal 1A',
        dispatchStatus: 'Assigned',
      },
      createdBy: DEMO_USER_ID,
    },
    {
      id: 'demo_b_2',
      tenantId: DEMO_TENANT_ID,
      branchCode: 'NBO',
      bookingRef: 'SHS-2026-102',
      clientId: 'demo_c_2',
      clientName: 'Nordic Trails GmbH',
      clientEmail: 'bookings@nordictrails.example.invalid',
      favourOf: 'Lindholm Family Group (6 Pax)',
      adults: 4,
      children: 2,
      startDate: isoOffsetDays(2),
      endDate: isoOffsetDays(7),
      balanceDueDate: isoOffsetDays(-6),
      status: 'Confirmed',
      notes: 'Interconnecting family tents requested.',
      dispatch: {
        driverName: 'Peter Njoroge',
        driverPhone: '+254 721 333 444',
        vehicleReg: 'KDM 815T',
        vehicleType: '4x4 Land Cruiser',
        pickupTime: '07:00',
        dropoffTime: '18:00',
        pickupLocation: 'Sarova Stanley, Nairobi',
        dispatchStatus: 'En Route',
      },
      createdBy: DEMO_USER_ID,
    },
    {
      id: 'demo_b_3',
      tenantId: DEMO_TENANT_ID,
      branchCode: 'MBA',
      bookingRef: 'SHS-2026-103',
      clientId: 'demo_c_3',
      clientName: 'Dr. Claire & Mark Bennett',
      clientEmail: 'bennett@example.invalid',
      favourOf: 'Bennett Honeymoon Escape',
      adults: 2,
      children: 0,
      startDate: isoOffsetDays(-14),
      endDate: isoOffsetDays(-8),
      balanceDueDate: isoOffsetDays(-20),
      status: 'Completed',
      notes: 'Completed seamlessly; complimentary beach upgrade granted.',
      createdBy: DEMO_USER_ID,
    },
    {
      id: 'demo_b_4',
      tenantId: DEMO_TENANT_ID,
      branchCode: 'NBO',
      bookingRef: 'SHS-2026-104',
      clientId: 'demo_c_2',
      clientName: 'Nordic Trails GmbH',
      clientEmail: 'bookings@nordictrails.example.invalid',
      favourOf: 'Bergstrom Photography Safari',
      adults: 3,
      children: 0,
      startDate: isoOffsetDays(28),
      endDate: isoOffsetDays(33),
      balanceDueDate: isoOffsetDays(18),
      status: 'Inquiry',
      notes: 'Open-sided photo vehicle quote pending confirmation.',
      createdBy: DEMO_USER_ID,
    },
  ];

  const lpos: LocalPurchaseOrder[] = [
    {
      id: 'demo_lpo_1',
      tenantId: DEMO_TENANT_ID,
      branchCode: 'NBO',
      lpoNo: 'LPO-2026-041',
      category: 'supplier_po',
      status: 'Issued',
      bookingId: 'demo_b_1',
      bookingRef: 'SHS-2026-101',
      contactId: 'demo_s_1',
      contactName: 'Mara River Plains Camp',
      contactEmail: 'res@maraplains.example.invalid',
      contactPhone: '+254 711 222 333',
      contactAddress: 'Maasai Mara National Reserve, Kenya',
      issueDate: isoOffsetDays(-5),
      requiredDate: isoOffsetDays(12),
      validUntil: isoOffsetDays(10),
      paymentTerms: 'Net 14 days from check-in',
      currency: 'USD',
      fxRateToBase: 1,
      lineItems: [
        {
          description: 'Luxury Double/Twin Tents — Full Board (4 nights)',
          serviceDates: `${isoOffsetDays(12)} to ${isoOffsetDays(16)}`,
          qty: 16,
          unitPrice: 220,
          taxRate: 0,
          amount: 3520,
        },
        {
          description: 'Private Bush Dinner Setup (8 Guests)',
          serviceDates: isoOffsetDays(14),
          qty: 8,
          unitPrice: 55,
          taxRate: 0,
          amount: 440,
        },
      ],
      subtotal: 3960,
      taxTotal: 0,
      totalAmount: 3960,
      notes: 'Please reference booking SHS-2026-101 on all supplier invoices.',
      termsAndConditions: 'Cancellation free up to 14 days prior to arrival.',
      authorizedBy: 'Amani Kariuki',
      linkedVoucherId: 'demo_v_1',
      createdBy: DEMO_USER_ID,
    },
    {
      id: 'demo_lpo_2',
      tenantId: DEMO_TENANT_ID,
      branchCode: 'MBA',
      lpoNo: 'LPO-2026-042',
      category: 'supplier_po',
      status: 'Fulfilled',
      bookingId: 'demo_b_3',
      bookingRef: 'SHS-2026-103',
      contactId: 'demo_s_2',
      contactName: 'Diani Coral Sands Resort',
      contactEmail: 'reservations@coralsands.example.invalid',
      contactPhone: '+254 722 444 555',
      contactAddress: 'Diani Beach Road, Ukunda, Kenya',
      issueDate: isoOffsetDays(-24),
      requiredDate: isoOffsetDays(-14),
      validUntil: isoOffsetDays(-10),
      paymentTerms: 'Paid prior to arrival',
      currency: 'USD',
      fxRateToBase: 1,
      lineItems: [
        {
          description: 'Oceanfront Suite — Half Board (6 nights)',
          serviceDates: `${isoOffsetDays(-14)} to ${isoOffsetDays(-8)}`,
          qty: 6,
          unitPrice: 300,
          taxRate: 0,
          amount: 1800,
        },
      ],
      subtotal: 1800,
      taxTotal: 0,
      totalAmount: 1800,
      notes: 'Honeymoon floral setup included.',
      termsAndConditions: 'Standard contracted resort terms apply.',
      authorizedBy: 'Amani Kariuki',
      linkedVoucherId: 'demo_v_3',
      createdBy: DEMO_USER_ID,
    },
  ];

  const vouchers: Voucher[] = [
    {
      id: 'demo_v_1',
      tenantId: DEMO_TENANT_ID,
      branchCode: 'NBO',
      bookingId: 'demo_b_1',
      supplierId: 'demo_s_1',
      voucherNo: 'VCH-2026-081',
      toRecipient: 'Mara River Plains Camp',
      unit: 'NBO',
      ats: 'SHS-NBO',
      favourOf: 'Meridian Executive Retreat (8 Pax)',
      datesLabel: `${isoOffsetDays(12)} – ${isoOffsetDays(16)}`,
      actionType: 'RESERVE',
      dateRequiredIn: isoOffsetDays(12),
      dateRequiredOut: isoOffsetDays(16),
      nights: 4,
      amendedFromIn: '',
      amendedFromOut: '',
      twinWb: '2',
      singleWb: '0',
      doubleWb: '2',
      tripleWb: '0',
      amendedTwinWb: '',
      amendedSingleWb: '',
      amendedDoubleWb: '',
      amendedTripleWb: '',
      chargeAloha: true,
      extrasDirectCash: true,
      mealPlan: 'FB',
      specialRequirementsFlag: true,
      specialRequirements: 'Vegetarian meals for 2 guests; private bush dinner Night 3.',
      requestStatus: 'CONFIRMED',
      confirmationRef: 'MRP-99412',
      followUpDate: isoOffsetDays(6),
      supplierCost: 3960,
      supplierCurrency: 'USD',
      supplierPaidAmount: 1500,
      fxRateToBase: 1,
      signedBy: 'Amani Kariuki',
      company: tenant.name,
      confirmationDate: isoOffsetDays(-4),
      copyEdition: 'WHITE',
      linkedInvoiceId: 'demo_inv_1',
      createdBy: DEMO_USER_ID,
    },
    {
      id: 'demo_v_2',
      tenantId: DEMO_TENANT_ID,
      branchCode: 'NBO',
      bookingId: 'demo_b_2',
      supplierId: 'demo_s_1',
      voucherNo: 'VCH-2026-082',
      toRecipient: 'Mara River Plains Camp',
      unit: 'NBO',
      ats: 'SHS-NBO',
      favourOf: 'Lindholm Family Group (6 Pax)',
      datesLabel: `${isoOffsetDays(2)} – ${isoOffsetDays(7)}`,
      actionType: 'RESERVE',
      dateRequiredIn: isoOffsetDays(2),
      dateRequiredOut: isoOffsetDays(7),
      nights: 5,
      amendedFromIn: '',
      amendedFromOut: '',
      twinWb: '1',
      singleWb: '0',
      doubleWb: '1',
      tripleWb: '1',
      amendedTwinWb: '',
      amendedSingleWb: '',
      amendedDoubleWb: '',
      amendedTripleWb: '',
      chargeAloha: true,
      extrasDirectCash: true,
      mealPlan: 'FB',
      specialRequirementsFlag: true,
      specialRequirements: 'Interconnecting family tents; child meal options.',
      requestStatus: 'PENDING',
      confirmationRef: '',
      followUpDate: isoOffsetDays(1),
      supplierCost: 2750,
      supplierCurrency: 'USD',
      supplierPaidAmount: 0,
      fxRateToBase: 1,
      signedBy: 'David Omondi',
      company: tenant.name,
      confirmationDate: today,
      copyEdition: 'BLUE',
      linkedInvoiceId: 'demo_inv_2',
      createdBy: DEMO_USER_ID,
    },
    {
      id: 'demo_v_3',
      tenantId: DEMO_TENANT_ID,
      branchCode: 'MBA',
      bookingId: 'demo_b_3',
      supplierId: 'demo_s_2',
      voucherNo: 'MBA-VCH-019',
      toRecipient: 'Diani Coral Sands Resort',
      unit: 'MBA',
      ats: 'SHS-MBA',
      favourOf: 'Dr. Claire & Mark Bennett',
      datesLabel: `${isoOffsetDays(-14)} – ${isoOffsetDays(-8)}`,
      actionType: 'RESERVE',
      dateRequiredIn: isoOffsetDays(-14),
      dateRequiredOut: isoOffsetDays(-8),
      nights: 6,
      amendedFromIn: '',
      amendedFromOut: '',
      twinWb: '0',
      singleWb: '0',
      doubleWb: '1',
      tripleWb: '0',
      amendedTwinWb: '',
      amendedSingleWb: '',
      amendedDoubleWb: '',
      amendedTripleWb: '',
      chargeAloha: true,
      extrasDirectCash: true,
      mealPlan: 'HB',
      specialRequirementsFlag: true,
      specialRequirements: 'Honeymoon suite setup with flowers.',
      requestStatus: 'CONFIRMED',
      confirmationRef: 'DCS-55108',
      supplierCost: 1800,
      supplierCurrency: 'USD',
      supplierPaidAmount: 1800,
      fxRateToBase: 1,
      signedBy: 'Amani Kariuki',
      company: tenant.name,
      confirmationDate: isoOffsetDays(-22),
      copyEdition: 'WHITE',
      linkedInvoiceId: 'demo_inv_3',
      createdBy: DEMO_USER_ID,
    },
  ];

  const invoices: Invoice[] = [
    {
      id: 'demo_inv_1',
      tenantId: DEMO_TENANT_ID,
      branchCode: 'NBO',
      invoiceType: 'Advance',
      bookingId: 'demo_b_1',
      clientId: 'demo_c_1',
      agencySnapshot,
      invoiceNo: 'INV-2026-201',
      issueDate: isoOffsetDays(-8),
      dueDate: isoOffsetDays(5),
      lpoNo: 'LPO-2026-041',
      customerName: 'Meridian Global Events',
      customerEmail: 'travel@meridian.example.invalid',
      customerAddress: '24 Bishopsgate, London EC2N 4BQ',
      serviceRenderedSummary: '4-Night Maasai Mara Executive Safari Package (8 Guests)',
      lineItems: [
        { description: 'Mara Safari Package (8 Pax × $950)', qty: 8, rate: 950, amount: 7600 },
        { description: 'Private 4x4 Land Cruisers & Guide (2 vehicles)', qty: 2, rate: 620, amount: 1240 },
      ],
      taxEnabled: false,
      taxRate: 0,
      subtotal: 8840,
      taxAmount: 0,
      totalDue: 8840,
      paidAmount: 4500,
      currency: 'USD',
      fxRateToBase: 1,
      status: 'partial',
      portalToken: 'demo-portal-201',
      lastReminderSentAt: '',
      reminderCount: 0,
      createdBy: DEMO_USER_ID,
    },
    {
      id: 'demo_inv_2',
      tenantId: DEMO_TENANT_ID,
      branchCode: 'NBO',
      invoiceType: 'Tax Invoice',
      bookingId: 'demo_b_2',
      clientId: 'demo_c_2',
      agencySnapshot,
      invoiceNo: 'INV-2026-202',
      issueDate: isoOffsetDays(-18),
      dueDate: isoOffsetDays(-6),
      lpoNo: '',
      customerName: 'Nordic Trails GmbH',
      customerEmail: 'bookings@nordictrails.example.invalid',
      customerAddress: 'Friedrichstrasse 114A, Berlin',
      serviceRenderedSummary: 'Lindholm Family Group — 5-Night Mara Safari (6 Pax)',
      lineItems: [
        { description: 'Family Safari Accommodation & Transfers', qty: 1, rate: 5400, amount: 5400 },
        { description: 'Conservation & Park Entry Fees', qty: 6, rate: 160, amount: 960 },
      ],
      taxEnabled: false,
      taxRate: 0,
      subtotal: 6360,
      taxAmount: 0,
      totalDue: 6360,
      paidAmount: 0,
      currency: 'USD',
      fxRateToBase: 1,
      status: 'overdue',
      portalToken: 'demo-portal-202',
      lastReminderSentAt: isoOffsetDays(-2),
      reminderCount: 1,
      createdBy: DEMO_USER_ID,
    },
    {
      id: 'demo_inv_3',
      tenantId: DEMO_TENANT_ID,
      branchCode: 'MBA',
      invoiceType: 'Tax Invoice',
      bookingId: 'demo_b_3',
      clientId: 'demo_c_3',
      agencySnapshot,
      invoiceNo: 'MBA-INV-088',
      issueDate: isoOffsetDays(-25),
      dueDate: isoOffsetDays(-16),
      lpoNo: 'LPO-2026-042',
      customerName: 'Dr. Claire & Mark Bennett',
      customerEmail: 'bennett@example.invalid',
      customerAddress: 'San Francisco, CA',
      serviceRenderedSummary: 'Diani Honeymoon Escape — 6 Nights Oceanfront Suite (HB)',
      lineItems: [
        { description: 'Oceanfront Suite Half Board (6 nights)', qty: 6, rate: 520, amount: 3120 },
        { description: 'Private Airport Transfers (Return)', qty: 1, rate: 180, amount: 180 },
      ],
      taxEnabled: false,
      taxRate: 0,
      subtotal: 3300,
      taxAmount: 0,
      totalDue: 3300,
      paidAmount: 3300,
      currency: 'USD',
      fxRateToBase: 1,
      status: 'paid',
      portalToken: 'demo-portal-088',
      lastReminderSentAt: '',
      reminderCount: 0,
      createdBy: DEMO_USER_ID,
    },
  ];

  const payments: Payment[] = [
    {
      id: 'demo_pay_1',
      tenantId: DEMO_TENANT_ID,
      invoiceId: 'demo_inv_1',
      invoiceNo: 'INV-2026-201',
      customerEmail: 'travel@meridian.example.invalid',
      customerName: 'Meridian Global Events',
      amount: 4500,
      currency: 'USD',
      fxRateToBase: 1,
      paymentDate: isoOffsetDays(-5),
      paymentTime: '11:20',
      paidAt: isoOffsetDays(-5),
      receiptNo: 'RCT-2026-101',
      reconciled: true,
      allocations: [{ invoiceId: 'demo_inv_1', invoiceNo: 'INV-2026-201', amount: 4500 }],
      method: 'bank_transfer',
      reference: 'SWIFT-MGE-88412',
      notes: '50% confirmation deposit received.',
      recordedByName: 'Grace Mwangi',
      status: 'completed',
      paidByUid: DEMO_USER_ID,
    },
    {
      id: 'demo_pay_2',
      tenantId: DEMO_TENANT_ID,
      invoiceId: 'demo_inv_3',
      invoiceNo: 'MBA-INV-088',
      customerEmail: 'bennett@example.invalid',
      customerName: 'Dr. Claire & Mark Bennett',
      amount: 3300,
      currency: 'USD',
      fxRateToBase: 1,
      paymentDate: isoOffsetDays(-18),
      paymentTime: '15:05',
      paidAt: isoOffsetDays(-18),
      receiptNo: 'RCT-2026-099',
      reconciled: true,
      allocations: [{ invoiceId: 'demo_inv_3', invoiceNo: 'MBA-INV-088', amount: 3300 }],
      method: 'card',
      reference: 'CRD-BEN-4490',
      notes: 'Paid in full via card checkout.',
      recordedByName: 'Grace Mwangi',
      status: 'completed',
      paidByUid: DEMO_USER_ID,
    },
  ];

  const tripExpenses: TripExpense[] = [
    {
      id: 'demo_exp_1',
      tenantId: DEMO_TENANT_ID,
      bookingId: 'demo_b_1',
      bookingRef: 'SHS-2026-101',
      supplierId: 'demo_s_3',
      supplierName: 'Rift Valley Safari Fleet',
      voucherId: 'demo_v_1',
      category: 'Transport / Fuel',
      description: 'Fuel allowance & vehicle prep — 2 Land Cruisers',
      currency: 'USD',
      amount: 480,
      fxRateToBase: 1,
      expenseDate: isoOffsetDays(-1),
      paymentStatus: 'paid',
      reference: 'FLT-2026-09',
      createdBy: DEMO_USER_ID,
    },
    {
      id: 'demo_exp_2',
      tenantId: DEMO_TENANT_ID,
      bookingId: 'demo_b_2',
      bookingRef: 'SHS-2026-102',
      supplierId: '',
      supplierName: 'Narok County Park Gate',
      voucherId: 'demo_v_2',
      category: 'Park Fees',
      description: 'Conservation entry passes (4 adults, 2 children)',
      currency: 'USD',
      amount: 760,
      fxRateToBase: 1,
      expenseDate: today,
      paymentStatus: 'unpaid',
      reference: 'PRK-2026-44',
      createdBy: DEMO_USER_ID,
    },
    {
      id: 'demo_exp_3',
      tenantId: DEMO_TENANT_ID,
      bookingId: 'demo_b_3',
      bookingRef: 'SHS-2026-103',
      supplierId: 'demo_s_3',
      supplierName: 'Rift Valley Safari Fleet',
      voucherId: 'demo_v_3',
      category: 'Guide / Driver',
      description: 'Coastal chauffeur return transfer allowance',
      currency: 'USD',
      amount: 120,
      fxRateToBase: 1,
      expenseDate: isoOffsetDays(-9),
      paymentStatus: 'paid',
      reference: 'DRV-2026-14',
      createdBy: DEMO_USER_ID,
    },
  ];

  const adjustments: LedgerAdjustment[] = [
    {
      id: 'demo_adj_1',
      tenantId: DEMO_TENANT_ID,
      contactId: 'demo_c_1',
      contactName: 'Meridian Global Events',
      contactType: 'client',
      bookingId: 'demo_b_1',
      invoiceId: 'demo_inv_1',
      adjustmentType: 'credit_note',
      reference: 'CN-2026-004',
      currency: 'USD',
      amount: 150,
      fxRateToBase: 1,
      issueDate: isoOffsetDays(-2),
      reason: 'Early booking courtesy credit on airport lounge access.',
      reconciled: false,
      createdBy: DEMO_USER_ID,
    },
  ];

  const bookingRequests: BookingRequest[] = [
    {
      id: 'demo_br_1',
      tenantId: DEMO_TENANT_ID,
      bookingId: 'demo_b_1',
      bookingRef: 'SHS-2026-101',
      clientId: 'demo_c_1',
      clientName: 'Meridian Global Events',
      clientEmail: 'travel@meridian.example.invalid',
      requestType: 'amendment',
      preferredDates: `${isoOffsetDays(12)} – ${isoOffsetDays(17)}`,
      message: 'Can we extend checkout by 1 extra night for 2 of our executive guests?',
      status: 'pending',
      staffNotes: '',
      requestedByUid: 'demo_client_1',
    },
  ];

  const emailLogs: EmailLog[] = [
    {
      id: 'demo_el_1',
      tenantId: DEMO_TENANT_ID,
      invoiceId: 'demo_inv_2',
      invoiceNo: 'INV-2026-202',
      recipientEmail: 'bookings@nordictrails.example.invalid',
      subject: 'Payment Reminder: Invoice INV-2026-202 ($6,360.00 overdue)',
      bodyPreview: 'Dear Nordic Trails GmbH, Invoice INV-2026-202 for $6,360.00 is past due. Please confirm transfer details.',
      deliveryMode: 'outbox_queued',
      sentByUid: DEMO_USER_ID,
      createdAt: isoOffsetDays(-2),
    },
  ];

  const availablePackages: SubscriptionPackage[] = [
    {
      id: 'starter',
      name: 'Starter Agency',
      description: 'Single-branch safari & tour desk operations.',
      price: 49,
      currency: 'USD',
      interval: 'Monthly',
      trialDays: 14,
      maxBusinessUnits: 1,
      maxUsers: 5,
      maxMonthlyDocs: 150,
      modules: { ...DEFAULT_PACKAGE_MODULES, multiCurrency: false },
      isActive: true,
      isPopular: false,
      sortOrder: 0,
    },
    {
      id: 'growth',
      name: 'Growth Multi-Desk',
      description: 'Multi-branch bookings, LPOs, vouchers, billing & client portal.',
      price: 99,
      currency: 'USD',
      interval: 'Monthly',
      trialDays: 14,
      maxBusinessUnits: 5,
      maxUsers: 20,
      maxMonthlyDocs: 0,
      modules: { ...DEFAULT_PACKAGE_MODULES },
      isActive: true,
      isPopular: true,
      sortOrder: 1,
    },
  ];

  const platformSettings: PlatformSettings = {
    appName: 'Tours & Travels ERP',
    logoUrl: '',
    supportEmail: 'demo@example.invalid',
    supportPhone: '+254 700 123 456',
    defaultCurrency: 'USD',
    gracePeriodDays: 3,
    paymentInstructions: 'Demo workspace — billing actions are simulated locally.',
    enabledGateways: { bankTransfer: true, mpesa: true, card: true },
  };

  const myTransactions: SubscriptionTransaction[] = [
    {
      id: 'demo_tx_1',
      tenantId: DEMO_TENANT_ID,
      businessName: tenant.name,
      packageId: 'growth',
      packageName: 'Growth Multi-Desk',
      status: 'Approved',
      startDate: isoOffsetDays(-185),
      trialEndDate: '',
      endDate: plus180,
      paidVia: 'Manual/Admin',
      paymentTransactionRef: 'DEMO-ANNUAL-01',
      amountPaid: 990,
      currency: 'USD',
      notes: 'Demo sandbox subscription.',
      createdBy: 'demo',
    },
  ];

  const auditLogs: AuditLogEntry[] = [
    {
      id: 'demo_aud_1',
      tenantId: DEMO_TENANT_ID,
      actorUid: DEMO_USER_ID,
      actorName: user.displayName,
      actorRole: 'admin',
      action: 'auth',
      entityType: 'session',
      entityId: DEMO_USER_ID,
      summary: 'Entered interactive demo sandbox workspace.',
      createdAt: new Date().toISOString(),
    },
  ];

  return {
    tenant,
    user,
    platformSettings,
    availablePackages,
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
    auditLogs,
  };
}

let demoStore: DemoStore | null = null;

function getStore(): DemoStore {
  if (!demoStore) {
    demoStore = buildInitialDemoStore();
  }
  return demoStore;
}

export function isDemoMode(): boolean {
  try {
    return typeof window !== 'undefined' && window.sessionStorage.getItem(DEMO_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function enterDemoMode(): AuthResponse {
  demoStore = buildInitialDemoStore();
  try {
    window.sessionStorage.setItem(DEMO_MODE_KEY, '1');
  } catch {
    // Ignore storage errors
  }
  return {
    token: DEMO_USER_ID,
    user: demoStore.user,
    tenant: demoStore.tenant,
    impersonatedBy: null,
  };
}

export function exitDemoMode(): void {
  demoStore = null;
  try {
    window.sessionStorage.removeItem(DEMO_MODE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getDemoBootstrap(): BootstrapResponse {
  const s = getStore();
  return {
    user: { ...s.user },
    tenant: { ...s.tenant },
    impersonatedBy: null,
    subscriptionState: {
      effectiveStatus: 'Active',
      isLocked: false,
    },
    availablePackages: [...s.availablePackages],
    platformSettings: { ...s.platformSettings },
    myTransactions: [...s.myTransactions],
    contacts: [...s.contacts],
    bookings: [...s.bookings],
    bookingRequests: [...s.bookingRequests],
    lpos: [...s.lpos],
    invoices: [...s.invoices],
    vouchers: [...s.vouchers],
    payments: [...s.payments],
    tripExpenses: [...s.tripExpenses],
    adjustments: [...s.adjustments],
    emailLogs: [...s.emailLogs],
    users: [...s.users],
    loadWarnings: [],
  };
}

function getCollectionArray(s: DemoStore, name: string): Record<string, unknown>[] | null {
  switch (name) {
    case 'contacts': return s.contacts as unknown as Record<string, unknown>[];
    case 'bookings': return s.bookings as unknown as Record<string, unknown>[];
    case 'bookingRequests': return s.bookingRequests as unknown as Record<string, unknown>[];
    case 'lpos': return s.lpos as unknown as Record<string, unknown>[];
    case 'invoices': return s.invoices as unknown as Record<string, unknown>[];
    case 'vouchers': return s.vouchers as unknown as Record<string, unknown>[];
    case 'payments': return s.payments as unknown as Record<string, unknown>[];
    case 'tripExpenses': return s.tripExpenses as unknown as Record<string, unknown>[];
    case 'adjustments': return s.adjustments as unknown as Record<string, unknown>[];
    case 'emailLogs': return s.emailLogs as unknown as Record<string, unknown>[];
    default: return null;
  }
}

function recalcDemoInvoices(s: DemoStore): void {
  for (const inv of s.invoices) {
    if (inv.status === 'cancelled') continue;
    let paid = 0;
    for (const p of s.payments) {
      if (p.status !== 'completed') continue;
      if (Array.isArray(p.allocations) && p.allocations.length > 0) {
        for (const alloc of p.allocations) {
          if (alloc.invoiceId === inv.id) paid += Number(alloc.amount) || 0;
        }
      } else if (p.invoiceId === inv.id) {
        paid += Number(p.amount) || 0;
      }
    }
    inv.paidAmount = Math.round(paid * 100) / 100;
    if (inv.paidAmount >= inv.totalDue && inv.totalDue > 0) {
      inv.status = 'paid';
    } else if (inv.paidAmount > 0) {
      inv.status = 'partial';
    } else if (inv.dueDate && inv.dueDate < isoOffsetDays(0)) {
      inv.status = 'overdue';
    } else {
      inv.status = 'pending';
    }
  }
}

function pushDemoAudit(s: DemoStore, action: AuditLogEntry['action'], entityType: string, entityId: string, summary: string) {
  s.auditLogs.unshift({
    id: generateSafeId('aud'),
    tenantId: DEMO_TENANT_ID,
    actorUid: DEMO_USER_ID,
    actorName: s.user.displayName,
    actorRole: s.user.role,
    action,
    entityType,
    entityId,
    summary,
    createdAt: new Date().toISOString(),
  });
}

export function demoUpdateTenant(payload: Record<string, unknown>): { tenant: Tenant } {
  const s = getStore();
  const nextPayload =
    payload.appearance && typeof payload.appearance === 'object'
      ? {
          ...payload,
          appearance: normalizeAppearance(payload.appearance as Record<string, unknown>),
        }
      : payload;
  s.tenant = {
    ...s.tenant,
    ...nextPayload,
    id: DEMO_TENANT_ID,
  } as Tenant;
  pushDemoAudit(s, 'settings', 'tenant', DEMO_TENANT_ID, 'Updated demo agency settings (in-memory only).');
  return { tenant: { ...s.tenant } };
}

export function demoCreateUser(payload: CreateUserPayload): { user: ErpUser } {
  const s = getStore();
  const displayName =
    [payload.prefix, payload.firstName, payload.lastName].filter(Boolean).join(' ').trim() ||
    payload.username ||
    payload.email.split('@')[0];
  const created: ErpUser = {
    id: generateSafeId('demo_u'),
    tenantId: DEMO_TENANT_ID,
    prefix: payload.prefix || '',
    firstName: payload.firstName.trim(),
    lastName: payload.lastName.trim(),
    displayName,
    email: payload.email.trim().toLowerCase(),
    username: (payload.username || payload.email.split('@')[0]).trim(),
    role: payload.role === 'superadmin' ? 'admin' : payload.role,
    customRoleName: payload.customRoleName,
    permissions: payload.permissions?.length ? payload.permissions : DEFAULT_ROLE_PERMISSIONS[payload.role] || ['dashboard'],
    allowedUnitCodes: payload.allowedUnitCodes?.length ? payload.allowedUnitCodes : ['ALL'],
    defaultUnitCode: payload.defaultUnitCode || 'NBO',
    isActive: payload.isActive !== false,
    contactId: payload.contactId || '',
    lastLoginAt: 'DEMO',
  };
  s.users.push(created);
  pushDemoAudit(s, 'create', 'user', created.id, `Added demo team member ${displayName}.`);
  return { user: { ...created } };
}

export function demoUpdateUser(userId: string, payload: UpdateUserPayload): { user: ErpUser } {
  const s = getStore();
  const idx = s.users.findIndex((u) => u.id === userId);
  if (idx === -1) throw new Error('Demo user not found.');
  const updated: ErpUser = {
    ...s.users[idx],
    ...payload,
    id: userId,
    role: payload.role && payload.role !== 'superadmin' ? payload.role : s.users[idx].role,
  };
  s.users[idx] = updated;
  if (userId === DEMO_USER_ID) {
    s.user = updated;
  }
  pushDemoAudit(s, 'update', 'user', userId, `Updated demo team member ${updated.displayName}.`);
  return { user: { ...updated } };
}

export function demoDeleteUser(userId: string): { deleted: boolean; id: string } {
  const s = getStore();
  s.users = s.users.filter((u) => u.id !== userId);
  pushDemoAudit(s, 'delete', 'user', userId, 'Removed demo team member.');
  return { deleted: true, id: userId };
}

export function demoCreateDoc<T>(collectionName: string, payload: Record<string, unknown>): { item: T } {
  const s = getStore();
  const arr = getCollectionArray(s, collectionName);
  const id = typeof payload.id === 'string' && payload.id ? payload.id : generateSafeId(collectionName.slice(0, 4));
  const nowIso = new Date().toISOString();
  const item = {
    ...payload,
    id,
    tenantId: DEMO_TENANT_ID,
    createdBy: DEMO_USER_ID,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  if (arr) {
    arr.unshift(item);
  }
  if (collectionName === 'payments') recalcDemoInvoices(s);
  pushDemoAudit(s, 'create', collectionName, id, `Created demo ${collectionName} record.`);
  return { item: item as unknown as T };
}

export function demoUpdateDoc<T>(collectionName: string, docId: string, payload: Record<string, unknown>): { item: T } {
  const s = getStore();
  const arr = getCollectionArray(s, collectionName);
  if (!arr) return { item: { ...payload, id: docId } as unknown as T };
  const idx = arr.findIndex((d) => d.id === docId);
  if (idx === -1) throw new Error(`Demo record not found in ${collectionName}.`);
  const updated = {
    ...arr[idx],
    ...payload,
    id: docId,
    tenantId: DEMO_TENANT_ID,
    updatedAt: new Date().toISOString(),
  };
  arr[idx] = updated;
  if (collectionName === 'payments' || collectionName === 'invoices') recalcDemoInvoices(s);
  pushDemoAudit(s, 'update', collectionName, docId, `Updated demo ${collectionName} record.`);
  return { item: updated as unknown as T };
}

export function demoDeleteDoc(collectionName: string, docId: string): { deleted: boolean; id: string } {
  const s = getStore();
  const arr = getCollectionArray(s, collectionName);
  if (arr) {
    const idx = arr.findIndex((d) => d.id === docId);
    if (idx >= 0) arr.splice(idx, 1);
  }
  if (collectionName === 'payments') recalcDemoInvoices(s);
  pushDemoAudit(s, 'delete', collectionName, docId, `Deleted demo ${collectionName} record.`);
  return { deleted: true, id: docId };
}

export function demoFetchAuditLogs(params?: { action?: string; search?: string }): { logs: AuditLogEntry[] } {
  const s = getStore();
  let logs = [...s.auditLogs];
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

export function demoSendOverdueEmail(payload: Record<string, unknown>): {
  deliveryMode: 'smtp_sent' | 'outbox_queued';
  subject: string;
  bodyPreview: string;
  smtpConfigured: boolean;
} {
  const s = getStore();
  const invoiceNo = String(payload.invoiceNo || '');
  const invoiceId = String(payload.invoiceId || '');
  const recipientEmail = String(payload.recipientEmail || '');
  const amountDueLabel = String(payload.amountDueLabel || '');
  const dueDate = String(payload.dueDate || '');
  const subject = `Payment Reminder: Invoice ${invoiceNo} (${amountDueLabel} overdue)`;
  const bodyPreview = `[Demo Simulation] Dear ${String(payload.customerName || 'Client')}, Invoice ${invoiceNo} for ${amountDueLabel} was due on ${dueDate}.`;
  s.emailLogs.unshift({
    id: generateSafeId('demo_el'),
    tenantId: DEMO_TENANT_ID,
    invoiceId,
    invoiceNo,
    recipientEmail,
    subject,
    bodyPreview,
    deliveryMode: 'outbox_queued',
    sentByUid: DEMO_USER_ID,
    createdAt: new Date().toISOString(),
  });
  const inv = s.invoices.find((i) => i.id === invoiceId);
  if (inv) {
    inv.lastReminderSentAt = new Date().toISOString();
    inv.reminderCount = (inv.reminderCount || 0) + 1;
  }
  pushDemoAudit(s, 'email', 'invoice', invoiceId, `Simulated overdue reminder for ${invoiceNo}.`);
  return {
    deliveryMode: 'outbox_queued',
    subject,
    bodyPreview,
    smtpConfigured: false,
  };
}
