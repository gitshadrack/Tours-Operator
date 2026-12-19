import React, { useMemo } from 'react';
import {
  formatMoney,
  formatPaymentMethodLabel,
  getInvoicePaymentInstallments,
  Invoice,
  Payment,
} from '../types';
import { getTenantLogoPath } from '../utils/pdfExport';

interface InvoicePreviewDocumentProps {
  invoice: Invoice;
  baseCurrency?: string;
  payments?: Payment[];
  fallbackLogoUrl?: string | null;
}

export const InvoicePreviewDocument: React.FC<InvoicePreviewDocumentProps> = ({
  invoice,
  baseCurrency,
  payments = [],
  fallbackLogoUrl,
}) => {
  const balanceDue = Math.max(0, invoice.totalDue - invoice.paidAmount);
  const showFx = Boolean(invoice.fxRateToBase && invoice.fxRateToBase !== 1 && baseCurrency && baseCurrency !== invoice.currency);
  const computedSubtotal =
    typeof invoice.subtotal === 'number'
      ? invoice.subtotal
      : Number(invoice.lineItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0).toFixed(2));
  const computedTax =
    typeof invoice.taxAmount === 'number'
      ? invoice.taxAmount
      : Math.max(0, Number((invoice.totalDue - computedSubtotal).toFixed(2)));
  const showTax = computedTax > 0.005 || Boolean(invoice.taxEnabled && (invoice.taxRate || 0) > 0);
  const installments = useMemo(
    () => getInvoicePaymentInstallments(invoice, payments),
    [invoice, payments]
  );

  return (
    <div className="print-document bg-white border border-slate-200 rounded-lg p-8 md:p-10 text-slate-900 shadow-xs max-w-[780px] mx-auto">
      {/* Header matching Advance_INV_-__2090_2dee23ef.pdf */}
      <div className="flex items-start gap-5 pb-5 border-b border-slate-200">
        <div className="w-20 h-20 shrink-0 flex items-center justify-center bg-white">
          <img
            src={getTenantLogoPath(invoice.tenantId, invoice.agencySnapshot?.logoUrl || fallbackLogoUrl)}
            alt={`${invoice.agencySnapshot.name} emblem`}
            referrerPolicy="no-referrer"
            className="w-20 h-20 object-contain"
          />
        </div>
        <div className="flex-1 text-center pr-8">
          <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-950 font-display">
            {invoice.agencySnapshot.name || 'Tours & Travels Agency'}
          </h2>
          <p className="text-xs text-slate-700 mt-1">
            {invoice.agencySnapshot.address || '-'}
          </p>
          <p className="text-xs text-slate-700">
            Telephone: {invoice.agencySnapshot.phone || '-'}
          </p>
          <p className="text-xs text-slate-700">
            {invoice.agencySnapshot.email || '-'}
          </p>
        </div>
      </div>

      {/* Metadata Fields */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-8 mt-6 text-sm">
        <div className="flex items-baseline gap-2">
          <span className="font-bold w-24 shrink-0">Date:</span>
          <span className="font-mono-nums text-slate-800">{invoice.issueDate || '-'}</span>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="font-bold w-28 shrink-0">{invoice.invoiceType || 'Advance'} No:</span>
          <span className="font-mono-nums font-semibold text-slate-950">
            {invoice.invoiceNo}
            {(invoice.version || 1) > 1 ? ` (Rev ${invoice.version})` : ''}
          </span>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="font-bold w-24 shrink-0">LPO No:</span>
          <span className="font-mono-nums text-slate-800">
            {invoice.lpoNo || '-'} · Unit {invoice.branchCode || 'ATS'}
          </span>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="font-bold w-28 shrink-0">Due Date:</span>
          <span className="font-mono-nums text-slate-800">{invoice.dueDate || '-'}</span>
        </div>
      </div>

      {showFx && (
        <div className="mt-3 text-xs font-mono-nums text-slate-600 bg-stone-50 border border-slate-200 rounded px-3 py-1.5 inline-block">
          FX Rate: 1 {invoice.currency} = {invoice.fxRateToBase} {baseCurrency} · Base Equiv:{' '}
          {formatMoney(invoice.totalDue * (invoice.fxRateToBase || 1), baseCurrency as any)}
        </div>
      )}

      <div className="mt-5 space-y-2.5 text-sm">
        <div className="flex items-baseline gap-2">
          <span className="font-bold w-24 shrink-0">Name:</span>
          <span className="font-medium text-slate-900">{invoice.customerName || '-'}</span>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="font-bold w-24 shrink-0">Email:</span>
          <span className="text-slate-700">{invoice.customerEmail || '-'}</span>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="font-bold w-24 shrink-0">Address:</span>
          <span className="text-slate-700 whitespace-pre-line">{invoice.customerAddress || '-'}</span>
        </div>
      </div>

      {/* Service Rendered */}
      <div className="mt-6">
        <p className="text-sm font-bold text-slate-900 mb-1.5">Service rendered:</p>
        <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line mb-4">
          {invoice.serviceRenderedSummary || 'Safari & Tour Services'}
        </p>

        <div className="border border-slate-200 rounded-md overflow-hidden">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-700">
                <th className="text-left font-semibold py-2.5 px-3">Description</th>
                <th className="text-right font-semibold py-2.5 px-3 w-16">Qty</th>
                <th className="text-right font-semibold py-2.5 px-3 w-28">Rate ({invoice.currency})</th>
                <th className="text-right font-semibold py-2.5 px-3 w-32">Amount ({invoice.currency})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoice.lineItems.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-4 px-3 text-center text-slate-400 text-xs">
                    No line items added yet
                  </td>
                </tr>
              ) : (
                invoice.lineItems.map((item, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 px-3 text-slate-800">{item.description || '-'}</td>
                    <td className="py-2.5 px-3 text-right font-mono-nums text-slate-700">{item.qty}</td>
                    <td className="py-2.5 px-3 text-right font-mono-nums text-slate-700">
                      {item.rate.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-nums font-medium text-slate-900">
                      {item.amount.toFixed(2)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Totals */}
      <div className="mt-8 flex flex-col items-end space-y-2">
        {showTax && (
          <div className="w-full max-w-xs space-y-1 text-xs text-slate-600 pb-1">
            <div className="flex items-center justify-between">
              <span>Subtotal</span>
              <span className="font-mono-nums">{formatMoney(computedSubtotal, invoice.currency)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span>VAT / Tax ({invoice.taxRate || 0}%)</span>
              <span className="font-mono-nums">{formatMoney(computedTax, invoice.currency)}</span>
            </div>
          </div>
        )}
        <div className="w-full max-w-xs flex items-center justify-between text-sm font-bold text-slate-950 pt-2 border-t border-slate-200">
          <span>TOTAL DUE ({invoice.currency})</span>
          <span className="font-mono-nums text-base">{formatMoney(invoice.totalDue, invoice.currency)}</span>
        </div>
        {invoice.paidAmount > 0 && (
          <>
            <div className="w-full max-w-xs flex items-center justify-between text-xs text-emerald-700">
              <span>
                Amount Paid{installments.length > 0 ? ` (${installments.length} installment${installments.length === 1 ? '' : 's'})` : ''}
              </span>
              <span className="font-mono-nums font-medium">
                {formatMoney(invoice.paidAmount, invoice.currency)}
              </span>
            </div>
            <div className="w-full max-w-xs flex items-center justify-between text-sm font-semibold text-slate-900 pt-1 border-t border-slate-200">
              <span>Balance Due ({invoice.currency})</span>
              <span className="font-mono-nums">{formatMoney(balanceDue, invoice.currency)}</span>
            </div>
          </>
        )}
      </div>

      {/* Payment Bits / Installment Schedule */}
      {installments.length > 0 && (
        <div className="mt-8 pt-5 border-t border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              Payment Installments Received ({installments.length})
            </h4>
            <span className="text-[11px] font-mono-nums text-slate-500">
              Chronological Date &amp; Time Audit
            </span>
          </div>
          <div className="border border-slate-200 rounded-md overflow-hidden">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="text-left font-semibold py-2 px-2.5">#</th>
                  <th className="text-left font-semibold py-2 px-2.5">Date &amp; Time</th>
                  <th className="text-left font-semibold py-2 px-2.5">Receipt / Ref</th>
                  <th className="text-left font-semibold py-2 px-2.5">Method &amp; Notes</th>
                  <th className="text-right font-semibold py-2 px-2.5">Amount Paid</th>
                  <th className="text-right font-semibold py-2 px-2.5">Balance After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {installments.map((row) => (
                  <tr key={row.payment.id}>
                    <td className="py-2 px-2.5 font-mono-nums text-slate-500">{row.installmentNumber}</td>
                    <td className="py-2 px-2.5 font-mono-nums text-slate-800 whitespace-nowrap">
                      {row.timestampLabel}
                    </td>
                    <td className="py-2 px-2.5 font-mono-nums text-slate-900">
                      <div className="font-medium">{row.payment.receiptNo || '-'}</div>
                      <div className="text-[11px] text-slate-500">{row.payment.reference}</div>
                    </td>
                    <td className="py-2 px-2.5 text-slate-700">
                      <div>{formatPaymentMethodLabel(row.payment.method)}</div>
                      {row.payment.notes && (
                        <div className="text-[11px] text-slate-500">{row.payment.notes}</div>
                      )}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono-nums font-semibold text-emerald-800 whitespace-nowrap">
                      {formatMoney(row.allocatedAmount, invoice.currency)}
                    </td>
                    <td className="py-2 px-2.5 text-right font-mono-nums text-slate-800 whitespace-nowrap">
                      {formatMoney(row.remainingAfter, invoice.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Signature */}
      <div className="mt-10 flex justify-end">
        <div className="pt-8 w-60 text-center">
          <div className="border-t border-slate-900 pt-1.5 text-xs font-bold text-slate-900">
            {invoice.agencySnapshot.legalName || invoice.agencySnapshot.name || 'Authorized Signatory'}
          </div>
        </div>
      </div>
    </div>
  );
};
