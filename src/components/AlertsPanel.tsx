import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { DISTRICT_ALERT_RECIPIENTS } from '../data/presets';
import {
  acknowledgeAlert,
  deleteAlert,
  dispatchManualDistrictAlert,
  formatTimestamp,
  resolveAlert,
} from '../lib/firestoreService';
import type { AlertCategory, AlertRecord, AlertSeverity, AlertStatus, SchoolRecord } from '../types/poshan';

interface AlertsPanelProps {
  userUid: string | null;
  school: SchoolRecord | null;
  alerts: AlertRecord[];
  onRequireSignIn: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

const ALERT_CATEGORIES: { value: Exclude<AlertCategory, 'NONE'>; label: string }[] = [
  { value: 'FOOD_QUALITY', label: 'Food Quality' },
  { value: 'HYGIENE', label: 'Kitchen Hygiene' },
  { value: 'TEMPERATURE', label: 'Serving Temperature' },
  { value: 'SPOILAGE_GAS', label: 'Spoilage Gas (MQ-135)' },
  { value: 'WATER_TDS', label: 'Drinking Water TDS' },
  { value: 'PORTION_WEIGHT', label: 'Portion Weight' },
];

export function AlertsPanel({
  userUid,
  school,
  alerts,
  onRequireSignIn,
  onNotify,
}: AlertsPanelProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | AlertStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showComposer, setShowComposer] = useState(false);

  const [severity, setSeverity] = useState<AlertSeverity>('CRITICAL');
  const [category, setCategory] = useState<Exclude<AlertCategory, 'NONE'>>('FOOD_QUALITY');
  const [recipientRole, setRecipientRole] = useState(DISTRICT_ALERT_RECIPIENTS[0]);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const openCount = alerts.filter((a) => a.status === 'OPEN').length;
  const ackCount = alerts.filter((a) => a.status === 'ACKNOWLEDGED').length;
  const resolvedCount = alerts.filter((a) => a.status === 'RESOLVED').length;

  const filtered = alerts.filter((a) => {
    if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        a.title.toLowerCase().includes(q) ||
        a.message.toLowerCase().includes(q) ||
        a.recipientRole.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userUid) {
      onRequireSignIn();
      return;
    }
    if (title.trim().length < 3 || message.trim().length < 5) {
      onNotify('error', 'Please enter a concise alert title and description.');
      return;
    }
    setSubmitting(true);
    try {
      await dispatchManualDistrictAlert({
        uid: userUid,
        school,
        severity,
        category,
        title: title.trim(),
        message: message.trim(),
        recipientRole,
      });
      setTitle('');
      setMessage('');
      setShowComposer(false);
      onNotify('success', `Alert dispatched to ${recipientRole}.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to dispatch alert.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcknowledge = async (id: string) => {
    setBusyId(id);
    try {
      await acknowledgeAlert(id);
      onNotify('info', 'Alert marked as acknowledged by district desk.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to acknowledge alert.');
    } finally {
      setBusyId(null);
    }
  };

  const handleResolveSubmit = async (id: string) => {
    setBusyId(id);
    try {
      await resolveAlert(id, resolutionNote.trim() || 'Corrective action verified at school kitchen.');
      setResolvingId(null);
      setResolutionNote('');
      onNotify('success', 'Alert marked resolved and locked.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to resolve alert.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    try {
      await deleteAlert(id);
      onNotify('info', 'Alert removed.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to delete alert.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            District Education Office · Block Nodal Monitoring Desk
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1">
            Real-Time District Authority Alerts
          </h1>
        </div>
        <button
          type="button"
          onClick={() => (userUid ? setShowComposer((v) => !v) : onRequireSignIn())}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          {showComposer ? 'Close Composer' : 'Dispatch Alert'}
        </button>
      </div>

      {/* Summary Metrics Strip */}
      <div className="grid grid-cols-3 bg-white border border-slate-200 rounded-lg divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Open Alerts</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-red-700 mt-0.5">
            {openCount}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Acknowledged</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-amber-700 mt-0.5">
            {ackCount}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Resolved</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-emerald-700 mt-0.5">
            {resolvedCount}
          </div>
        </div>
      </div>

      {/* Manual Alert Composer */}
      {showComposer && (
        <form
          onSubmit={handleDispatch}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold text-slate-900">Send Manual District Alert</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Severity</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as AlertSeverity)}
                className="w-full text-xs border border-slate-300 rounded-md px-3 py-2 bg-white"
              >
                <option value="CRITICAL">Critical</option>
                <option value="WARNING">Warning</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as Exclude<AlertCategory, 'NONE'>)}
                className="w-full text-xs border border-slate-300 rounded-md px-3 py-2 bg-white"
              >
                {ALERT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Recipient</label>
              <select
                value={recipientRole}
                onChange={(e) => setRecipientRole(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-md px-3 py-2 bg-white"
              >
                {DISTRICT_ALERT_RECIPIENTS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Alert Title</label>
            <input
              type="text"
              required
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Under-cooked dal detected during morning batch"
              className="w-full text-sm border border-slate-300 rounded-md px-3 py-2"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Evidence &amp; Message</label>
            <textarea
              required
              rows={2}
              maxLength={600}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Describe visual or sensor readings and action requested from district authorities."
              className="w-full text-sm border border-slate-300 rounded-md px-3 py-2"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowComposer(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-700 rounded-md hover:bg-red-800 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Send to District Office
            </button>
          </div>
        </form>
      )}

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md self-start">
          {(['ALL', 'OPEN', 'ACKNOWLEDGED', 'RESOLVED'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === tab
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab === 'ALL' ? 'All' : tab.charAt(0) + tab.slice(1).toLowerCase()}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search alerts..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
          />
        </div>
      </div>

      {/* Alert Feed */}
      <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
        {!userUid ? (
          <div className="p-10 text-center space-y-3">
            <ShieldAlert className="w-7 h-7 text-slate-400 mx-auto" />
            <h2 className="text-sm font-semibold text-slate-900">Sign in to view and dispatch real-time alerts</h2>
            <p className="text-xs text-slate-600 max-w-md mx-auto">
              District alerts are synced securely to your school workspace in real time.
            </p>
            <button
              type="button"
              onClick={onRequireSignIn}
              className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 cursor-pointer"
            >
              Sign in with Google
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto" />
            <h2 className="text-sm font-semibold text-slate-900">No alerts match this filter</h2>
            <p className="text-xs text-slate-500">
              Alerts dispatched from flagged meal inspections or manual reports appear here instantly.
            </p>
          </div>
        ) : (
          filtered.map((alert) => (
            <article key={alert.id} className="p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {alert.severity === 'CRITICAL' ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Critical
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Warning
                      </span>
                    )}
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-slate-600">{alert.category.replace('_', ' ')}</span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-slate-600">{alert.recipientRole}</span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="font-mono text-slate-500">{formatTimestamp(alert.createdAt)}</span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900">{alert.title}</h3>
                  <p className="text-xs text-slate-700 leading-relaxed max-w-3xl">{alert.message}</p>
                  {alert.resolutionNote && (
                    <p className="text-xs text-emerald-800 pt-1">
                      Resolution note: {alert.resolutionNote}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`text-xs font-semibold mr-1 ${
                      alert.status === 'OPEN'
                        ? 'text-red-700'
                        : alert.status === 'ACKNOWLEDGED'
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {alert.status}
                  </span>

                  {alert.status === 'OPEN' && (
                    <button
                      type="button"
                      disabled={busyId === alert.id}
                      onClick={() => handleAcknowledge(alert.id)}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      Acknowledge
                    </button>
                  )}

                  {alert.status !== 'RESOLVED' && (
                    <button
                      type="button"
                      disabled={busyId === alert.id}
                      onClick={() => {
                        setResolvingId(resolvingId === alert.id ? null : alert.id);
                        setResolutionNote('');
                      }}
                      className="px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-300 rounded hover:bg-teal-100 cursor-pointer whitespace-nowrap"
                    >
                      Resolve
                    </button>
                  )}

                  <button
                    type="button"
                    aria-label="Delete alert"
                    disabled={busyId === alert.id}
                    onClick={() => handleDelete(alert.id)}
                    className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {resolvingId === alert.id && (
                <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    maxLength={400}
                    value={resolutionNote}
                    onChange={(e) => setResolutionNote(e.target.value)}
                    placeholder="Enter inspection verification or corrective action note..."
                    className="flex-1 text-xs border border-slate-300 rounded-md px-3 py-1.5"
                  />
                  <button
                    type="button"
                    disabled={busyId === alert.id}
                    onClick={() => handleResolveSubmit(alert.id)}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 cursor-pointer whitespace-nowrap"
                  >
                    Confirm Resolved
                  </button>
                </div>
              )}
            </article>
          ))
        )}
      </section>
    </div>
  );
}
