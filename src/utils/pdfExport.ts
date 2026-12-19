import { jsPDF } from 'jspdf';
import {
  Contact,
  CurrencyCode,
  formatMoney,
  formatPaymentMethodLabel,
  getInvoicePaymentInstallments,
  Invoice,
  LedgerEntry,
  LocalPurchaseOrder,
  Payment,
  sanitizeLogoUrl,
  Tenant,
  Voucher,
  VoucherCopyEdition,
} from '../types';

export const ALOHA_LOGO_PATH = '/src/assets/images/aloha_leopard_logo_1797438975698.jpg';
export const DEFAULT_AGENCY_LOGO_PATH = '/pwa-192x192.png';
export const LOGO_ASSET_PATH = DEFAULT_AGENCY_LOGO_PATH;

export function getTenantLogoPath(tenantId?: string | null, logoUrl?: string | null): string {
  const safeCustom = sanitizeLogoUrl(logoUrl);
  if (safeCustom) return safeCustom;
  return tenantId === 'aloha_ats' ? ALOHA_LOGO_PATH : DEFAULT_AGENCY_LOGO_PATH;
}

function pdfImageFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  if (dataUrl.startsWith('data:image/png')) return 'PNG';
  if (dataUrl.startsWith('data:image/webp')) return 'WEBP';
  return 'JPEG';
}

async function loadImageAsDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function exportInvoiceToPdf(
  invoice: Invoice,
  payments: Payment[] = [],
  fallbackLogoUrl?: string | null
): Promise<void> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const logoSrc = getTenantLogoPath(invoice.tenantId, invoice.agencySnapshot?.logoUrl || fallbackLogoUrl);
  const logoData = logoSrc.startsWith('data:image/') ? logoSrc : await loadImageAsDataUrl(logoSrc);

  const pageWidth = 210;
  const left = 22;
  const right = pageWidth - 22;

  if (logoData) {
    doc.addImage(logoData, pdfImageFormat(logoData), left, 16, 26, 26);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(15, 23, 42);
  doc.text(invoice.agencySnapshot.name || 'Tours & Travels Agency', 56, 29);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  doc.text(invoice.agencySnapshot.address || '-', 108, 35, { align: 'center' });
  doc.text(`Telephone: ${invoice.agencySnapshot.phone || '-'}`, 108, 40, { align: 'center' });
  doc.text(invoice.agencySnapshot.email || '-', 108, 45, { align: 'center' });

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.line(left, 50, right, 50);

  let y = 59;
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);

  doc.setFont('helvetica', 'bold');
  doc.text('Date:', left, y);
  doc.setFont('helvetica', 'normal');
  doc.text(invoice.issueDate || '-', left + 16, y);

  doc.setFont('helvetica', 'bold');
  doc.text(`${invoice.invoiceType || 'Advance'} Invoice No:`, 115, y);
  doc.setFont('helvetica', 'normal');
  const revTag = (invoice.version || 1) > 1 ? ` (Rev ${invoice.version})` : '';
  doc.text(`${invoice.invoiceNo}${revTag}`, 156, y);

  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.text('Due Date:', left, y);
  doc.setFont('helvetica', 'normal');
  doc.text(invoice.dueDate || '-', left + 22, y);

  doc.setFont('helvetica', 'bold');
  doc.text('LPO No:', 115, y);
  doc.setFont('helvetica', 'normal');
  doc.text(`${invoice.lpoNo || '-'} (${invoice.branchCode || 'ATS'})`, 156, y);

  if (invoice.fxRateToBase && invoice.fxRateToBase !== 1) {
    y += 6;
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`FX Rate applied: 1 ${invoice.currency} = ${invoice.fxRateToBase} base currency`, left, y);
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
  }

  y += 10;
  doc.setFont('helvetica', 'bold');
  doc.text('Name:', left, y);
  doc.setFont('helvetica', 'normal');
  doc.text(invoice.customerName, left + 20, y);

  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.text('Email:', left, y);
  doc.setFont('helvetica', 'normal');
  doc.text(invoice.customerEmail, left + 20, y);

  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.text('Address:', left, y);
  doc.setFont('helvetica', 'normal');
  const addrLines = doc.splitTextToSize(invoice.customerAddress || '-', right - (left + 22));
  doc.text(addrLines, left + 20, y);
  y += Math.max(7, addrLines.length * 5) + 4;

  doc.setFont('helvetica', 'bold');
  doc.text('Service rendered:', left, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  const summaryLines = doc.splitTextToSize(invoice.serviceRenderedSummary || '-', right - left);
  doc.text(summaryLines, left, y);
  y += summaryLines.length * 5 + 6;

  doc.setFillColor(241, 245, 249);
  doc.rect(left, y, right - left, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('Description', left + 3, y + 5.5);
  doc.text('Qty', 132, y + 5.5, { align: 'right' });
  doc.text(`Rate (${invoice.currency})`, 160, y + 5.5, { align: 'right' });
  doc.text(`Amount (${invoice.currency})`, right - 3, y + 5.5, { align: 'right' });
  y += 8;

  doc.setFont('helvetica', 'normal');
  for (const item of invoice.lineItems) {
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    const descLines = doc.splitTextToSize(item.description || '-', 95);
    const rowH = Math.max(8, descLines.length * 5 + 3);
    doc.text(descLines, left + 3, y + 5);
    doc.text(String(item.qty), 132, y + 5, { align: 'right' });
    doc.text(item.rate.toFixed(2), 160, y + 5, { align: 'right' });
    doc.text(item.amount.toFixed(2), right - 3, y + 5, { align: 'right' });
    doc.setDrawColor(226, 232, 240);
    doc.line(left, y + rowH, right, y + rowH);
    y += rowH;
  }

  y = Math.max(y + 12, 206);
  const computedSubtotal =
    typeof invoice.subtotal === 'number'
      ? invoice.subtotal
      : Number(invoice.lineItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0).toFixed(2));
  const computedTax =
    typeof invoice.taxAmount === 'number'
      ? invoice.taxAmount
      : Math.max(0, Number((invoice.totalDue - computedSubtotal).toFixed(2)));
  const showTax = computedTax > 0.005 || Boolean(invoice.taxEnabled && (invoice.taxRate || 0) > 0);

  if (showTax) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Subtotal', 96, y);
    doc.text(formatMoney(computedSubtotal, invoice.currency), right - 3, y, { align: 'right' });
    y += 6;
    doc.text(`VAT / Tax (${invoice.taxRate || 0}%)`, 96, y);
    doc.text(formatMoney(computedTax, invoice.currency), right - 3, y, { align: 'right' });
    y += 7;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`TOTAL DUE (${invoice.currency})`, 96, y);
  doc.text(formatMoney(invoice.totalDue, invoice.currency), right - 3, y, { align: 'right' });

  if (invoice.paidAmount > 0) {
    y += 7;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(21, 128, 61);
    doc.text('Amount Paid', 96, y);
    doc.text(formatMoney(invoice.paidAmount, invoice.currency), right - 3, y, { align: 'right' });

    y += 7;
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(`Balance Due (${invoice.currency})`, 96, y);
    doc.text(formatMoney(Math.max(0, invoice.totalDue - invoice.paidAmount), invoice.currency), right - 3, y, { align: 'right' });
  }

  const installments = getInvoicePaymentInstallments(invoice, payments);
  if (installments.length > 0) {
    y += 12;
    if (y > 235) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`Payment Installments Received (${installments.length})`, left, y);
    y += 4;

    doc.setFillColor(241, 245, 249);
    doc.rect(left, y, right - left, 7, 'F');
    doc.setFontSize(8);
    doc.text('#', left + 2, y + 4.8);
    doc.text('Date & Time', left + 10, y + 4.8);
    doc.text('Receipt / Ref', left + 44, y + 4.8);
    doc.text('Method', left + 90, y + 4.8);
    doc.text('Paid', 158, y + 4.8, { align: 'right' });
    doc.text('Balance After', right - 2, y + 4.8, { align: 'right' });
    y += 7;

    doc.setFont('helvetica', 'normal');
    for (const row of installments) {
      if (y > 250) {
        doc.addPage();
        y = 20;
      }
      const refText = row.payment.receiptNo
        ? `${row.payment.receiptNo} (${row.payment.reference})`
        : row.payment.reference;
      doc.text(String(row.installmentNumber), left + 2, y + 4.5);
      doc.text(row.timestampLabel, left + 10, y + 4.5);
      doc.text(refText.slice(0, 26), left + 44, y + 4.5);
      doc.text(formatPaymentMethodLabel(row.payment.method), left + 90, y + 4.5);
      doc.text(formatMoney(row.allocatedAmount, invoice.currency), 158, y + 4.5, { align: 'right' });
      doc.text(formatMoney(row.remainingAfter, invoice.currency), right - 2, y + 4.5, { align: 'right' });
      doc.setDrawColor(226, 232, 240);
      doc.line(left, y + 6.5, right, y + 6.5);
      y += 6.5;
    }
  }

  let sigY = 262;
  if (y + 24 > sigY) {
    doc.addPage();
    sigY = 50;
  }
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.4);
  doc.line(126, sigY, right, sigY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(invoice.agencySnapshot.legalName || invoice.agencySnapshot.name || 'Authorized Signatory', 158, sigY + 5.5, { align: 'center' });

  doc.save(`${invoice.invoiceNo.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}

function renderVoucherPage(
  doc: jsPDF,
  voucher: Voucher,
  tenant: Tenant,
  logoData: string | null,
  edition: VoucherCopyEdition
) {
  const pageWidth = 210;
  const pageHeight = 297;

  if (edition === 'BLUE') {
    doc.setFillColor(239, 246, 255);
    doc.rect(0, 0, pageWidth, pageHeight, 'F');
  } else if (edition === 'YELLOW') {
    doc.setFillColor(254, 252, 232);
    doc.rect(0, 0, pageWidth, pageHeight, 'F');
  }

  const left = 16;
  const right = pageWidth - 16;

  const brandWords = (tenant.name || 'Tours & Travels Agency').split(' ');
  const topTitle = brandWords[0] || 'Tours';
  const subTitle = brandWords.slice(1).join(' ') || 'Travels & Operations';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(15, 23, 42);
  doc.text(topTitle, pageWidth / 2, 16, { align: 'center' });

  if (logoData) {
    doc.addImage(logoData, pdfImageFormat(logoData), pageWidth / 2 - 11, 18, 22, 22);
  }

  doc.setFont('times', 'bold');
  doc.setFontSize(12);
  doc.text(subTitle, pageWidth / 2, 44, { align: 'center' });

  doc.setFontSize(9.5);
  doc.text(tenant.voucherAddress || tenant.poBoxAddress, pageWidth / 2, 49, { align: 'center' });
  doc.text(`Tel: ${tenant.phone}. E-mail: ${tenant.email}`, pageWidth / 2, 54, { align: 'center' });

  let y = 63;
  doc.setFont('times', 'normal');
  doc.setFontSize(10.5);

  doc.text('TO:', left, y);
  const toLines = doc.splitTextToSize(voucher.toRecipient || '-', 90);
  doc.text(toLines, left + 10, y);

  doc.setFont('times', 'bold');
  const vRevTag = (voucher.version || 1) > 1 ? ` (Rev ${voucher.version})` : '';
  doc.text(`VOUCHER NO.  ${voucher.voucherNo}${vRevTag}`, 132, y + 4);
  doc.setFont('times', 'normal');

  y += 14;
  doc.text(`UNIT:  ${voucher.unit || voucher.branchCode || 'ATS'}`, left, y);
  doc.text(`ATS:  ${voucher.ats || voucher.branchCode || 'ATS'}`, 132, y);

  y += 8;
  doc.text(`FAVOUR OF:  ${voucher.favourOf}`, left, y);
  doc.text(`DATES:  ${voucher.datesLabel || `${voucher.nights} Nights`}`, 132, y);

  y += 9;
  const actions: Array<{ label: string; active: boolean; x: number }> = [
    { label: 'RESERVE', active: voucher.actionType === 'RESERVE', x: 32 },
    { label: 'AMEND', active: voucher.actionType === 'AMEND', x: 78 },
    { label: 'CANCEL', active: voucher.actionType === 'CANCEL', x: 124 },
  ];
  for (const act of actions) {
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.35);
    doc.rect(act.x, y, 36, 9);
    doc.line(act.x + 25, y, act.x + 25, y + 9);
    doc.setFont('times', 'normal');
    doc.setFontSize(10);
    doc.text(act.label, act.x + 3, y + 6);
    if (act.active) {
      doc.setFont('helvetica', 'bold');
      doc.text('X', act.x + 29, y + 6);
    }
  }

  y += 13;
  doc.setLineWidth(0.6);
  doc.line(4, y, pageWidth - 4, y);

  y += 7;
  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  doc.text(`DATE REQUIRED (${voucher.nights} NIGHTS)`, left, y);
  doc.text('CANCELLED / AMENDED FROM', 102, y);

  y += 8;
  doc.text(`IN    ${voucher.dateRequiredIn || '____ / ____ / ____'}`, left, y);
  doc.text(`IN    ${voucher.amendedFromIn || '____ / ____ / ____'}`, 102, y);

  y += 8;
  doc.text(`OUT  ${voucher.dateRequiredOut || '____ / ____ / ____'}`, left, y);
  doc.text(`OUT  ${voucher.amendedFromOut || '____ / ____ / ____'}`, 102, y);

  y += 6;
  doc.line(4, y, pageWidth - 4, y);

  y += 7;
  doc.text('ACCOMMODATION REQUIRED', left, y);
  doc.text('CANCELLED / AMENDED FROM', 102, y);

  y += 7;
  doc.text(`SINGLE (SGL) WB: ${voucher.singleWb || '__________'}`, left, y);
  doc.text(`SINGLE (SGL) WB: ${voucher.amendedSingleWb || '__________'}`, 102, y);

  y += 7;
  doc.text(`TWIN (TWN) WB:   ${voucher.twinWb || '__________'}`, left, y);
  doc.text(`TWIN (TWN) WB:   ${voucher.amendedTwinWb || '__________'}`, 102, y);

  y += 7;
  doc.text(`DOUBLE (DBL) WB: ${voucher.doubleWb || '__________'}`, left, y);
  doc.text(`DOUBLE (DBL) WB: ${voucher.amendedDoubleWb || '__________'}`, 102, y);

  y += 7;
  doc.text(`TRIPLE (TRP) WB: ${voucher.tripleWb || '__________'}`, left, y);
  doc.text(`TRIPLE (TRP) WB: ${voucher.amendedTripleWb || '__________'}`, 102, y);

  y += 5;
  doc.line(4, y, pageWidth - 4, y);

  const drawCheck = (x: number, boxY: number, checked: boolean) => {
    doc.setLineWidth(0.35);
    doc.rect(x, boxY, 5.5, 5.5);
    if (checked) {
      doc.setFont('helvetica', 'bold');
      doc.text('X', x + 1.3, boxY + 4.3);
      doc.setFont('times', 'normal');
    }
  };

  y += 5;
  drawCheck(left, y, voucher.chargeAloha);
  doc.text(`CHARGE ${tenant.name.toUpperCase()}`, left + 9, y + 4.2);

  y += 8;
  drawCheck(left, y, voucher.extrasDirectCash);
  doc.text(
    (voucher.customBillingClause || tenant.defaultClause || 'ALL EXTRAS TO BE PAID DIRECT IN CASH BY CLIENT(S)').slice(0, 82),
    left + 9,
    y + 4.2
  );

  const meals: Array<{ label: 'BB' | 'HB' | 'FB' | 'AI'; x: number }> = [
    { label: 'BB', x: 132 },
    { label: 'HB', x: 146 },
    { label: 'FB', x: 160 },
    { label: 'AI', x: 174 },
  ];
  for (const m of meals) {
    doc.rect(m.x, y - 1, 8, 8);
    doc.text(m.label, m.x + 1.5, y + 4.5);
    if (voucher.mealPlan === m.label) {
      doc.setLineWidth(0.7);
      doc.rect(m.x - 0.6, y - 1.6, 9.2, 9.2);
      doc.setLineWidth(0.35);
    }
  }

  y += 9;
  drawCheck(left, y, voucher.specialRequirementsFlag);
  doc.text('SPECIAL REQUIREMENTS', left + 9, y + 4.2);

  y += 9;
  const reqLines = doc.splitTextToSize(voucher.specialRequirements || '', right - left - 4);
  for (let i = 0; i < 4; i++) {
    doc.setDrawColor(100, 116, 139);
    doc.line(left + 6, y + i * 6.5, right, y + i * 6.5);
    if (reqLines[i]) {
      doc.text(reqLines[i], left + 7, y + i * 6.5 - 1.5);
    }
  }

  y += 28;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(4, y, pageWidth - 4, y);

  y += 5;
  doc.text('ABOVE REQUEST', left, y + 4);
  drawCheck(54, y, voucher.requestStatus === 'CONFIRMED');
  doc.text('CONFIRMED', 61.5, y + 4);
  drawCheck(91, y, voucher.requestStatus === 'CANCELLED');
  doc.text('CANCELLED', 98.5, y + 4);
  drawCheck(127, y, voucher.requestStatus === 'WAITLISTED');
  doc.text('WAITLISTED', 134.5, y + 4);
  drawCheck(163, y, voucher.requestStatus === 'AMENDED');
  doc.text('AMENDED', 170.5, y + 4);

  y += 12;
  doc.text(`SIGNED:   ${voucher.signedBy || '____________________________'}`, left, y);
  doc.text('AUTHORIZED SIGNATURE', 142, y + 2);

  y += 9;
  doc.text(`COMPANY:  ${voucher.company || '____________________________'}`, left, y);
  doc.line(134, y + 2, right, y + 2);

  y += 8;
  const confDateLabel = voucher.confirmationRef
    ? `${voucher.confirmationDate || '-'}  (Ref: ${voucher.confirmationRef})`
    : voucher.confirmationDate || '____________________________';
  doc.text(`DATE:     ${confDateLabel}`, left, y);
  doc.setFont('times', 'bold');
  doc.text(`FOR ${tenant.name.toUpperCase()}`, 134, y);

  doc.setLineWidth(0.6);
  doc.rect(4, 274, pageWidth - 8, 12);
  doc.setFont('times', 'bold');
  doc.setFontSize(8.5);
  doc.text(edition === 'WHITE' ? '[X] WHITE – HOTEL' : 'WHITE – HOTEL', 24, 281);
  doc.text(edition === 'BLUE' ? '[X] BLUE – HOTEL/ACCOUNTS' : 'BLUE – HOTEL/ACCOUNTS', 82, 281);
  doc.text(edition === 'YELLOW' ? '[X] YELLOW – TOUR OPERATOR' : 'YELLOW – TOUR OPERATOR', 145, 281);
}

export async function exportVoucherToPdf(
  voucher: Voucher,
  tenant: Tenant,
  triplicateSet = false
): Promise<void> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const voucherLogoSrc = getTenantLogoPath(tenant.id, tenant.logoUrl);
  const logoData = voucherLogoSrc.startsWith('data:image/')
    ? voucherLogoSrc
    : await loadImageAsDataUrl(voucherLogoSrc);

  const safeVNo = voucher.voucherNo.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (triplicateSet) {
    renderVoucherPage(doc, voucher, tenant, logoData, 'WHITE');
    doc.addPage();
    renderVoucherPage(doc, voucher, tenant, logoData, 'BLUE');
    doc.addPage();
    renderVoucherPage(doc, voucher, tenant, logoData, 'YELLOW');
    doc.save(`Voucher_${safeVNo}_Triplicate_Set.pdf`);
  } else {
    renderVoucherPage(doc, voucher, tenant, logoData, voucher.copyEdition);
    doc.save(`Voucher_${safeVNo}_${voucher.copyEdition}.pdf`);
  }
}

export async function exportStatementToPdf(
  tenant: Tenant,
  contact: Contact,
  entries: LedgerEntry[],
  currency: CurrencyCode,
  dateFrom: string,
  dateTo: string
): Promise<void> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const stmtLogoSrc = getTenantLogoPath(tenant.id, tenant.logoUrl);
  const logoData = stmtLogoSrc.startsWith('data:image/')
    ? stmtLogoSrc
    : await loadImageAsDataUrl(stmtLogoSrc);

  const left = 18;
  const right = 192;

  if (logoData) {
    doc.addImage(logoData, pdfImageFormat(logoData), left, 14, 20, 20);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(`${tenant.name} — Account Statement`, 44, 22);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${tenant.poBoxAddress} · Tel: ${tenant.phone} · PIN: ${tenant.taxPin || '-'}`, 44, 28);
  doc.line(left, 38, right, 38);

  let y = 46;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`${contact.type === 'client' ? 'Client / Agent' : 'Supplier'}: ${contact.name}`, left, y);
  doc.setFont('helvetica', 'normal');
  doc.text(`Period: ${dateFrom || 'Inception'} to ${dateTo || 'Present'} (${currency})`, right, y, { align: 'right' });

  y += 6;
  doc.setFontSize(9);
  doc.text(`Email: ${contact.email || '-'} · Address: ${contact.address || '-'}`, left, y);
  y += 8;

  doc.setFillColor(241, 245, 249);
  doc.rect(left, y, right - left, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.text('Date', left + 2, y + 5.5);
  doc.text('Ref', left + 26, y + 5.5);
  doc.text('Description', left + 54, y + 5.5);
  doc.text('Debit', 142, y + 5.5, { align: 'right' });
  doc.text('Credit', 166, y + 5.5, { align: 'right' });
  doc.text('Balance', right - 2, y + 5.5, { align: 'right' });
  y += 8;

  doc.setFont('helvetica', 'normal');
  for (const row of entries) {
    if (y > 265) {
      doc.addPage();
      y = 20;
    }
    doc.text(row.date, left + 2, y + 5);
    doc.text(row.reference.slice(0, 14), left + 26, y + 5);
    doc.text(row.description.slice(0, 32), left + 54, y + 5);
    doc.text(row.debit > 0 ? row.debit.toFixed(2) : '-', 142, y + 5, { align: 'right' });
    doc.text(row.credit > 0 ? row.credit.toFixed(2) : '-', 166, y + 5, { align: 'right' });
    doc.text(row.runningBalance.toFixed(2), right - 2, y + 5, { align: 'right' });
    doc.setDrawColor(226, 232, 240);
    doc.line(left, y + 7.5, right, y + 7.5);
    y += 7.5;
  }

  const closing = entries.length > 0 ? entries[entries.length - 1].runningBalance : 0;
  y += 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(`Closing Balance (${currency}): ${formatMoney(closing, currency)}`, right, y, { align: 'right' });

  doc.save(`Statement_${contact.name.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`);
}

export async function exportLpoToPdf(lpo: LocalPurchaseOrder, tenant: Tenant): Promise<void> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const lpoLogoSrc = getTenantLogoPath(tenant.id, tenant.logoUrl);
  const logoData = lpoLogoSrc.startsWith('data:image/')
    ? lpoLogoSrc
    : await loadImageAsDataUrl(lpoLogoSrc);

  const pageWidth = 210;
  const left = 18;
  const right = pageWidth - 18;

  if (logoData) {
    doc.addImage(logoData, pdfImageFormat(logoData), left, 14, 22, 22);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(15, 23, 42);
  doc.text(tenant.name || 'Tours & Travels Agency Operations', 46, 22);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`${tenant.poBoxAddress || '-'} · Tel: ${tenant.phone || '-'}`, 46, 28);
  doc.text(`Email: ${tenant.email || '-'} · Tax PIN: ${tenant.taxPin || '-'}`, 46, 33);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(6, 95, 70);
  doc.text(
    lpo.category === 'client_lpo' ? 'CLIENT LPO RECORD' : 'LOCAL PURCHASE ORDER',
    right,
    22,
    { align: 'right' }
  );
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`LPO No: ${lpo.lpoNo}`, right, 28.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Status: ${lpo.status} · Unit: ${lpo.branchCode || 'ATS'}`, right, 33.5, { align: 'right' });

  doc.setDrawColor(203, 213, 225);
  doc.line(left, 40, right, 40);

  let y = 48;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(lpo.category === 'client_lpo' ? 'Client / Issuing Organization:' : 'Vendor / Supplier:', left, y);
  doc.text('Order & Delivery Details:', 115, y);

  y += 5.5;
  doc.setFont('helvetica', 'bold');
  doc.text(lpo.contactName || '-', left, y);
  doc.setFont('helvetica', 'normal');
  doc.text(`Issue Date: ${lpo.issueDate || '-'}`, 115, y);

  y += 5;
  doc.setFontSize(9);
  doc.text(`Email: ${lpo.contactEmail || '-'}`, left, y);
  doc.text(`Required / Service Date: ${lpo.requiredDate || '-'}`, 115, y);

  y += 5;
  doc.text(`Phone: ${lpo.contactPhone || '-'}`, left, y);
  doc.text(`Valid Until: ${lpo.validUntil || '-'}`, 115, y);

  y += 5;
  const addrLines = doc.splitTextToSize(lpo.contactAddress || '-', 88);
  doc.text(addrLines, left, y);
  doc.text(`Booking Ref: ${lpo.bookingRef || '-'}`, 115, y);
  doc.text(`Payment Terms: ${lpo.paymentTerms || '-'}`, 115, y + 5);

  y += Math.max(12, addrLines.length * 4.5 + 4);

  // Table header
  doc.setFillColor(241, 245, 249);
  doc.rect(left, y, right - left, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('#', left + 2, y + 5.5);
  doc.text('Item / Service Description', left + 10, y + 5.5);
  doc.text('Qty', 124, y + 5.5, { align: 'right' });
  doc.text('Unit Rate', 148, y + 5.5, { align: 'right' });
  doc.text('Tax %', 164, y + 5.5, { align: 'right' });
  doc.text('Line Total', right - 2, y + 5.5, { align: 'right' });
  y += 8;

  doc.setFont('helvetica', 'normal');
  lpo.lineItems.forEach((item, idx) => {
    const descText = item.serviceDates ? `${item.description} (${item.serviceDates})` : item.description;
    const wrapped = doc.splitTextToSize(descText || '-', 95);
    const rowHeight = Math.max(8, wrapped.length * 4.5 + 3);
    if (y + rowHeight > 255) {
      doc.addPage();
      y = 20;
    }
    doc.text(String(idx + 1), left + 2, y + 5);
    doc.text(wrapped, left + 10, y + 5);
    doc.text(String(item.qty), 124, y + 5, { align: 'right' });
    doc.text(formatMoney(item.unitPrice, lpo.currency), 148, y + 5, { align: 'right' });
    doc.text(`${item.taxRate || 0}%`, 164, y + 5, { align: 'right' });
    doc.text(formatMoney(item.amount, lpo.currency), right - 2, y + 5, { align: 'right' });

    doc.setDrawColor(226, 232, 240);
    doc.line(left, y + rowHeight, right, y + rowHeight);
    y += rowHeight;
  });

  y += 6;
  doc.setFontSize(9.5);
  doc.text(`Subtotal:`, 148, y, { align: 'right' });
  doc.text(formatMoney(lpo.subtotal, lpo.currency), right - 2, y, { align: 'right' });
  y += 5.5;
  doc.text(`Tax Total:`, 148, y, { align: 'right' });
  doc.text(formatMoney(lpo.taxTotal, lpo.currency), right - 2, y, { align: 'right' });
  y += 6.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Total LPO Value (${lpo.currency}):`, 148, y, { align: 'right' });
  doc.text(formatMoney(lpo.totalAmount, lpo.currency), right - 2, y, { align: 'right' });

  if (lpo.notes || lpo.termsAndConditions) {
    y += 12;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text('Instructions & Terms:', left, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const noteText = [lpo.notes, lpo.termsAndConditions].filter(Boolean).join('\n');
    const noteLines = doc.splitTextToSize(noteText, right - left);
    doc.text(noteLines, left, y);
    y += noteLines.length * 4.5 + 8;
  } else {
    y += 14;
  }

  if (y > 260) {
    doc.addPage();
    y = 30;
  }
  doc.setDrawColor(148, 163, 184);
  doc.line(left, y + 10, left + 65, y + 10);
  doc.line(right - 65, y + 10, right, y + 10);
  doc.setFontSize(8.5);
  doc.text(`Authorized By: ${lpo.authorizedBy || 'Procurement Desk'}`, left, y + 15);
  doc.text('Vendor / Supplier Acceptance & Stamp', right - 65, y + 15);

  doc.save(`${lpo.lpoNo.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}
