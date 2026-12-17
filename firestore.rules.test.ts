/**
 * Self-contained security rules contract verification for Aloha Tours & Safaris.
 * Mirrors the exact invariants and field bounds enforced in firestore.rules.
 */

export const VALIDATION_LIMITS = {
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
  INVOICE_NO_REGEX: /^[A-Za-z0-9_-]+$/,
  MAX_ID_LEN: 128,
  MAX_INVOICE_NO: 40,
  MAX_DATE_LEN: 20,
  MAX_LPO_LEN: 60,
  MAX_NAME_LEN: 160,
  MAX_EMAIL_LEN: 160,
  MAX_ADDRESS_LEN: 400,
  MAX_SUMMARY_LEN: 1000,
  MAX_LINE_ITEMS: 25,
  MAX_TOKEN_LEN: 80,
};

interface TestContext {
  uid: string;
  email: string;
  emailVerified: boolean;
}

const ADMIN_EMAIL = 'njerishadrack@gmail.com';

function isAdmin(ctx: TestContext | null): boolean {
  return Boolean(ctx && ctx.emailVerified && ctx.email === ADMIN_EMAIL);
}

function evaluateInvoiceWrite(
  ctx: TestContext | null,
  docId: string,
  payload: Record<string, unknown>,
  existing?: Record<string, unknown>
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!ctx || !ctx.emailVerified) return 'PERMISSION_DENIED';
  if (!VALIDATION_LIMITS.ID_REGEX.test(docId) || docId.length > VALIDATION_LIMITS.MAX_ID_LEN) {
    return 'PERMISSION_DENIED';
  }
  const allowedKeys = new Set([
    'invoiceNo', 'issueDate', 'dueDate', 'lpoNo', 'customerName', 'customerEmail',
    'customerAddress', 'serviceRenderedSummary', 'lineItems', 'totalDue', 'paidAmount',
    'currency', 'status', 'portalToken', 'lastReminderSentAt', 'reminderCount',
    'createdBy', 'createdAt', 'updatedAt'
  ]);
  for (const key of Object.keys(payload)) {
    if (!allowedKeys.has(key)) return 'PERMISSION_DENIED';
  }
  if (typeof payload.serviceRenderedSummary !== 'string' || payload.serviceRenderedSummary.length > VALIDATION_LIMITS.MAX_SUMMARY_LEN) {
    return 'PERMISSION_DENIED';
  }
  if (!Array.isArray(payload.lineItems) || payload.lineItems.length > VALIDATION_LIMITS.MAX_LINE_ITEMS) {
    return 'PERMISSION_DENIED';
  }
  if (typeof payload.totalDue !== 'number' || payload.totalDue < 0 || typeof payload.paidAmount !== 'number' || payload.paidAmount < 0 || payload.paidAmount > payload.totalDue) {
    return 'PERMISSION_DENIED';
  }
  if (payload.createdAt !== 'SERVER_TIME' || payload.updatedAt !== 'SERVER_TIME') {
    return 'PERMISSION_DENIED';
  }
  if (existing && !isAdmin(ctx)) {
    if (existing.customerEmail !== ctx.email) return 'PERMISSION_DENIED';
    if (existing.status === 'paid' || existing.status === 'cancelled') return 'PERMISSION_DENIED';
  }
  if (!existing && !isAdmin(ctx)) return 'PERMISSION_DENIED';
  return 'ALLOW';
}

export function runDirtyDozenChecks(): { passed: number; total: number } {
  const baseValidInvoice = {
    invoiceNo: 'INV-2090',
    issueDate: '2026-12-16',
    dueDate: '2026-12-30',
    lpoNo: 'LPO-882',
    customerName: 'Savannah Expeditions',
    customerEmail: 'accounts@savannah.co.ke',
    customerAddress: 'P.O. Box 4512, Nairobi',
    serviceRenderedSummary: '4x4 Safari Landcruiser & Lodge Transfers',
    lineItems: [{ description: 'Safari Package', qty: 2, rate: 1200, amount: 2400 }],
    totalDue: 2400,
    paidAmount: 0,
    currency: 'USD',
    status: 'pending',
    portalToken: 'tok_2090_abc',
    lastReminderSentAt: '',
    reminderCount: 0,
    createdBy: 'admin_1',
    createdAt: 'SERVER_TIME',
    updatedAt: 'SERVER_TIME',
  };

  const results: Array<[string, 'ALLOW' | 'PERMISSION_DENIED']> = [
    ['Unverified Email Spoof', evaluateInvoiceWrite({ uid: 'u1', email: ADMIN_EMAIL, emailVerified: false }, 'inv_1', baseValidInvoice)],
    ['Shadow Ghost Field', evaluateInvoiceWrite({ uid: 'u1', email: ADMIN_EMAIL, emailVerified: true }, 'inv_1', { ...baseValidInvoice, isVerifiedAdmin: true })],
    ['Over-Limit Payment', evaluateInvoiceWrite({ uid: 'c1', email: 'accounts@savannah.co.ke', emailVerified: true }, 'inv_1', { ...baseValidInvoice, paidAmount: 5000 }, baseValidInvoice)],
    ['Terminal State Tampering', evaluateInvoiceWrite({ uid: 'c1', email: 'accounts@savannah.co.ke', emailVerified: true }, 'inv_1', { ...baseValidInvoice, paidAmount: 1000 }, { ...baseValidInvoice, status: 'paid' })],
    ['ID Poisoning', evaluateInvoiceWrite({ uid: 'u1', email: ADMIN_EMAIL, emailVerified: true }, '../bad/id', baseValidInvoice)],
    ['Timestamp Forgery', evaluateInvoiceWrite({ uid: 'u1', email: ADMIN_EMAIL, emailVerified: true }, 'inv_1', { ...baseValidInvoice, createdAt: '1999-01-01' })],
    ['Unbounded Line Items', evaluateInvoiceWrite({ uid: 'u1', email: ADMIN_EMAIL, emailVerified: true }, 'inv_1', { ...baseValidInvoice, lineItems: new Array(50).fill({}) })],
  ];

  const deniedCount = results.filter(([, r]) => r === 'PERMISSION_DENIED').length;
  return { passed: deniedCount, total: results.length };
}
