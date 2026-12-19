import React from 'react';
import { Tenant, Voucher } from '../types';
import { getTenantLogoPath } from '../utils/pdfExport';

interface VoucherPreviewDocumentProps {
  voucher: Voucher;
  tenant: Tenant;
}

export const VoucherPreviewDocument: React.FC<VoucherPreviewDocumentProps> = ({ voucher, tenant }) => {
  const brandWords = (tenant.name || 'Tours & Travels Agency').split(' ');
  const topTitle = brandWords[0] || 'Tours';
  const subTitle = brandWords.slice(1).join(' ') || 'Travels & Operations';

  const paperTone =
    voucher.copyEdition === 'BLUE'
      ? 'bg-sky-50/70'
      : voucher.copyEdition === 'YELLOW'
      ? 'bg-amber-50/70'
      : 'bg-white';

  const reqLines = (voucher.specialRequirements || '').split('\n');

  return (
    <div className={`print-document ${paperTone} border border-slate-300 rounded-lg p-6 md:p-8 text-slate-950 shadow-xs max-w-[780px] mx-auto font-serif`}>
      {/* Centered Header matching Voucher_2_726e25b4.pdf */}
      <div className="text-center pb-4">
        <div className="text-xl font-bold font-sans tracking-tight">{topTitle}</div>
        <div className="w-16 h-16 mx-auto my-1 bg-white rounded-sm flex items-center justify-center">
          <img
            src={getTenantLogoPath(tenant.id, tenant.logoUrl)}
            alt={`${tenant.name} emblem`}
            referrerPolicy="no-referrer"
            className="w-16 h-16 object-contain"
          />
        </div>
        <div className="text-sm font-bold">{subTitle}</div>
        <div className="text-xs text-slate-800">{tenant.voucherAddress || tenant.poBoxAddress}</div>
        <div className="text-xs text-slate-800">
          Tel: {tenant.phone}. E-mail: {tenant.email}
        </div>
      </div>

      {/* Top Metadata Block */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 text-xs mt-2">
        <div className="space-y-2">
          <div className="flex items-start gap-2">
            <span className="font-semibold w-20 shrink-0">TO</span>
            <span className="border-b border-dotted border-slate-600 flex-1 min-h-[18px] whitespace-pre-line">
              {voucher.toRecipient || ' '}
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-semibold w-20 shrink-0">UNIT</span>
            <span className="border-b border-dotted border-slate-600 flex-1 min-h-[16px]">
              {voucher.unit || voucher.branchCode}
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-semibold w-20 shrink-0">FAVOUR OF</span>
            <span className="border-b border-dotted border-slate-600 flex-1 min-h-[16px] font-semibold">
              {voucher.favourOf}
            </span>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-baseline gap-2 pt-3">
            <span className="font-bold">VOUCHER NO.</span>
            <span className="font-mono-nums font-bold text-sm">
              {voucher.voucherNo}
              {(voucher.version || 1) > 1 ? ` (Rev ${voucher.version})` : ''}
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-semibold w-14 shrink-0">ATS</span>
            <span className="border-b border-dotted border-slate-600 flex-1 min-h-[16px]">
              {voucher.ats || voucher.branchCode}
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-semibold w-14 shrink-0">DATES</span>
            <span className="border-b border-dotted border-slate-600 flex-1 min-h-[16px]">
              {voucher.datesLabel || `${voucher.nights} Nights`}
            </span>
          </div>
        </div>
      </div>

      {/* Action Checkboxes: RESERVE | AMEND | CANCEL */}
      <div className="flex flex-wrap items-center justify-center gap-6 my-5 font-sans">
        {(['RESERVE', 'AMEND', 'CANCEL'] as const).map((action) => {
          const checked = voucher.actionType === action;
          return (
            <div key={action} className="flex items-stretch border border-slate-900 text-xs">
              <span className="px-3 py-1.5 font-medium tracking-wide">{action}</span>
              <span className="w-8 border-l border-slate-900 flex items-center justify-center font-bold">
                {checked ? 'X' : ''}
              </span>
            </div>
          );
        })}
      </div>

      {/* Date Required & Cancelled/Amended From */}
      <div className="border-t-2 border-slate-900 py-3 grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
        <div className="space-y-2.5">
          <div className="font-semibold">
            DATE REQUIRED {voucher.nights > 0 ? `(${voucher.nights} NIGHTS)` : ''}
          </div>
          <div className="flex items-baseline gap-3">
            <span className="w-8">IN</span>
            <span className="border-b border-slate-700 flex-1 font-mono-nums">
              {voucher.dateRequiredIn || ' '}
            </span>
          </div>
          <div className="flex items-baseline gap-3">
            <span className="w-8">OUT</span>
            <span className="border-b border-slate-700 flex-1 font-mono-nums">
              {voucher.dateRequiredOut || ' '}
            </span>
          </div>
        </div>
        <div className="space-y-2.5">
          <div className="font-semibold">CANCELLED / AMENDED FROM</div>
          <div className="flex items-baseline gap-3">
            <span className="w-8">IN</span>
            <span className="border-b border-slate-700 flex-1 font-mono-nums">
              {voucher.amendedFromIn || ' '}
            </span>
          </div>
          <div className="flex items-baseline gap-3">
            <span className="w-8">OUT</span>
            <span className="border-b border-slate-700 flex-1 font-mono-nums">
              {voucher.amendedFromOut || ' '}
            </span>
          </div>
        </div>
      </div>

      {/* Accommodation Required & Cancelled/Amended From */}
      <div className="border-t-2 border-slate-900 py-3 grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
        <div className="space-y-2">
          <div className="font-semibold">ACCOMMODATION REQUIRED</div>
          <div className="flex items-baseline gap-2">
            <span className="w-32 shrink-0">SINGLE (SGL) WB</span>
            <span className="border-b border-slate-700 flex-1 font-mono-nums">{voucher.singleWb}</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="w-32 shrink-0">TWIN (TWN) WB</span>
            <span className="border-b border-slate-700 flex-1 font-mono-nums">{voucher.twinWb}</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="w-32 shrink-0">DOUBLE (DBL) WB</span>
            <span className="border-b border-slate-700 flex-1 font-mono-nums">{voucher.doubleWb}</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="w-32 shrink-0">TRIPLE (TRP) WB</span>
            <span className="border-b border-slate-700 flex-1 font-mono-nums">{voucher.tripleWb}</span>
          </div>
        </div>

        <div className="space-y-2">
          <div className="font-semibold">CANCELLED / AMENDED FROM</div>
          <div className="flex items-baseline gap-2">
            <span className="w-32 shrink-0">SINGLE (SGL) WB</span>
            <span className="border-b border-slate-700 flex-1 font-mono-nums">{voucher.amendedSingleWb}</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="w-32 shrink-0">TWIN (TWN) WB</span>
            <span className="border-b border-slate-700 flex-1 font-mono-nums">{voucher.amendedTwinWb}</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="w-32 shrink-0">DOUBLE (DBL) WB</span>
            <span className="border-b border-slate-700 flex-1 font-mono-nums">{voucher.amendedDoubleWb}</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="w-32 shrink-0">TRIPLE (TRP) WB</span>
            <span className="border-b border-slate-700 flex-1 font-mono-nums">{voucher.amendedTripleWb}</span>
          </div>
        </div>
      </div>

      {/* Billing & Meal Plan Checkboxes */}
      <div className="border-t-2 border-slate-900 py-3 space-y-2.5 text-xs">
        <div className="flex items-center gap-3">
          <span className="w-5 h-5 border border-slate-900 flex items-center justify-center font-sans font-bold shrink-0">
            {voucher.chargeAloha ? 'X' : ''}
          </span>
          <span>CHARGE {tenant.name.toUpperCase()}</span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="w-5 h-5 border border-slate-900 flex items-center justify-center font-sans font-bold shrink-0">
              {voucher.extrasDirectCash ? 'X' : ''}
            </span>
            <span>{voucher.customBillingClause || tenant.defaultClause || 'ALL EXTRAS TO BE PAID DIRECT IN CASH BY CLIENT(S)'}</span>
          </div>
          <div className="flex items-center gap-2 font-sans">
            {(['BB', 'HB', 'FB', 'AI'] as const).map((meal) => (
              <span
                key={meal}
                className={`w-8 h-8 border flex items-center justify-center text-xs ${
                  voucher.mealPlan === meal
                    ? 'border-2 border-slate-950 font-bold bg-slate-900 text-white'
                    : 'border-slate-800 text-slate-800'
                }`}
              >
                {meal}
              </span>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3 pt-1">
          <span className="w-5 h-5 border border-slate-900 flex items-center justify-center font-sans font-bold shrink-0">
            {voucher.specialRequirementsFlag ? 'X' : ''}
          </span>
          <span>SPECIAL REQUIREMENTS</span>
        </div>

        <div className="pl-8 space-y-2 pt-1">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="border-b border-slate-700 min-h-[20px] text-xs leading-5">
              {reqLines[idx] || ''}
            </div>
          ))}
        </div>
      </div>

      {/* Confirmation Footer */}
      <div className="border-t-2 border-slate-900 pt-3 mt-2 text-xs space-y-3">
        <div className="flex flex-wrap items-center gap-5">
          <span className="font-semibold">ABOVE REQUEST</span>
          {(['CONFIRMED', 'CANCELLED', 'WAITLISTED', 'AMENDED'] as const).map((st) => (
            <span key={st} className="inline-flex items-center gap-1.5">
              <span className="w-4 h-4 border border-slate-900 flex items-center justify-center font-sans font-bold">
                {voucher.requestStatus === st ? 'X' : ''}
              </span>
              <span>{st}</span>
            </span>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-2">
          <div className="space-y-2.5">
            <div className="flex items-baseline gap-2">
              <span className="w-20 shrink-0">SIGNED</span>
              <span className="border-b border-slate-700 flex-1">{voucher.signedBy}</span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="w-20 shrink-0">COMPANY</span>
              <span className="border-b border-slate-700 flex-1">{voucher.company}</span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="w-20 shrink-0">DATE</span>
              <span className="border-b border-slate-700 flex-1 font-mono-nums">
                {voucher.confirmationDate}
                {voucher.confirmationRef ? ` · Ref: ${voucher.confirmationRef}` : ''}
              </span>
            </div>
          </div>

          <div className="flex flex-col justify-between items-center text-center pt-1">
            <div className="text-xs">AUTHORIZED SIGNATURE</div>
            <div className="w-full border-t border-slate-900 pt-1.5 font-bold uppercase text-xs mt-8">
              FOR {tenant.name}
            </div>
          </div>
        </div>
      </div>

      {/* Triplicate Copy Strip */}
      <div className="border border-slate-900 mt-5 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
        <span className={voucher.copyEdition === 'WHITE' ? 'underline' : 'opacity-70'}>
          WHITE – HOTEL
        </span>
        <span className={voucher.copyEdition === 'BLUE' ? 'underline' : 'opacity-70'}>
          BLUE – HOTEL/ACCOUNTS
        </span>
        <span className={voucher.copyEdition === 'YELLOW' ? 'underline' : 'opacity-70'}>
          YELLOW – TOUR OPERATOR
        </span>
      </div>
    </div>
  );
};
