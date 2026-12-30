import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Flame,
  Footprints,
  Link2Off,
  Pencil,
  RefreshCw,
  Route,
  ShieldCheck,
  Smartphone,
  Target,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../../lib/api.ts';
import {
  formatStepSourceLabel,
  getPrimaryStepProvider,
  healthConnectProvider,
  type ProviderAvailability,
} from '../../lib/health-providers/index.ts';
import type { StepDayPoint, StepSummaryResponse } from '../../shared/types.ts';
import { GlassCard, Modal, ProgressRing, useToast } from '../ui/Primitives.tsx';

interface StepTrackingPanelProps {
  onUpdated?: () => void;
  compact?: boolean;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Never synced';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Never synced';
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getDateRange(days: number): { startDate: string; endDate: string } {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - (days - 1));
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { startDate: fmt(start), endDate: fmt(end) };
}

function StatusLabel({ status }: { status: string }) {
  switch (status) {
    case 'connected':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5" /> Connected
        </span>
      );
    case 'permission_revoked':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
          <AlertTriangle className="w-3.5 h-3.5" /> Permission revoked
        </span>
      );
    case 'error':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400">
          <AlertTriangle className="w-3.5 h-3.5" /> Sync error
        </span>
      );
    case 'unavailable':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium lh-text-muted">
          <Smartphone className="w-3.5 h-3.5" /> Native app required
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium lh-text-muted">
          Not connected
        </span>
      );
  }
}

export function StepTrackingPanel({ onUpdated, compact = false }: StepTrackingPanelProps) {
  const { pushToast } = useToast();
  const [range, setRange] = useState<'week' | 'month'>('week');
  const [summary, setSummary] = useState<StepSummaryResponse | null>(null);
  const [availability, setAvailability] = useState<ProviderAvailability | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [goalOpen, setGoalOpen] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [purgeOnDisconnect, setPurgeOnDisconnect] = useState(false);
  const [syncHistoryOpen, setSyncHistoryOpen] = useState(false);

  const [goalInput, setGoalInput] = useState('8000');
  const [manualSteps, setManualSteps] = useState('');
  const [manualDate, setManualDate] = useState(() => getDateRange(1).endDate);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadSummary = useCallback(async (targetRange: 'week' | 'month') => {
    try {
      const data = await apiRequest<StepSummaryResponse>(`/health/steps/summary?range=${targetRange}`);
      setSummary(data);
      setGoalInput(String(data.stepGoal));
    } catch {
      // Handled gracefully by parent error boundary or toast
    }
  }, []);

  useEffect(() => {
    loadSummary(range);
  }, [range, loadSummary]);

  useEffect(() => {
    let active = true;
    getPrimaryStepProvider()
      .checkAvailability()
      .then((res) => {
        if (active) setAvailability(res);
      });
    return () => {
      active = false;
    };
  }, []);

  const reportProviderStatus = async (payload: {
    status: 'disconnected' | 'connected' | 'permission_revoked' | 'unavailable' | 'error';
    permissionState: 'unknown' | 'granted' | 'denied' | 'revoked' | 'history_restricted';
    errorCode?: string;
    errorMessage?: string;
  }) => {
    await apiRequest('/health/integrations/health_connect/status', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  };

  const handleConnectAndSync = async (isManualSync = false) => {
    setActionError(null);
    setSyncing(true);
    const provider = getPrimaryStepProvider();

    try {
      const avail = await provider.checkAvailability();
      setAvailability(avail);
      if (!avail.available) {
        setActionError(avail.message);
        pushToast(
          avail.reason === 'ANDROID_NATIVE_BRIDGE_REQUIRED'
            ? 'Android Health Connect requires the native Android wrapper.'
            : avail.message,
          'error',
        );
        if (isManualSync) {
          await reportProviderStatus({
            status: 'unavailable',
            permissionState: 'unknown',
            errorCode: avail.reason ?? 'UNAVAILABLE',
            errorMessage: avail.message,
          });
          await loadSummary(range);
        }
        return;
      }

      // Request ONLY android.permission.health.READ_STEPS
      let perm = await provider.getPermissionStatus();
      if (!perm.granted) {
        perm = await provider.requestStepPermission();
      }

      if (!perm.granted) {
        const revoked = perm.state === 'revoked';
        await reportProviderStatus({
          status: revoked ? 'permission_revoked' : 'error',
          permissionState: revoked ? 'revoked' : 'denied',
          errorCode: revoked ? 'PERMISSION_REVOKED' : 'PERMISSION_DENIED',
          errorMessage:
            perm.message ||
            'Step read permission (READ_STEPS) was not granted in Android Health Connect.',
        });
        setActionError(
          perm.message ||
            'Step read permission was denied or revoked. Grant READ_STEPS in Health Connect settings to resume syncing.',
        );
        await loadSummary(range);
        return;
      }

      // Support historical records up to historyDaysAllowed (30–90 days)
      const daysToFetch = Math.min(90, Math.max(7, perm.historyDaysAllowed || 30));
      const { startDate, endDate } = getDateRange(daysToFetch);
      const fetched = await provider.fetchDailySteps({ startDate, endDate });

      if (!fetched.ok) {
        if (fetched.permissionRevoked) {
          await reportProviderStatus({
            status: 'permission_revoked',
            permissionState: 'revoked',
            errorCode: fetched.errorCode ?? 'PERMISSION_REVOKED',
            errorMessage: fetched.errorMessage ?? 'READ_STEPS permission was revoked.',
          });
        } else {
          await reportProviderStatus({
            status: 'error',
            permissionState: perm.state,
            errorCode: fetched.errorCode ?? 'NATIVE_READ_FAILED',
            errorMessage: fetched.errorMessage ?? 'Unable to read Health Connect step totals.',
          });
        }
        setActionError(fetched.errorMessage || 'Synchronization failed.');
        await loadSummary(range);
        return;
      }

      const syncRes = await apiRequest<{
        inserted: number;
        updated: number;
        skipped: number;
        lastSyncedAt: string;
      }>('/health/steps/sync', {
        method: 'POST',
        body: JSON.stringify({
          provider: provider.id,
          triggerType: 'manual',
          requestedPermissions: [...provider.requiredPermissions],
          historyDaysAllowed: fetched.historyDaysAllowed,
          dateFrom: fetched.dateFrom,
          dateTo: fetched.dateTo,
          records: fetched.records,
        }),
      });

      pushToast(
        `Synced Health Connect: ${syncRes.inserted} new, ${syncRes.updated} updated, ${syncRes.skipped} unchanged.`,
      );
      await loadSummary(range);
      onUpdated?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to synchronize steps.';
      setActionError(msg);
      pushToast(msg, 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnect = async () => {
    try {
      await getPrimaryStepProvider().disconnect();
      await apiRequest('/health/integrations/health_connect/disconnect', {
        method: 'POST',
        body: JSON.stringify({ purgeSyncedRecords: purgeOnDisconnect }),
      });
      pushToast(
        purgeOnDisconnect
          ? 'Health Connect disconnected and synced step records removed.'
          : 'Health Connect disconnected. Existing step history kept.',
      );
      setDisconnectOpen(false);
      setPurgeOnDisconnect(false);
      setActionError(null);
      await loadSummary(range);
      onUpdated?.();
    } catch {
      pushToast('Unable to disconnect Health Connect.', 'error');
    }
  };

  const handleSaveGoal = async (e: FormEvent) => {
    e.preventDefault();
    const numeric = Number(goalInput);
    if (!Number.isFinite(numeric) || numeric < 500 || numeric > 100000) {
      pushToast('Enter a daily step goal between 500 and 100,000.', 'error');
      return;
    }
    try {
      await apiRequest('/health/steps/goal', {
        method: 'PATCH',
        body: JSON.stringify({ stepGoal: Math.round(numeric) }),
      });
      pushToast('Daily step goal updated.');
      setGoalOpen(false);
      await loadSummary(range);
      onUpdated?.();
    } catch {
      pushToast('Unable to save daily step goal.', 'error');
    }
  };

  const handleManualSteps = async (e: FormEvent) => {
    e.preventDefault();
    if (!manualSteps) return;
    try {
      const res = await apiRequest<{ preservedNativeSource: boolean; primarySource: string | null }>(
        '/health/activity',
        {
          method: 'POST',
          body: JSON.stringify({ logDate: manualDate, steps: Number(manualSteps) }),
        },
      );
      if (res.preservedNativeSource) {
        pushToast(
          `Saved manual backup entry. ${formatStepSourceLabel(res.primarySource as StepDayPoint['source'])} remains the primary source for ${manualDate}.`,
        );
      } else {
        pushToast('Steps saved to database.');
      }
      setManualSteps('');
      setManualOpen(false);
      await loadSummary(range);
      onUpdated?.();
    } catch {
      pushToast('Unable to save manual steps.', 'error');
    }
  };

  if (!summary) {
    return (
      <GlassCard>
        <div className="h-40 flex items-center justify-center text-xs lh-text-muted">
          Loading step tracker...
        </div>
      </GlassCard>
    );
  }

  const integration = summary.primaryIntegration;
  const isConnected = integration?.status === 'connected';
  const isRevoked = integration?.status === 'permission_revoked';
  const hasNativeBridge = availability?.available === true;
  const displayedStatus =
    integration?.status && integration.status !== 'disconnected'
      ? integration.status
      : hasNativeBridge
        ? 'disconnected'
        : 'unavailable';

  return (
    <div className="space-y-4">
      {/* Primary Step Tracking Card */}
      <GlassCard className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <ProgressRing
              value={summary.today.steps}
              max={summary.stepGoal}
              color="#0ea5e9"
              size={76}
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold flex items-center gap-1.5">
                  <Footprints className="w-4 h-4 text-sky-500" />
                  Step Tracking
                </h3>
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-600 dark:text-sky-400">
                  {formatStepSourceLabel(summary.today.source)}
                </span>
              </div>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-3xl font-bold tracking-tight tabular-nums">
                  {summary.today.steps.toLocaleString('en-IN')}
                </span>
                <span className="text-xs lh-text-muted tabular-nums">
                  / {summary.stepGoal.toLocaleString('en-IN')} steps ({summary.today.progressPct}%)
                </span>
              </div>
              <p className="text-[11px] lh-text-muted mt-1 flex items-center gap-1.5">
                <Clock className="w-3 h-3" />
                Last successful sync: {formatDateTime(integration?.lastSyncedAt)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setGoalOpen(true)}
              className="px-3 py-1.5 rounded-xl lh-glass-control text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Target className="w-3.5 h-3.5 text-sky-500" />
              Goal
              <Pencil className="w-3 h-3 lh-text-muted" />
            </button>
            <button
              type="button"
              onClick={() => setManualOpen(true)}
              className="px-3 py-1.5 rounded-xl lh-glass-control text-xs font-medium"
            >
              Log Manually
            </button>
            <button
              type="button"
              disabled={syncing}
              onClick={() => handleConnectAndSync(true)}
              className="px-3.5 py-1.5 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing...' : 'Sync Now'}
            </button>
          </div>
        </div>

        {/* Today Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t lh-border">
          <div className="rounded-2xl lh-glass-tile p-3">
            <div className="flex items-center gap-1.5 text-[11px] lh-text-muted">
              <Target className="w-3.5 h-3.5 text-sky-500" />
              Daily Progress
            </div>
            <div className="text-lg font-bold tabular-nums mt-0.5">{summary.today.progressPct}%</div>
            <div className="text-[11px] lh-text-muted tabular-nums">
              {Math.max(0, summary.stepGoal - summary.today.steps).toLocaleString('en-IN')} left
            </div>
          </div>

          <div className="rounded-2xl lh-glass-tile p-3">
            <div className="flex items-center gap-1.5 text-[11px] lh-text-muted">
              <Route className="w-3.5 h-3.5 text-emerald-500" />
              Distance {summary.today.isEstimatedMetrics ? '(est.)' : ''}
            </div>
            <div className="text-lg font-bold tabular-nums mt-0.5">
              {summary.today.distanceKm.toFixed(2)} km
            </div>
            <div className="text-[11px] lh-text-muted tabular-nums">
              {summary.totals.totalDistanceKm.toFixed(1)} km / {range === 'week' ? '7d' : '30d'}
            </div>
          </div>

          <div className="rounded-2xl lh-glass-tile p-3">
            <div className="flex items-center gap-1.5 text-[11px] lh-text-muted">
              <Flame className="w-3.5 h-3.5 text-amber-500" />
              Est. Calories
            </div>
            <div className="text-lg font-bold tabular-nums mt-0.5">
              {summary.today.estimatedCalories.toLocaleString('en-IN')} kcal
            </div>
            <div className="text-[11px] lh-text-muted tabular-nums">
              {summary.totals.totalEstimatedCalories.toLocaleString('en-IN')} kcal /{' '}
              {range === 'week' ? '7d' : '30d'}
            </div>
          </div>

          <div className="rounded-2xl lh-glass-tile p-3">
            <div className="flex items-center gap-1.5 text-[11px] lh-text-muted">
              <CheckCircle2 className="w-3.5 h-3.5 text-violet-500" />
              Goals Met ({range === 'week' ? '7d' : '30d'})
            </div>
            <div className="text-lg font-bold tabular-nums mt-0.5">
              {summary.totals.daysGoalMet} / {range === 'week' ? 7 : 30}
            </div>
            <div className="text-[11px] lh-text-muted tabular-nums">
              Avg {summary.totals.avgSteps.toLocaleString('en-IN')} / day
            </div>
          </div>
        </div>

        {/* Revoked Permission / Error / Browser Honest Banner */}
        {(actionError || isRevoked || integration?.status === 'error') && (
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/12 backdrop-blur-md p-3.5 flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <p className="font-semibold text-amber-800 dark:text-amber-300">
                  {isRevoked
                    ? 'Android Health Connect permission was revoked'
                    : integration?.status === 'error'
                      ? 'Last step synchronization encountered an error'
                      : 'Native Android bridge required'}
                </p>
                <p className="lh-text-muted leading-relaxed">
                  {actionError || integration?.lastErrorMessage}
                </p>
              </div>
            </div>
            {isRevoked && hasNativeBridge && (
              <button
                type="button"
                onClick={() => healthConnectProvider.openSystemSettings()}
                className="px-3 py-1.5 rounded-xl bg-amber-500 text-white text-xs font-semibold shrink-0"
              >
                Open Health Connect Settings
              </button>
            )}
          </div>
        )}

        {/* Weekly / Monthly Step Chart */}
        <div className="pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h4 className="text-sm font-semibold">
                {range === 'week' ? 'Weekly Step Activity' : 'Monthly Step Activity'}
              </h4>
              <p className="text-[11px] lh-text-muted">
                Real records from PostgreSQL · dashed line marks your {summary.stepGoal.toLocaleString('en-IN')} step goal
              </p>
            </div>
            <div className="inline-flex rounded-xl lh-glass-tile p-0.5">
              {(['week', 'month'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRange(r)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium capitalize ${
                    range === r ? 'lh-btn-primary' : 'lh-text-muted'
                  }`}
                >
                  {r === 'week' ? '7 Days' : '30 Days'}
                </button>
              ))}
            </div>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary.points} margin={{ top: 10, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: 'var(--lh-text-muted)' }}
                  axisLine={false}
                  tickLine={false}
                  interval={range === 'month' ? 4 : 0}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: 'var(--lh-text-muted)' }}
                  axisLine={false}
                  tickLine={false}
                />
                <ReferenceLine
                  y={summary.stepGoal}
                  stroke="#10b981"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(14,165,233,0.08)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload as StepDayPoint;
                    return (
                      <div className="rounded-xl lh-tooltip-glass p-2.5 text-xs">
                        <div className="font-semibold mb-1">{pt.date}</div>
                        <div className="tabular-nums font-bold text-sky-500">
                          {pt.steps.toLocaleString('en-IN')} steps
                        </div>
                        <div className="tabular-nums lh-text-muted">
                          {pt.distanceKm.toFixed(2)} km · {pt.estimatedCalories} kcal (est.)
                        </div>
                        <div className="text-[11px] lh-text-muted mt-1">
                          Source: {formatStepSourceLabel(pt.source)}
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="steps" radius={[6, 6, 0, 0]} maxBarSize={36}>
                  {summary.points.map((entry) => (
                    <Cell
                      key={entry.date}
                      fill={
                        entry.goalMet
                          ? '#10b981'
                          : entry.source === 'health_connect'
                            ? '#0ea5e9'
                            : entry.steps > 0
                              ? '#38bdf8'
                              : 'rgba(148,163,184,0.22)'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          {summary.totals.daysWithData === 0 && (
            <p className="text-xs lh-text-muted text-center mt-2">
              No step records synced yet for this period. Connect the Android Health Connect wrapper or log steps manually.
            </p>
          )}
        </div>
      </GlassCard>

      {/* Android Health Connect Status & Modular Provider Card */}
      {!compact && (
        <GlassCard className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <Smartphone className="w-4 h-4 text-sky-500" />
                <h4 className="text-sm font-bold">Android Health Connect (Primary Source)</h4>
                <StatusLabel status={displayedStatus} />
              </div>
              <p className="text-xs lh-text-muted max-w-2xl leading-relaxed">
                Standard web browsers cannot directly read Android Health Connect. Install or open Life Hub inside the compatible Android native wrapper (<code className="text-[11px] font-mono">android-health-connect/</code>) to read real daily totals with strict duplicate prevention.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={syncing}
                onClick={() => handleConnectAndSync(false)}
                className="px-3.5 py-1.5 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {isConnected ? 'Re-verify & Sync' : 'Connect Step Access'}
              </button>
              {isConnected && (
                <button
                  type="button"
                  onClick={() => setDisconnectOpen(true)}
                  className="px-3 py-1.5 rounded-xl border border-rose-500/30 text-rose-500 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-rose-500/10"
                >
                  <Link2Off className="w-3.5 h-3.5" />
                  Disconnect
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="rounded-2xl lh-glass-tile p-3 space-y-1">
              <div className="lh-text-muted font-medium">Permission Scope (Least Privilege)</div>
              <div className="font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 break-all">
                android.permission.health.READ_STEPS
              </div>
              <div className="text-[11px] lh-text-muted">
                No write access or unrelated health permissions requested.
              </div>
            </div>
            <div className="rounded-2xl lh-glass-tile p-3 space-y-1">
              <div className="lh-text-muted font-medium">Historical Window</div>
              <div className="font-semibold tabular-nums">
                Up to {integration?.historyDaysAllowed ?? 30} days
              </div>
              <div className="text-[11px] lh-text-muted">
                {integration?.permissionState === 'history_restricted'
                  ? 'Android Health Connect limits access to recent history unless extended permission is granted.'
                  : 'Deduplicated daily totals via aggregateGroupByPeriod.'}
              </div>
            </div>
            <div className="rounded-2xl lh-glass-tile p-3 space-y-1">
              <div className="lh-text-muted font-medium">Future Modular Source</div>
              <div className="font-semibold">Apple Health (HealthKit)</div>
              <div className="text-[11px] lh-text-muted">
                Adapter ready for <span className="font-mono">HKQuantityTypeIdentifierStepCount</span> in a future iOS wrapper.
              </div>
            </div>
          </div>

          {/* Toggle Sync History */}
          <div className="pt-2 border-t lh-border">
            <button
              type="button"
              onClick={() => setSyncHistoryOpen((v) => !v)}
              className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline"
            >
              {syncHistoryOpen ? 'Hide sync history' : `View recent sync history (${summary.syncLogs.length})`}
            </button>
            {syncHistoryOpen && (
              <div className="mt-3 overflow-x-auto">
                {summary.syncLogs.length === 0 ? (
                  <p className="text-xs lh-text-muted py-3">
                    No Health Connect sync attempts recorded yet.
                  </p>
                ) : (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left lh-text-muted border-b lh-border">
                        <th className="py-2 pr-3 font-medium">Time</th>
                        <th className="py-2 pr-3 font-medium">Provider</th>
                        <th className="py-2 pr-3 font-medium">Status</th>
                        <th className="py-2 pr-3 font-medium">Inserted / Updated / Skipped</th>
                        <th className="py-2 font-medium">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y lh-border">
                      {summary.syncLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="py-2 pr-3 whitespace-nowrap tabular-nums">
                            {formatDateTime(log.completedAt)}
                          </td>
                          <td className="py-2 pr-3 whitespace-nowrap">
                            {formatStepSourceLabel(log.provider as StepDayPoint['source'])}
                          </td>
                          <td className="py-2 pr-3 whitespace-nowrap capitalize font-medium">
                            {log.status.replace('_', ' ')}
                          </td>
                          <td className="py-2 pr-3 whitespace-nowrap tabular-nums">
                            {log.recordsInserted} / {log.recordsUpdated} / {log.recordsSkipped}
                          </td>
                          <td className="py-2 lh-text-muted">
                            {log.errorMessage || (log.dateFrom ? `${log.dateFrom} → ${log.dateTo}` : '—')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        </GlassCard>
      )}

      {/* Customize Daily Step Goal Modal */}
      <Modal open={goalOpen} onClose={() => setGoalOpen(false)} title="Customize Daily Step Goal">
        <form onSubmit={handleSaveGoal} className="space-y-4">
          <p className="text-xs lh-text-muted">
            Your goal applies across Health, Dashboard rings, and weekly/monthly progress charts.
          </p>
          <div>
            <label className="text-xs font-medium lh-text-muted block mb-1">Daily Steps Target</label>
            <input
              type="number"
              min={500}
              max={100000}
              step={100}
              required
              value={goalInput}
              onChange={(e) => setGoalInput(e.target.value)}
              className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {[5000, 8000, 10000, 12000, 15000].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setGoalInput(String(preset))}
                className="px-3 py-1 rounded-lg lh-glass-control text-xs font-medium tabular-nums"
              >
                {preset.toLocaleString('en-IN')}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setGoalOpen(false)}
              className="px-4 py-2 rounded-xl lh-glass-control text-xs font-medium"
            >
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-xs font-semibold">
              Save Goal
            </button>
          </div>
        </form>
      </Modal>

      {/* Manual Step Entry Modal */}
      <Modal open={manualOpen} onClose={() => setManualOpen(false)} title="Log Steps Manually">
        <form onSubmit={handleManualSteps} className="space-y-4">
          <p className="text-xs lh-text-muted">
            Manual entries are stored separately with source <span className="font-medium">manual</span>. When Android Health Connect data exists for the same date, Health Connect remains the primary source to avoid duplicate counts.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs lh-text-muted block mb-1">Date</label>
              <input
                type="date"
                required
                value={manualDate}
                onChange={(e) => setManualDate(e.target.value)}
                className="lh-input w-full rounded-xl px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="text-xs lh-text-muted block mb-1">Steps</label>
              <input
                type="number"
                min={0}
                max={200000}
                required
                value={manualSteps}
                onChange={(e) => setManualSteps(e.target.value)}
                placeholder="e.g., 7500"
                className="lh-input w-full rounded-xl px-3 py-2.5 text-sm font-mono-num"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setManualOpen(false)}
              className="px-4 py-2 rounded-xl lh-glass-control text-xs font-medium"
            >
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-xs font-semibold">
              Save Steps
            </button>
          </div>
        </form>
      </Modal>

      {/* Disconnect Confirmation Modal */}
      <Modal open={disconnectOpen} onClose={() => setDisconnectOpen(false)} title="Disconnect Health Connect">
        <div className="space-y-4">
          <p className="text-xs lh-text-muted leading-relaxed">
            Disconnecting stops future step synchronization and clears granted scope state in Life Hub. You can also revoke <code className="font-mono">READ_STEPS</code> anytime inside Android Health Connect settings.
          </p>
          <label className="flex items-start gap-2.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={purgeOnDisconnect}
              onChange={(e) => setPurgeOnDisconnect(e.target.checked)}
              className="mt-0.5 rounded"
            />
            <span>Also delete previously synced Health Connect step records (manual entries will be kept).</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDisconnectOpen(false)}
              className="px-4 py-2 rounded-xl lh-glass-control text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDisconnect}
              className="px-5 py-2 rounded-xl bg-rose-500 text-white text-xs font-semibold"
            >
              Disconnect
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
