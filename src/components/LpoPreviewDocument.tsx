import React from 'react';
import { formatMoney, LocalPurchaseOrder, Tenant } from '../types';
import { getTenantLogoPath } from '../utils/pdfExport';

interface LpoPreviewDocumentProps {
  lpo: LocalPurchaseOrder;
  tenant: Tenant;
}

export const LpoPreviewDocument: React.FC<LpoPreviewDocumentProps> = ({ lpo, tenant }) => {
  const isClientLpo = lpo.category === 'client_lpo';

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-8 max-w-4xl mx-auto text-slate-900 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-6 pb-6 border-b border-slate-200">
        <div className="flex items-start gap-4 min-w-0">
          <img
            src={getTenantLogoPath(tenant.id, tenant.logoUrl)}
            alt={tenant.name}
            referrerPolicy="no-referrer"
            className="w-14 h-14 rounded-md object-contain border border-slate-200 p-1 bg-white shrink-0"
          />
          <div className="space-y-0.5 min-w-0">
            <h2 className="text-xl font-bold text-slate-950 font-display">{tenant.name}</h2>
            <p className="text-xs text-slate-600">{tenant.poBoxAddress}</p>
            <p className="text-xs text-slate-600">
              Tel: {tenant.phone} · Email: {tenant.email}
            </p>
            {tenant.taxPin && (
              <p className="text-xs text-slate-500 font-mono-nums">Tax PIN: {tenant.taxPin}</p>
            )}
          </div>
        </div>

        <div className="text-right space-y-1">
          <div className="text-xs font-bold uppercase tracking-wider text-emerald-800">
            {isClientLpo ? 'Client LPO Reference Order' : 'Local Purchase Order'}
          </div>
          <div className="text-2xl font-bold font-mono-nums text-slate-950">{lpo.lpoNo}</div>
          <div className="text-xs text-slate-600">
            Status: <span className="font-semibold text-slate-900">{lpo.status}</span> · Unit:{' '}
            <span className="font-mono-nums font-semibold">{lpo.branchCode || 'ATS'}</span>
          </div>
        </div>
      </div>

      {/* Parties & Metadata */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
        <div className="bg-stone-50 border border-slate-200 rounded-lg p-4 space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {isClientLpo ? 'Issuing Client / Partner Agency' : 'To Supplier / Service Provider'}
          </div>
          <div className="text-sm font-bold text-slate-950">{lpo.contactName || '—'}</div>
          {lpo.contactAddress && <div className="text-slate-600">{lpo.contactAddress}</div>}
          <div className="text-slate-600">
            {lpo.contactEmail && <span>{lpo.contactEmail}</span>}
            {lpo.contactEmail && lpo.contactPhone && <span> · </span>}
            {lpo.contactPhone && <span className="font-mono-nums">{lpo.contactPhone}</span>}
          </div>
        </div>

        <div className="bg-stone-50 border border-slate-200 rounded-lg p-4 grid grid-cols-2 gap-y-2 gap-x-4">
          <div>
            <div className="text-[11px] text-slate-500">Issue Date</div>
            <div className="font-mono-nums font-semibold text-slate-900">{lpo.issueDate || '—'}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Service / Required Date</div>
            <div className="font-mono-nums font-semibold text-slate-900">{lpo.requiredDate || '—'}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Valid Until</div>
            <div className="font-mono-nums font-semibold text-slate-900">{lpo.validUntil || '—'}</div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Booking Ref</div>
            <div className="font-mono-nums font-semibold text-slate-900">{lpo.bookingRef || '—'}</div>
          </div>
          <div className="col-span-2">
            <div className="text-[11px] text-slate-500">Payment Terms</div>
            <div className="font-medium text-slate-900">{lpo.paymentTerms || 'Standard Net Terms'}</div>
          </div>
        </div>
      </div>

      {/* Line Items Table */}
      <div className="border border-slate-200 rounded-lg overflow-hidden">
        <table className="w-full text-xs">
          <thead className="bg-slate-100 text-slate-700 border-b border-slate-200">
            <tr>
              <th className="text-left py-2.5 px-3 w-10">#</th>
              <th className="text-left py-2.5 px-3">Service / Item Description</th>
              <th className="text-right py-2.5 px-3">Qty</th>
              <th className="text-right py-2.5 px-3">Unit Rate</th>
              <th className="text-right py-2.5 px-3">Tax %</th>
              <th className="text-right py-2.5 px-3">Line Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lpo.lineItems.map((line, i) => (
              <tr key={i}>
                <td className="py-2.5 px-3 font-mono-nums text-slate-500">{i + 1}</td>
                <td className="py-2.5 px-3">
                  <div className="font-medium text-slate-900">{line.description || '—'}</div>
                  {line.serviceDates && (
                    <div className="text-[11px] text-slate-500 font-mono-nums mt-0.5">
                      Dates: {line.serviceDates}
                    </div>
                  )}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-nums">{line.qty}</td>
                <td className="py-2.5 px-3 text-right font-mono-nums">
                  {formatMoney(line.unitPrice, lpo.currency)}
                </td>
                <td className="py-2.5 px-3 text-right font-mono-nums">{line.taxRate || 0}%</td>
                <td className="py-2.5 px-3 text-right font-mono-nums font-semibold text-slate-950">
                  {formatMoney(line.amount, lpo.currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Totals */}
      <div className="flex flex-wrap justify-between items-start gap-6">
        <div className="flex-1 min-w-[260px] space-y-3 text-xs">
          {lpo.notes && (
            <div>
              <div className="font-semibold text-slate-800 mb-0.5">Special Instructions / Notes</div>
              <div className="text-slate-600 whitespace-pre-line">{lpo.notes}</div>
            </div>
          )}
          {lpo.termsAndConditions && (
            <div>
              <div className="font-semibold text-slate-800 mb-0.5">Terms &amp; Conditions</div>
              <div className="text-slate-600 whitespace-pre-line">{lpo.termsAndConditions}</div>
            </div>
          )}
        </div>

        <div className="w-full sm:w-72 bg-stone-50 border border-slate-200 rounded-lg p-4 space-y-2 text-xs">
          <div className="flex justify-between text-slate-600">
            <span>Subtotal</span>
            <span className="font-mono-nums">{formatMoney(lpo.subtotal, lpo.currency)}</span>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>Tax / VAT</span>
            <span className="font-mono-nums">{formatMoney(lpo.taxTotal, lpo.currency)}</span>
          </div>
          <div className="pt-2 border-t border-slate-200 flex justify-between text-sm font-bold text-slate-950">
            <span>Grand Total ({lpo.currency})</span>
            <span className="font-mono-nums text-emerald-800">
              {formatMoney(lpo.totalAmount, lpo.currency)}
            </span>
          </div>
          {lpo.fxRateToBase !== 1 && (
            <div className="text-[11px] text-slate-500 font-mono-nums text-right">
              FX Rate: 1 {lpo.currency} = {lpo.fxRateToBase} {tenant.currency}
            </div>
          )}
        </div>
      </div>

      {/* Signatures */}
      <div className="grid grid-cols-2 gap-8 pt-10 text-xs text-slate-600">
        <div className="border-t border-slate-300 pt-2">
          <div className="font-semibold text-slate-900">Authorized By: {lpo.authorizedBy || 'Procurement Desk'}</div>
          <div>{tenant.name}</div>
        </div>
        <div className="border-t border-slate-300 pt-2 text-right">
          <div className="font-semibold text-slate-900">Vendor Acceptance &amp; Official Stamp</div>
          <div>Date &amp; Signature</div>
        </div>
      </div>
    </div>
  );
};
