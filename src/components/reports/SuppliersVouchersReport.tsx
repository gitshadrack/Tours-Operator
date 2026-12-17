import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Download, FileSpreadsheet, Printer, RotateCcw } from 'lucide-react';
import {
  Contact,
  CurrencyCode,
  formatMoney,
  Tenant,
  Voucher,
  VoucherAction,
  VoucherRequestStatus,
} from '../../types';
import { exportReportTableToPdf, exportReportToCsv } from '../../utils/reportExports';
import { getVoucherBookingDate, ReportDrilldownHandlers } from './reportTypes';

interface SuppliersVouchersReportProps {
  tenant: Tenant;
  vouchers: Voucher[];
  contacts: Contact[];
  drilldown: ReportDrilldownHandlers;
}

type VoucherDateField = 'checkIn' | 'checkOut' | 'bookingDate';

export const SuppliersVouchersReport: React.FC<SuppliersVouchersReportProps> = ({
  tenant,
  vouchers,
  contacts,
  drilldown,
}) => {
  const [dateField, setDateField] = useState<VoucherDateField>('checkIn');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('ALL');
  const [unitFilter, setUnitFilter] = useState('ALL');
  const [actionFilter, setActionFilter] = useState<'ALL' | VoucherAction>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | VoucherRequestStatus>('ALL');
  const [currencyFilter, setCurrencyFilter] = useState<'ALL' | CurrencyCode>('ALL');
  const [exportingPdf, setExportingPdf] = useState(false);

  const supplierContacts = useMemo(() => contacts.filter((c) => c.type === 'supplier'), [contacts]);

  const rows = useMemo(() => {
    return vouchers
      .map((v) => {
        const sup = supplierContacts.find((c) => c.id === v.supplierId);
        const supplierName = sup?.name || v.toRecipient.split('\n')[0] || '-';
        const cur: CurrencyCode = v.supplierCurrency || sup?.currency || tenant.currency;
        const unit = v.unit || v.branchCode || 'ATS';
        const bookingDate = getVoucherBookingDate(v);
        const roomsParts = [
          v.singleWb ? `SGL:${v.singleWb}` : '',
          v.twinWb ? `TWN:${v.twinWb}` : '',
          v.doubleWb ? `DBL:${v.doubleWb}` : '',
          v.tripleWb ? `TRP:${v.tripleWb}` : '',
        ].filter(Boolean);
        const roomsLabel = roomsParts.length > 0 ? roomsParts.join(' · ') : '-';
        const totalRoomCount =
          (Number(v.singleWb) || 0) +
          (Number(v.twinWb) || 0) +
          (Number(v.doubleWb) || 0) +
          (Number(v.tripleWb) || 0);
        const roomNights = (v.nights || 0) * Math.max(1, totalRoomCount);
        const billingMode = v.chargeAloha ? 'Charge Company' : v.extrasDirectCash ? 'Client Direct' : 'Standard';
        return {
          v,
          supplierName,
          cur,
          unit,
          bookingDate,
          roomsLabel,
          roomNights,
          billingMode,
          cost: v.supplierCost || 0,
        };
      })
      .filter((row) => {
        const targetDate =
          dateField === 'checkIn'
            ? row.v.dateRequiredIn
            : dateField === 'checkOut'
              ? row.v.dateRequiredOut
              : row.bookingDate;
        if (dateFrom && (!targetDate || targetDate < dateFrom)) return false;
        if (dateTo && (!targetDate || targetDate > dateTo)) return false;
        if (supplierFilter !== 'ALL' && row.v.supplierId !== supplierFilter) return false;
        if (unitFilter !== 'ALL' && row.unit !== unitFilter) return false;
        if (actionFilter !== 'ALL' && row.v.actionType !== actionFilter) return false;
        if (statusFilter !== 'ALL' && row.v.requestStatus !== statusFilter) return false;
        if (currencyFilter !== 'ALL' && row.cur !== currencyFilter) return false;
        return true;
      })
      .sort((a, b) => (b.v.dateRequiredIn || '').localeCompare(a.v.dateRequiredIn || ''));
  }, [vouchers, supplierContacts, tenant.currency, dateField, dateFrom, dateTo, supplierFilter, unitFilter, actionFilter, statusFilter, currencyFilter]);

  const summary = useMemo(() => {
    const costByCurrency = new Map<CurrencyCode, number>();
    const statusBreakdown: Record<VoucherRequestStatus, number> = {
      CONFIRMED: 0,
      WAITLISTED: 0,
      PENDING: 0,
      AMENDED: 0,
      CANCELLED: 0,
    };
    let totalRoomNights = 0;

    for (const r of rows) {
      statusBreakdown[r.v.requestStatus] = (statusBreakdown[r.v.requestStatus] || 0) + 1;
      if (r.v.requestStatus !== 'CANCELLED') {
        totalRoomNights += r.roomNights;
        costByCurrency.set(r.cur, Number(((costByCurrency.get(r.cur) || 0) + r.cost).toFixed(2)));
      }
    }

    return {
      totalVouchers: rows.length,
      totalRoomNights,
      costByCurrency: Array.from(costByCurrency.entries()),
      statusBreakdown,
    };
  }, [rows]);

  const resetFilters = () => {
    setDateField('checkIn');
    setDateFrom('');
    setDateTo('');
    setSupplierFilter('ALL');
    setUnitFilter('ALL');
    setActionFilter('ALL');
    setStatusFilter('ALL');
    setCurrencyFilter('ALL');
  };

  const filterSummary = [
    `Date Field: ${dateField}`,
    dateFrom || dateTo ? `${dateFrom || 'Start'} to ${dateTo || 'Now'}` : 'All Dates',
    `Unit: ${unitFilter}`,
    `Action: ${actionFilter}`,
    `Status: ${statusFilter}`,
  ].join(' · ');

  const handleExportCsv = () => {
    const headers = [
      'Voucher No.',
      'Unit',
      'Action Type',
      'Supplier Name (TO)',
      'Guest / Group (In Favour Of)',
      'Check-In (IN)',
      'Check-Out (OUT)',
      'Nights',
      'Rooms (SGL/TWN/DBL/TRP)',
      'Room Nights',
      'Meal Plan',
      'Billing Mode',
      'Currency',
      'Voucher Cost',
      'Confirmation Status',
      'Supplier Ref',
    ];
    const dataRows = rows.map((r) => [
      r.v.voucherNo,
      r.unit,
      r.v.actionType,
      r.supplierName,
      r.v.favourOf,
      r.v.dateRequiredIn || '-',
      r.v.dateRequiredOut || '-',
      r.v.nights || 0,
      r.roomsLabel,
      r.roomNights,
      r.v.mealPlan,
      r.billingMode,
      r.cur,
      r.cost.toFixed(2),
      r.v.requestStatus,
      r.v.confirmationRef || '-',
    ]);
    const summaryRows = [
      ['Total Vouchers', summary.totalVouchers, 'Total Room Nights', summary.totalRoomNights],
      ...summary.costByCurrency.map(([cur, amt]) => [`Total Supplier Cost (${cur})`, amt.toFixed(2)]),
    ];
    exportReportToCsv(`Suppliers_Vouchers_Report_${new Date().toISOString().slice(0, 10)}.csv`, headers, dataRows, summaryRows);
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportReportTableToPdf({
        tenant,
        title: 'Suppliers & Vouchers Report',
        subtitle: 'Hotel, Lodge & Camp Voucher Confirmations, Rooming Matrix & Supplier Costs',
        filterSummary,
        summaryItems: [
          { label: 'Vouchers', value: String(summary.totalVouchers) },
          { label: 'Room Nights', value: String(summary.totalRoomNights) },
          ...summary.costByCurrency.map(([cur, amt]) => ({
            label: `${cur} Cost`,
            value: formatMoney(amt, cur),
          })),
        ],
        columns: [
          { header: 'Voucher', widthWeight: 0.8 },
          { header: 'Unit', widthWeight: 0.5 },
          { header: 'Action', widthWeight: 0.7 },
          { header: 'Supplier (TO)', widthWeight: 1.5 },
          { header: 'In Favour Of', widthWeight: 1.4 },
          { header: 'IN', widthWeight: 0.85 },
          { header: 'OUT', widthWeight: 0.85 },
          { header: 'Nts', widthWeight: 0.4, align: 'right' },
          { header: 'Rooms', widthWeight: 1.2 },
          { header: 'Plan', widthWeight: 0.5 },
          { header: 'Cost', widthWeight: 0.9, align: 'right' },
          { header: 'Status / Ref', widthWeight: 1.1 },
        ],
        rows: rows.map((r) => [
          r.v.voucherNo,
          r.unit,
          r.v.actionType,
          r.supplierName,
          r.v.favourOf,
          r.v.dateRequiredIn || '-',
          r.v.dateRequiredOut || '-',
          r.v.nights || 0,
          r.roomsLabel,
          r.v.mealPlan,
          `${r.cur} ${r.cost.toFixed(2)}`,
          r.v.confirmationRef ? `${r.v.requestStatus} (${r.v.confirmationRef})` : r.v.requestStatus,
        ]),
        filename: `Suppliers_Vouchers_Report_${new Date().toISOString().slice(0, 10)}.pdf`,
      });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filter Bar */}
      <div className="no-print bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-950 font-display">Suppliers &amp; Vouchers Report</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Rooming allocations, meal plans, billing modes, confirmation references, and supplier costs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 text-slate-600 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-800 bg-white rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => void handleExportPdf()}
              disabled={exportingPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              {exportingPdf ? 'Exporting...' : 'Export PDF'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-8 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Date Filter By</label>
            <select
              value={dateField}
              onChange={(e) => setDateField(e.target.value as VoucherDateField)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="checkIn">Check-In Date</option>
              <option value="checkOut">Check-Out Date</option>
              <option value="bookingDate">Booking / Issue Date</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">From</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">To</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Supplier / Lodge</label>
            <select
              value={supplierFilter}
              onChange={(e) => setSupplierFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="ALL">All Suppliers</option>
              {supplierContacts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Unit</label>
            <select
              value={unitFilter}
              onChange={(e) => setUnitFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="ALL">All Units</option>
              {tenant.businessUnits.map((bu) => (
                <option key={bu.code} value={bu.code}>
                  {bu.code}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Action Type</label>
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value as 'ALL' | VoucherAction)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="ALL">All Actions</option>
              <option value="RESERVE">Reserve</option>
              <option value="AMEND">Amend</option>
              <option value="CANCEL">Cancel</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Confirmation</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | VoucherRequestStatus)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
            >
              <option value="ALL">All Statuses</option>
              <option value="CONFIRMED">Confirmed</option>
              <option value="WAITLISTED">Waitlisted</option>
              <option value="PENDING">Pending</option>
              <option value="AMENDED">Amended</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">Currency</label>
            <select
              value={currencyFilter}
              onChange={(e) => setCurrencyFilter(e.target.value as 'ALL' | CurrencyCode)}
              className="w-full px-2.5 py-1.5 text-xs font-mono-nums border border-slate-200 rounded-md bg-white"
            >
              <option value="ALL">All</option>
              <option value="USD">USD</option>
              <option value="KES">KES</option>
              <option value="EUR">EUR</option>
            </select>
          </div>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Total Vouchers</div>
          <div className="text-xl font-bold font-mono-nums text-slate-950 mt-1">{summary.totalVouchers}</div>
          <div className="text-[11px] text-slate-500 mt-1">
            Confirmed {summary.statusBreakdown.CONFIRMED} · Waitlisted {summary.statusBreakdown.WAITLISTED} · Cancelled {summary.statusBreakdown.CANCELLED}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Total Room Nights (Active)</div>
          <div className="text-xl font-bold font-mono-nums text-slate-950 mt-1">{summary.totalRoomNights}</div>
          <div className="text-[11px] text-slate-500 mt-1">
            Pending {summary.statusBreakdown.PENDING} · Amended {summary.statusBreakdown.AMENDED}
          </div>
        </div>
        {summary.costByCurrency.length === 0 ? (
          <div className="sm:col-span-2 bg-white border border-slate-200 rounded-lg p-4">
            <div className="text-xs text-slate-500">Total Supplier Cost</div>
            <div className="text-xl font-bold font-mono-nums text-slate-950 mt-1">
              {formatMoney(0, tenant.currency)}
            </div>
          </div>
        ) : (
          summary.costByCurrency.map(([cur, amt]) => (
            <div key={cur} className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">Supplier Cost ({cur})</div>
              <div className="text-xl font-bold font-mono-nums text-emerald-800 mt-1">{formatMoney(amt, cur)}</div>
              <div className="text-[11px] text-slate-500 mt-1">Excludes cancelled vouchers</div>
            </div>
          ))
        )}
      </div>

      {/* Table */}
      <div className="print-document bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                <th className="text-left py-2.5 px-3">Voucher No.</th>
                <th className="text-left py-2.5 px-3">Unit / Action</th>
                <th className="text-left py-2.5 px-3">Supplier (TO)</th>
                <th className="text-left py-2.5 px-3">Guest / Group (Favour Of)</th>
                <th className="text-left py-2.5 px-3">IN / OUT</th>
                <th className="text-right py-2.5 px-3">Nts</th>
                <th className="text-left py-2.5 px-3">Rooms (SGL/TWN/DBL/TRP)</th>
                <th className="text-left py-2.5 px-3">Plan / Billing</th>
                <th className="text-right py-2.5 px-3">Supplier Cost</th>
                <th className="text-left py-2.5 px-3">Status &amp; Supplier Ref</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-sm text-slate-500">
                    No hotel vouchers match the selected filters.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.v.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => drilldown.onOpenVoucher(r.v.id)}
                        className="inline-flex items-center gap-1 font-mono-nums font-semibold text-emerald-800 hover:underline"
                      >
                        #{r.v.voucherNo}
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="font-mono-nums font-medium text-slate-800">{r.unit}</span>
                      <span className="text-slate-300 mx-1">·</span>
                      <span className="text-slate-600">{r.v.actionType}</span>
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">
                      {r.v.supplierId ? (
                        <button
                          type="button"
                          onClick={() => drilldown.onOpenStatement(r.v.supplierId, r.cur)}
                          className="text-left hover:text-emerald-800 hover:underline"
                        >
                          {r.supplierName}
                        </button>
                      ) : (
                        r.supplierName
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">{r.v.favourOf}</td>
                    <td className="py-2.5 px-3 font-mono-nums text-slate-600 whitespace-nowrap">
                      <div>IN: {r.v.dateRequiredIn || '-'}</div>
                      <div>OUT: {r.v.dateRequiredOut || '-'}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-nums text-slate-800">{r.v.nights || 0}</td>
                    <td className="py-2.5 px-3 font-mono-nums text-slate-700 whitespace-nowrap">{r.roomsLabel}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="font-medium text-slate-800">{r.v.mealPlan}</div>
                      <div className="text-[11px] text-slate-500">{r.billingMode}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-nums font-semibold text-slate-950 whitespace-nowrap">
                      {r.cost > 0 ? formatMoney(r.cost, r.cur) : '-'}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div
                        className={`font-medium ${
                          r.v.requestStatus === 'CONFIRMED'
                            ? 'text-emerald-800'
                            : r.v.requestStatus === 'CANCELLED'
                              ? 'text-rose-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {r.v.requestStatus}
                      </div>
                      <div className="font-mono-nums text-[11px] text-slate-500">
                        {r.v.confirmationRef || 'No Ref'}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
