import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Mail, Send, ShieldCheck } from 'lucide-react';
import { computeEffectiveStatus, EmailLog, formatMoney, Invoice, SUBSCRIPTION_PLANS, Tenant } from '../types';

interface OverdueNotificationsViewProps {
  tenant: Tenant;
  invoices: Invoice[];
  emailLogs: EmailLog[];
  onSendReminder: (invoice: Invoice) => Promise<void>;
  onRunBatchReminders: (targets: Invoice[]) => Promise<number>;
  onNavigatePlans: () => void;
}

export const OverdueNotificationsView: React.FC<OverdueNotificationsViewProps> = ({
  tenant,
  invoices,
  emailLogs,
  onSendReminder,
  onRunBatchReminders,
  onNavigatePlans,
}) => {
  const [smtpConfigured, setSmtpConfigured] = useState<boolean | null>(null);
  const [runningBatch, setRunningBatch] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [selectedLog, setSelectedLog] = useState<EmailLog | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const automatedEmailsEnabled =
    tenant.enabledModules?.automatedOverdueEmails ??
    SUBSCRIPTION_PLANS[tenant.plan]?.automatedOverdueEmails ??
    false;

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data) => setSmtpConfigured(Boolean(data?.smtpConfigured)))
      .catch(() => setSmtpConfigured(false));
  }, []);

  const overdueInvoices = useMemo(() => {
    return invoices.filter((inv) => computeEffectiveStatus(inv) === 'overdue');
  }, [invoices]);

  const handleBatchRun = async () => {
    if (!automatedEmailsEnabled) {
      onNavigatePlans();
      return;
    }
    if (overdueInvoices.length === 0) return;
    setRunningBatch(true);
    setFeedback(null);
    try {
      const count = await onRunBatchReminders(overdueInvoices);
      setFeedback(`Processed ${count} overdue reminder notification${count === 1 ? '' : 's'}.`);
    } finally {
      setRunningBatch(false);
    }
  };

  const handleSingleSend = async (inv: Invoice) => {
    setSendingId(inv.id);
    setFeedback(null);
    try {
      await onSendReminder(inv);
      setFeedback(`Reminder logged & dispatched for ${inv.invoiceNo} (${inv.customerEmail}).`);
    } finally {
      setSendingId(null);
    }
  };

  const daysPastDue = (dueDate: string): number => {
    const due = new Date(dueDate).getTime();
    if (Number.isNaN(due)) return 0;
    return Math.max(1, Math.floor((Date.now() - due) / 86400000));
  };

  return (
    <div className="space-y-6">
      {/* Automation Control Header */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-slate-900">Automated Overdue Email Reminders</h3>
          <p className="text-xs text-slate-600 max-w-2xl">
            Invoices past their due date are flagged automatically and include a direct Customer Portal payment link.{' '}
            {smtpConfigured === true
              ? 'Live SMTP transport is connected via server environment variables.'
              : 'SMTP credentials are not configured yet — reminders are formatted and queued in your audit outbox.'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          {!automatedEmailsEnabled ? (
            <button
              type="button"
              onClick={onNavigatePlans}
              className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Upgrade Package for Batch Automation
            </button>
          ) : (
            <button
              type="button"
              disabled={runningBatch || overdueInvoices.length === 0}
              onClick={() => void handleBatchRun()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              {runningBatch
                ? 'Dispatching...'
                : `Send All Overdue Reminders (${overdueInvoices.length})`}
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3 text-xs font-medium text-emerald-900">
          {feedback}
        </div>
      )}

      {/* Overdue Queue Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <span className="text-sm font-semibold text-slate-900">
            Overdue Invoices Requiring Follow-Up ({overdueInvoices.length})
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
            {smtpConfigured ? 'SMTP Active' : 'Outbox Preview Mode'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50/70 border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="text-left py-2.5 px-4">Invoice No</th>
                <th className="text-left py-2.5 px-4">Customer / Email</th>
                <th className="text-left py-2.5 px-4">Due Date</th>
                <th className="text-right py-2.5 px-4">Outstanding</th>
                <th className="text-left py-2.5 px-4">Reminders Sent</th>
                <th className="text-right py-2.5 px-4">Dispatch</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {overdueInvoices.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                    All invoices are current or settled. No overdue notices pending.
                  </td>
                </tr>
              ) : (
                overdueInvoices.map((inv) => {
                  const bal = Math.max(0, inv.totalDue - inv.paidAmount);
                  return (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono-nums font-medium text-slate-900">{inv.invoiceNo}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{inv.customerName}</div>
                        <div className="text-xs text-slate-500">{inv.customerEmail}</div>
                      </td>
                      <td className="py-2.5 px-4 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-medium text-rose-700 font-mono-nums">
                          <AlertCircle className="w-3.5 h-3.5" />
                          {inv.dueDate} ({daysPastDue(inv.dueDate)}d overdue)
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-nums font-semibold text-rose-700">
                        {formatMoney(bal, inv.currency)}
                      </td>
                      <td className="py-2.5 px-4 text-xs font-mono-nums text-slate-600">
                        {inv.reminderCount} sent {inv.lastReminderSentAt ? `· Last ${inv.lastReminderSentAt.slice(0, 10)}` : ''}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          disabled={sendingId === inv.id}
                          onClick={() => void handleSingleSend(inv)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          {sendingId === inv.id ? 'Sending...' : 'Send Reminder'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Email Audit Outbox Log */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h4 className="text-sm font-semibold text-slate-900">Notification Dispatch Audit Log</h4>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50/70 border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="text-left py-2.5 px-4">Invoice</th>
                <th className="text-left py-2.5 px-4">Recipient</th>
                <th className="text-left py-2.5 px-4">Subject</th>
                <th className="text-left py-2.5 px-4">Mode</th>
                <th className="text-right py-2.5 px-4">Preview</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {emailLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-sm text-slate-500">
                    No reminder emails dispatched yet.
                  </td>
                </tr>
              ) : (
                emailLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono-nums font-medium text-slate-900">{log.invoiceNo}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-700">{log.recipientEmail}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-800 truncate max-w-[300px]">{log.subject}</td>
                    <td className="py-2.5 px-4 text-xs">
                      {log.deliveryMode === 'smtp_sent' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-800 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          SMTP Sent
                        </span>
                      ) : (
                        <span className="text-slate-600 font-medium">Outbox Queued</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedLog(log)}
                        className="text-xs font-medium text-emerald-800 hover:underline"
                      >
                        View Email
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedLog && (
        <div className="fixed inset-0 bg-slate-900/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-lg">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h4 className="text-sm font-semibold text-slate-900">{selectedLog.subject}</h4>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>
            <div className="text-xs text-slate-500">To: {selectedLog.recipientEmail}</div>
            <pre className="bg-slate-50 border border-slate-200 rounded-md p-4 text-xs text-slate-800 whitespace-pre-wrap font-sans leading-relaxed">
              {selectedLog.bodyPreview}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
