import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Compass,
  RotateCcw,
  X,
} from 'lucide-react';
import type { AppPermission } from '../types';

export interface GuideStep {
  number: string;
  section: AppPermission;
  title: string;
  summary: string;
  actionLabel: string;
}

const OPERATIONS_STEPS: GuideStep[] = [
  {
    number: '01',
    section: 'settings',
    title: 'Set Up Agency & Branches',
    summary: 'Add your company name, logo, tax PIN, currency, and branch codes before issuing documents.',
    actionLabel: 'Open Settings',
  },
  {
    number: '02',
    section: 'users',
    title: 'Invite Staff & Assign Roles',
    summary: 'Invite reservations, accounts, driver guides, or client users and limit branch permissions.',
    actionLabel: 'Open Users',
  },
  {
    number: '03',
    section: 'contacts',
    title: 'Add Clients & Hotel Suppliers',
    summary: 'Save client emails for billing/portal access and lodge rates for fast voucher creation.',
    actionLabel: 'Open Contacts',
  },
  {
    number: '04',
    section: 'bookings',
    title: 'Create Bookings & Dispatch',
    summary: 'Log travel dates, guest counts, drivers, vehicles, and pickup schedules for each safari.',
    actionLabel: 'Open Bookings',
  },
  {
    number: '05',
    section: 'lpos',
    title: 'Issue Purchase Orders (LPOs)',
    summary: 'Generate supplier LPOs or record client LPO references linked directly to a booking.',
    actionLabel: 'Open LPOs',
  },
  {
    number: '06',
    section: 'vouchers',
    title: 'Generate Hotel Vouchers',
    summary: 'Issue Reserve, Amend, or Cancel vouchers with meal plans, room counts, and supplier costs.',
    actionLabel: 'Open Vouchers',
  },
  {
    number: '07',
    section: 'invoices',
    title: 'Raise Invoices & Record Payments',
    summary: 'Create advance, proforma, or tax invoices and allocate bank, M-Pesa, or card receipts.',
    actionLabel: 'Open Invoices',
  },
  {
    number: '08',
    section: 'overdue',
    title: 'Follow Up Overdue Balances',
    summary: 'Review unpaid invoices past their due date and send payment reminder emails.',
    actionLabel: 'Open Overdue',
  },
  {
    number: '09',
    section: 'reports',
    title: 'Run Statements & Profit Reports',
    summary: 'Check aging analysis, supplier balances, trip profitability, and branch statements.',
    actionLabel: 'Open Reports',
  },
  {
    number: '10',
    section: 'portal',
    title: 'Preview & Share Client Portal',
    summary: 'See what clients view—bookings, invoices, receipts, and amendment requests.',
    actionLabel: 'Open Portal',
  },
];

const STORAGE_KEY = 'tour_erp_operations_guide_completed_v1';
const SKIP_KEY_PREFIX = 'tour_erp_operations_guide_skip_v1_';

interface OperationsGuideWidgetProps {
  userId?: string;
  activeSection: AppPermission;
  canAccess: (section: AppPermission) => boolean;
  onNavigate: (section: AppPermission) => void;
}

export const OperationsGuideWidget: React.FC<OperationsGuideWidgetProps> = ({
  userId = 'default',
  activeSection,
  canAccess,
  onNavigate,
}) => {
  const skipStorageKey = `${SKIP_KEY_PREFIX}${userId}`;
  const [open, setOpen] = useState(false);
  const [showIntro, setShowIntro] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(`${SKIP_KEY_PREFIX}${userId}`) !== '1';
    } catch {
      return true;
    }
  });
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const [completed, setCompleted] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(completed));
    } catch {
      // Ignore storage quota issues
    }
  }, [completed]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    try {
      setShowIntro(window.localStorage.getItem(skipStorageKey) !== '1');
    } catch {
      setShowIntro(true);
    }
  }, [skipStorageKey]);

  const dismissIntro = (persistForever: boolean) => {
    setShowIntro(false);
    if (persistForever) {
      try {
        window.localStorage.setItem(skipStorageKey, '1');
      } catch {
        // Ignore storage quota issues
      }
    }
  };

  const toggleStep = (num: string) => {
    setCompleted((prev) =>
      prev.includes(num) ? prev.filter((item) => item !== num) : [...prev, num]
    );
  };

  const completedCount = completed.length;

  return (
    <>
      {/* Non-blocking login intro popover anchored beside the hanging tab */}
      {showIntro && !open && (
        <div
          role="region"
          aria-label="Welcome Operations Tour"
          className="no-print fixed right-4 bottom-4 sm:right-14 sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 z-40 w-[calc(100vw-2rem)] max-w-xs bg-white border border-slate-200 rounded-xl shadow-2xl p-4 space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-950 font-display">
                New here? 10-Step Guide
              </h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Quick walkthrough from agency setup and bookings through vouchers, invoices, and reports.
              </p>
            </div>
            <button
              type="button"
              onClick={() => dismissIntro(dontShowAgain)}
              aria-label="Dismiss guide prompt"
              className="p-1 -mr-1 -mt-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <label className="inline-flex items-center gap-2 text-[11px] text-slate-500 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => setDontShowAgain(e.target.checked)}
              className="rounded border-slate-300"
            />
            Don&apos;t show again on login
          </label>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => dismissIntro(dontShowAgain)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50"
            >
              Skip
            </button>
            <button
              type="button"
              onClick={() => {
                dismissIntro(dontShowAgain);
                setOpen(true);
              }}
              className="px-3.5 py-1.5 text-xs font-semibold bg-emerald-800 text-white rounded-md hover:bg-emerald-900"
            >
              Start Guide
            </button>
          </div>
        </div>
      )}

      {/* UltimatePOS-style right-edge hanging curved tab (expands horizontally on hover/focus) */}
      <button
        type="button"
        onClick={() => {
          setShowIntro(false);
          setOpen(true);
        }}
        aria-label={`Open 10-Step Operations Guide (${completedCount} of 10 completed)`}
        aria-expanded={open}
        title="10-Step Operations Guide"
        className="no-print group fixed right-0 top-1/2 -translate-y-1/2 z-40 inline-flex items-center h-12 pl-3.5 pr-3 bg-emerald-800 hover:bg-emerald-900 text-white rounded-l-full shadow-[-3px_4px_14px_rgba(15,23,42,0.22)] border border-r-0 border-emerald-700/80 transition-all duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 motion-reduce:transition-none"
      >
        <span className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center shrink-0">
          <Compass className="w-4 h-4 text-white" aria-hidden="true" />
        </span>
        <span className="overflow-hidden max-w-0 group-hover:max-w-[160px] group-focus-visible:max-w-[160px] transition-all duration-200 ease-out motion-reduce:transition-none">
          <span className="pl-2.5 pr-1 flex items-center gap-2 whitespace-nowrap text-xs font-semibold tracking-wide">
            <span>10-Step Guide</span>
            <span className="font-mono-nums text-[11px] font-normal text-emerald-200">
              {completedCount}/10
            </span>
          </span>
        </span>
      </button>

      {/* Slide-over drawer */}
      {open && (
        <div className="no-print fixed inset-0 z-50 flex justify-end">
          <button
            type="button"
            aria-label="Close 10-Step Operations Guide"
            onClick={() => setOpen(false)}
            className="flex-1 bg-slate-900/35"
          />
          <aside
            role="dialog"
            aria-label="10-Step Operations Guide"
            className="relative w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col"
          >
            <header className="px-6 py-5 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0">
              <div>
                <h2 className="text-base font-bold text-slate-950 font-display">
                  10-Step Operations Guide
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Follow these steps to navigate a full tour lifecycle from setup to client portal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close guide"
                className="p-2 -mr-2 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 min-w-[40px] min-h-[40px] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
              >
                <X className="w-4 h-4" />
              </button>
            </header>

            <div className="px-6 py-3 border-b border-slate-100 space-y-2 shrink-0">
              <div className="flex items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-2 text-slate-700 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>
                    <span className="font-mono-nums font-semibold text-slate-900">{completedCount}</span> of 10 steps completed
                  </span>
                </div>
                {completedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setCompleted([])}
                    className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 underline"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset
                  </button>
                )}
              </div>
              <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className={`h-full bg-emerald-700 rounded-full transition-all duration-300 motion-reduce:transition-none ${
                    completedCount === 0
                      ? 'w-0'
                      : completedCount === 1
                      ? 'w-[10%]'
                      : completedCount === 2
                      ? 'w-[20%]'
                      : completedCount === 3
                      ? 'w-[30%]'
                      : completedCount === 4
                      ? 'w-[40%]'
                      : completedCount === 5
                      ? 'w-1/2'
                      : completedCount === 6
                      ? 'w-[60%]'
                      : completedCount === 7
                      ? 'w-[70%]'
                      : completedCount === 8
                      ? 'w-[80%]'
                      : completedCount === 9
                      ? 'w-[90%]'
                      : 'w-full'
                  }`}
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-3 divide-y divide-slate-100">
              {OPERATIONS_STEPS.map((step) => {
                const isDone = completed.includes(step.number);
                const isCurrent = activeSection === step.section;
                const allowed = canAccess(step.section);
                return (
                  <div
                    key={step.number}
                    className={`py-4 flex items-start gap-3 ${isCurrent ? 'bg-emerald-50/40 -mx-6 px-6' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleStep(step.number)}
                      aria-label={isDone ? `Mark step ${step.number} incomplete` : `Mark step ${step.number} complete`}
                      className={`mt-0.5 w-6 h-6 rounded border shrink-0 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 ${
                        isDone
                          ? 'bg-emerald-800 border-emerald-800 text-white'
                          : 'bg-white border-slate-300 text-transparent hover:border-emerald-700'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-baseline gap-2">
                        <span className="text-xs font-mono-nums font-semibold text-emerald-800 shrink-0">
                          {step.number}.
                        </span>
                        <h3
                          className={`text-sm font-semibold ${
                            isDone ? 'line-through text-slate-400' : 'text-slate-900'
                          }`}
                        >
                          {step.title}
                        </h3>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {step.summary}
                      </p>
                      <div className="pt-1">
                        {allowed ? (
                          <button
                            type="button"
                            onClick={() => {
                              onNavigate(step.section);
                              setOpen(false);
                            }}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 hover:text-emerald-950 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 rounded"
                          >
                            <span>{isCurrent ? 'Currently open' : step.actionLabel}</span>
                            {!isCurrent && <ArrowRight className="w-3.5 h-3.5" />}
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">
                            Restricted for your role or plan
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        </div>
      )}
    </>
  );
};
