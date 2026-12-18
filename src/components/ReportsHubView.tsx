import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  FileText,
  Receipt,
  TrendingUp,
} from 'lucide-react';
import {
  Booking,
  computeEffectiveStatus,
  Contact,
  CurrencyCode,
  formatMoney,
  Invoice,
  LedgerAdjustment,
  Payment,
  PaymentMethod,
  Tenant,
  TripExpense,
  UserRole,
  Voucher,
} from '../types';
import { AgingAnalysisReport } from './reports/AgingAnalysisReport';
import { BookingsReport } from './reports/BookingsReport';
import { ExpensesProfitabilityReport } from './reports/ExpensesProfitabilityReport';
import { PaymentReconciliationReport } from './reports/PaymentReconciliationReport';
import { REPORT_MENU_ITEMS, ReportDrilldownHandlers, ReportId } from './reports/reportTypes';
import { SalesInvoicesReport } from './reports/SalesInvoicesReport';
import { StatementsReport } from './reports/StatementsReport';
import { SuppliersVouchersReport } from './reports/SuppliersVouchersReport';

interface ReportsHubViewProps {
  tenant: Tenant;
  userUid: string;
  userRole: UserRole;
  contacts: Contact[];
  invoices: Invoice[];
  payments: Payment[];
  vouchers: Voucher[];
  bookings: Booking[];
  tripExpenses: TripExpense[];
  adjustments: LedgerAdjustment[];
  initialReportId?: ReportId;
  initialContactId?: string | null;
  initialPaymentMethodFilter?: 'ALL' | PaymentMethod;
  onReportChange?: (reportId: ReportId) => void;
  onOpenInvoice: (invoiceId: string) => void;
  onOpenVoucher: (voucherId: string) => void;
  onOpenBooking: (bookingId: string) => void;
  onRefresh?: () => Promise<void>;
}

interface ReportGroupCard {
  id: Exclude<ReportId, 'hub'>;
  groupTitle: string;
  title: string;
  description: string;
  metricLabel: string;
  icon: React.ReactNode;
}

export const ReportsHubView: React.FC<ReportsHubViewProps> = ({
  tenant,
  userUid,
  userRole,
  contacts,
  invoices,
  payments,
  vouchers,
  bookings,
  tripExpenses,
  adjustments,
  initialReportId = 'hub',
  initialContactId = null,
  initialPaymentMethodFilter = 'ALL',
  onReportChange,
  onOpenInvoice,
  onOpenVoucher,
  onOpenBooking,
  onRefresh,
}) => {
  const [activeReport, setActiveReport] = useState<ReportId>(initialReportId);
  const [statementContactId, setStatementContactId] = useState<string | null>(initialContactId);
  const [statementCurrency, setStatementCurrency] = useState<CurrencyCode | null>(null);

  const selectReport = (rid: ReportId) => {
    setActiveReport(rid);
    onReportChange?.(rid);
  };

  useEffect(() => {
    setActiveReport(initialReportId);
  }, [initialReportId]);

  useEffect(() => {
    if (initialContactId) {
      setStatementContactId(initialContactId);
      setActiveReport('statements');
    }
  }, [initialContactId]);

  const drilldown: ReportDrilldownHandlers = useMemo(
    () => ({
      onOpenInvoice,
      onOpenVoucher,
      onOpenBooking,
      onOpenStatement: (contactId, currency) => {
        setStatementContactId(contactId);
        setStatementCurrency(currency || null);
        selectReport('statements');
      },
    }),
    [onOpenInvoice, onOpenVoucher, onOpenBooking]
  );

  // Live summary stats for hub cards (strictly per-currency where financial)
  const hubMetrics = useMemo(() => {
    const openByCur: Partial<Record<CurrencyCode, number>> = {};
    let overdueCount = 0;
    for (const inv of invoices) {
      if (inv.status === 'cancelled') continue;
      const bal = Math.max(0, inv.totalDue - inv.paidAmount);
      if (bal > 0) {
        openByCur[inv.currency] = Number(((openByCur[inv.currency] || 0) + bal).toFixed(2));
      }
      if (computeEffectiveStatus(inv) === 'overdue') overdueCount += 1;
    }

    const openSummary = (Object.entries(openByCur) as Array<[CurrencyCode, number]>)
      .map(([c, v]) => formatMoney(v, c))
      .join(' · ');

    const confirmedVouchers = vouchers.filter((v) => v.requestStatus === 'CONFIRMED').length;
    const unreconciledCount = payments.filter((p) => !p.reconciled).length;
    const pricedVouchers = vouchers.filter((v) => v.requestStatus !== 'CANCELLED' && (v.supplierCost || 0) > 0).length;

    return {
      openSummary: openSummary || formatMoney(0, tenant.currency),
      overdueCount,
      confirmedVouchers,
      unreconciledCount,
      costLines: tripExpenses.length + pricedVouchers,
    };
  }, [invoices, vouchers, payments, tripExpenses.length, tenant.currency]);

  const reportGroups: Array<{ groupName: string; items: ReportGroupCard[] }> = [
    {
      groupName: 'Sales & Invoices Reports',
      items: [
        {
          id: 'sales_invoices',
          groupTitle: 'Sales & Invoices Reports',
          title: 'Sales & Advance Invoices Report',
          description:
            'Filter Advance, Proforma & Tax invoices by unit, client, booking ref, status, and currency with separated collection totals.',
          metricLabel: `${invoices.length} invoices · Open ${hubMetrics.openSummary}`,
          icon: <Receipt className="w-4 h-4 text-emerald-800" />,
        },
      ],
    },
    {
      groupName: 'Supplier & Voucher Reports',
      items: [
        {
          id: 'suppliers_vouchers',
          groupTitle: 'Supplier & Voucher Reports',
          title: 'Suppliers & Vouchers Report',
          description:
            'Audit hotel/lodge vouchers (#48675), rooming matrix (SGL/TWN/DBL/TRP), meal plans, billing clauses, and confirmation refs.',
          metricLabel: `${vouchers.length} vouchers · ${hubMetrics.confirmedVouchers} confirmed`,
          icon: <FileText className="w-4 h-4 text-emerald-800" />,
        },
      ],
    },
    {
      groupName: 'Customer & Supplier Statements (Ledgers)',
      items: [
        {
          id: 'statements',
          groupTitle: 'Customer & Supplier Statements (Ledgers)',
          title: 'Customer & Supplier Statements (Ledger Report)',
          description:
            'Chronological single-currency ledger with opening balance as of start date, debits/credits, running balance, and PDF/CSV export.',
          metricLabel: `${contacts.length} client & supplier accounts`,
          icon: <FileSpreadsheet className="w-4 h-4 text-emerald-800" />,
        },
      ],
    },
    {
      groupName: 'Bookings & Operations Reports',
      items: [
        {
          id: 'bookings',
          groupTitle: 'Bookings & Operations Reports',
          title: 'Bookings & Date Management Report',
          description:
            'Track check-in/out windows, pax counts, linked invoices & vouchers, tour revenue, supplier costs, and gross margins.',
          metricLabel: `${bookings.length} tour files · ${bookings.reduce((s, b) => s + b.adults + b.children, 0)} pax`,
          icon: <CalendarDays className="w-4 h-4 text-emerald-800" />,
        },
      ],
    },
    {
      groupName: 'Expenses & Trip Profitability Reports',
      items: [
        {
          id: 'expenses_pnl',
          groupTitle: 'Expenses & Trip Profitability Reports',
          title: 'Expenses & Trip Profitability Report',
          description:
            'Direct safari expenses (transport, park fees, guides), voucher accommodation costs, and per-booking Cost vs. Revenue P&L.',
          metricLabel: `${hubMetrics.costLines} cost entries · ${bookings.length} P&L files`,
          icon: <TrendingUp className="w-4 h-4 text-emerald-800" />,
        },
      ],
    },
    {
      groupName: 'Aging & Reconciliation Reports',
      items: [
        {
          id: 'aging',
          groupTitle: 'Aging & Reconciliation Reports',
          title: 'Customer & Supplier Aging Analysis Report',
          description:
            'Open receivables and payables bucketed into Current, 0–30, 31–60, 61–90, and 90+ days overdue per currency.',
          metricLabel: `${hubMetrics.overdueCount} overdue invoices`,
          icon: <Clock className="w-4 h-4 text-emerald-800" />,
        },
        {
          id: 'payment_reconciliation',
          groupTitle: 'Aging & Reconciliation Reports',
          title: 'Payment Collection & Reconciliation Report',
          description:
            'Audit M-Pesa, bank transfer, card & cash receipts with FX rates, credit note adjustments, and reconciliation status.',
          metricLabel: `${payments.length} receipts · ${hubMetrics.unreconciledCount} unreconciled`,
          icon: <CheckCircle2 className="w-4 h-4 text-emerald-800" />,
        },
      ],
    },
  ];

  // Role-based & subscription-package report visibility within UltimatePOS-style module
  const allowedReports: Set<Exclude<ReportId, 'hub'>> = useMemo(() => {
    let base: Array<Exclude<ReportId, 'hub'>>;
    if (userRole === 'reservations') {
      base = ['suppliers_vouchers', 'bookings', 'sales_invoices'];
    } else if (userRole === 'driver_guide') {
      base = ['bookings', 'suppliers_vouchers'];
    } else {
      base = [
        'sales_invoices',
        'suppliers_vouchers',
        'statements',
        'bookings',
        'expenses_pnl',
        'aging',
        'payment_reconciliation',
      ];
    }

    const mods = tenant.enabledModules;
    if (!mods) return new Set(base);

    return new Set(
      base.filter((rid) => {
        if (rid === 'statements' && !mods.statements) return false;
        if (rid === 'suppliers_vouchers' && !mods.vouchers) return false;
        if (rid === 'sales_invoices' && !mods.advanceInvoices) return false;
        return true;
      })
    );
  }, [userRole, tenant.enabledModules]);

  const groupedDropdownOptions = useMemo(() => {
    const groups = new Map<string, Array<{ id: Exclude<ReportId, 'hub'>; label: string }>>();
    for (const item of REPORT_MENU_ITEMS) {
      if (!allowedReports.has(item.id)) continue;
      const list = groups.get(item.group) || [];
      list.push({ id: item.id, label: item.label });
      groups.set(item.group, list);
    }
    return Array.from(groups.entries());
  }, [allowedReports]);

  if (activeReport !== 'hub') {
    return (
      <div className="space-y-5">
        {/* UltimatePOS-Style Report Switcher Dropdown Bar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-lg px-4 py-3">
          <button
            type="button"
            onClick={() => selectReport('hub')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-emerald-800 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            All Reports Hub
          </button>

          <div className="flex items-center gap-2.5">
            <label htmlFor="active-report-select" className="text-xs font-medium text-slate-500 whitespace-nowrap">
              Switch Report:
            </label>
            <select
              id="active-report-select"
              value={activeReport}
              onChange={(e) => selectReport(e.target.value as ReportId)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-md bg-white text-slate-900 min-w-[240px]"
            >
              <option value="hub">Reports Hub (Overview)</option>
              {groupedDropdownOptions.map(([groupName, items]) => (
                <optgroup key={groupName} label={groupName}>
                  {items.map((rep) => (
                    <option key={rep.id} value={rep.id}>
                      {rep.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
        </div>

        {activeReport === 'sales_invoices' && (
          <SalesInvoicesReport
            tenant={tenant}
            invoices={invoices}
            contacts={contacts}
            bookings={bookings}
            drilldown={drilldown}
          />
        )}

        {activeReport === 'suppliers_vouchers' && (
          <SuppliersVouchersReport
            tenant={tenant}
            vouchers={vouchers}
            contacts={contacts}
            drilldown={drilldown}
          />
        )}

        {activeReport === 'statements' && (
          <StatementsReport
            tenant={tenant}
            contacts={contacts}
            invoices={invoices}
            payments={payments}
            vouchers={vouchers}
            bookings={bookings}
            tripExpenses={tripExpenses}
            adjustments={adjustments}
            initialContactId={statementContactId}
            initialCurrency={statementCurrency}
            drilldown={drilldown}
          />
        )}

        {activeReport === 'bookings' && (
          <BookingsReport
            tenant={tenant}
            bookings={bookings}
            contacts={contacts}
            invoices={invoices}
            vouchers={vouchers}
            tripExpenses={tripExpenses}
            adjustments={adjustments}
            drilldown={drilldown}
          />
        )}

        {activeReport === 'expenses_pnl' && (
          <ExpensesProfitabilityReport
            tenant={tenant}
            bookings={bookings}
            contacts={contacts}
            invoices={invoices}
            vouchers={vouchers}
            tripExpenses={tripExpenses}
            adjustments={adjustments}
            drilldown={drilldown}
          />
        )}

        {activeReport === 'aging' && (
          <AgingAnalysisReport
            tenant={tenant}
            contacts={contacts}
            invoices={invoices}
            vouchers={vouchers}
            tripExpenses={tripExpenses}
            drilldown={drilldown}
          />
        )}

        {activeReport === 'payment_reconciliation' && (
          <PaymentReconciliationReport
            tenant={tenant}
            userUid={userUid}
            contacts={contacts}
            invoices={invoices}
            payments={payments}
            bookings={bookings}
            adjustments={adjustments}
            initialMethodFilter={initialPaymentMethodFilter}
            drilldown={drilldown}
            onRefresh={onRefresh}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Reports Hub Header */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-950 font-display">Reports &amp; Statements Hub</h1>
          <p className="text-xs text-slate-500 mt-1">
            {tenant.name} · {tenant.businessUnits.map((u) => u.code).join(', ')} · Currencies separated across all ledgers (base {tenant.currency})
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <label htmlFor="hub-jump-report" className="text-xs font-medium text-slate-600 whitespace-nowrap">
            Open Report:
          </label>
          <select
            id="hub-jump-report"
            value="hub"
            onChange={(e) => {
              const val = e.target.value as ReportId;
              if (val !== 'hub') selectReport(val);
            }}
            className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-md bg-white text-slate-900 min-w-[230px]"
          >
            <option value="hub">Select a report...</option>
            {groupedDropdownOptions.map(([groupName, items]) => (
              <optgroup key={groupName} label={groupName}>
                {items.map((rep) => (
                  <option key={rep.id} value={rep.id}>
                    {rep.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      </div>

      {/* Grouped UltimatePOS-Style Report Cards */}
      <div className="space-y-6">
        {reportGroups.map((group) => {
          const groupItems = group.items.filter((item) => allowedReports.has(item.id));
          if (groupItems.length === 0) return null;

          return (
            <section key={group.groupName} className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-800">{group.groupName}</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {groupItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectReport(item.id)}
                    className="text-left bg-white border border-slate-200 rounded-lg p-5 hover:border-emerald-800 transition-colors group flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-md bg-emerald-50 flex items-center justify-center shrink-0">
                            {item.icon}
                          </div>
                          <h3 className="text-sm font-bold text-slate-950 group-hover:text-emerald-800 transition-colors">
                            {item.title}
                          </h3>
                        </div>
                        <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-800 shrink-0" />
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">{item.description}</p>
                    </div>

                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                      <span className="font-mono-nums text-slate-500">{item.metricLabel}</span>
                      <span className="font-semibold text-emerald-800">Open Report</span>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
