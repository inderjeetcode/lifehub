import { useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../lib/api.ts';
import { formatINR } from '../shared/constants.ts';
import { ErrorState, GlassCard, LoadingState } from '../components/ui/Primitives.tsx';

interface AnalyticsPayload {
  rangeDays: number;
  productivity: {
    totalTasks: number;
    completedCount: number;
    pendingCount: number;
    completionRate: number;
    daily: Array<{ date: string; label: string; created: number; completed: number }>;
  };
  finance: {
    totalIncome: number;
    totalExpense: number;
    netSavings: number;
    categoryBreakdown: Array<{ name: string; color: string; value: number }>;
  };
  health: {
    avgSteps: number;
    avgWaterMl: number;
    avgSleepHours: number;
    totalWorkouts: number;
    totalWorkoutMinutes: number;
    dailySteps: Array<{ date: string; steps: number; waterMl: number; weightKg: number | null }>;
    sleepTrend: Array<{ date: string; hours: number }>;
  };
  study: {
    totalStudyHours: number;
    pomodoroCount: number;
    scheduledSessions: number;
    courses: Array<{ name: string; progress: number; status: string; color: string }>;
  };
}

export function AnalyticsPage() {
  const [range, setRange] = useState(30);
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await apiRequest<AnalyticsPayload>(`/analytics?days=${range}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load analytics.');
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <LoadingState label="Computing analytics from your records..." />;
  if (error || !data) return <ErrorState message={error || 'No data'} onRetry={load} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Analytics</h2>
          <p className="text-sm lh-text-muted">Calculated directly from your saved tasks, finances, health logs, and study history.</p>
        </div>
        <div className="flex items-center p-1 rounded-xl lh-glass-tile">
          {[7, 14, 30, 90].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setRange(d)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium tabular-nums ${range === d ? 'lh-btn-primary' : 'lh-text-muted'}`}
            >
              {d}d
            </button>
          ))}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <GlassCard>
          <p className="text-xs lh-text-muted">Task Completion Rate</p>
          <div className="text-2xl font-bold font-display tabular-nums mt-1">{data.productivity.completionRate}%</div>
          <p className="text-[11px] lh-text-muted mt-0.5 tabular-nums">{data.productivity.completedCount} done · {data.productivity.pendingCount} pending</p>
        </GlassCard>
        <GlassCard>
          <p className="text-xs lh-text-muted">Net Savings ({range}d)</p>
          <div className="text-2xl font-bold font-display tabular-nums mt-1">{formatINR(data.finance.netSavings)}</div>
          <p className="text-[11px] lh-text-muted mt-0.5 tabular-nums">In {formatINR(data.finance.totalIncome, true)} · Out {formatINR(data.finance.totalExpense, true)}</p>
        </GlassCard>
        <GlassCard>
          <p className="text-xs lh-text-muted">Avg Daily Steps</p>
          <div className="text-2xl font-bold font-display tabular-nums mt-1">{data.health.avgSteps.toLocaleString('en-IN')}</div>
          <p className="text-[11px] lh-text-muted mt-0.5 tabular-nums">Avg sleep {data.health.avgSleepHours} h · {data.health.totalWorkouts} workouts</p>
        </GlassCard>
        <GlassCard>
          <p className="text-xs lh-text-muted">Study Focus Hours</p>
          <div className="text-2xl font-bold font-display tabular-nums mt-1">{data.study.totalStudyHours} h</div>
          <p className="text-[11px] lh-text-muted mt-0.5 tabular-nums">{data.study.pomodoroCount} Pomodoro sessions</p>
        </GlassCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GlassCard>
          <h3 className="text-base font-semibold mb-1">Productivity Activity</h3>
          <p className="text-xs lh-text-muted mb-4">Tasks created vs completed</p>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.productivity.daily} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--lh-text-muted)' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: 'var(--lh-text-muted)' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--lh-surface-tooltip)',
                    backdropFilter: 'blur(18px) saturate(1.4)',
                    borderColor: 'var(--lh-border)',
                    borderRadius: '14px',
                    boxShadow: 'var(--lh-shadow-elevated)',
                    fontSize: '12px',
                  }}
                />
                <Area type="monotone" dataKey="created" name="Created" stroke="#8b5cf6" fill="rgba(139,92,246,0.12)" strokeWidth={2} />
                <Area type="monotone" dataKey="completed" name="Completed" stroke="#10b981" fill="rgba(16,185,129,0.2)" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard>
          <h3 className="text-base font-semibold mb-1">Spending by Category ({range}d)</h3>
          <p className="text-xs lh-text-muted mb-4">Recorded expenses in INR</p>
          {data.finance.categoryBreakdown.length === 0 ? (
            <p className="text-xs lh-text-muted py-16 text-center">No expenses recorded in this period.</p>
          ) : (
            <div className="grid sm:grid-cols-2 gap-4 items-center">
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={data.finance.categoryBreakdown} dataKey="value" nameKey="name" innerRadius={42} outerRadius={72} paddingAngle={2}>
                      {data.finance.categoryBreakdown.map((c) => (
                        <Cell key={c.name} fill={c.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(v) => formatINR(Number(v))}
                      contentStyle={{
                        backgroundColor: 'var(--lh-surface-tooltip)',
                        backdropFilter: 'blur(18px) saturate(1.4)',
                        borderColor: 'var(--lh-border)',
                        borderRadius: '14px',
                        boxShadow: 'var(--lh-shadow-elevated)',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2">
                {data.finance.categoryBreakdown.slice(0, 6).map((c) => (
                  <div key={c.name} className="flex items-center justify-between text-xs gap-2">
                    <span className="flex items-center gap-2 truncate">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                      <span className="truncate">{c.name}</span>
                    </span>
                    <span className="font-semibold tabular-nums">{formatINR(c.value)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </GlassCard>

        <GlassCard>
          <h3 className="text-base font-semibold mb-1">Steps & Water Logs</h3>
          <p className="text-xs lh-text-muted mb-4">Logged daily activity metrics</p>
          {data.health.dailySteps.length === 0 ? (
            <p className="text-xs lh-text-muted py-16 text-center">Log daily steps or water in Health to view trends.</p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.health.dailySteps} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: 'var(--lh-text-muted)' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: 'var(--lh-text-muted)' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--lh-surface-tooltip)',
                      backdropFilter: 'blur(18px) saturate(1.4)',
                      borderColor: 'var(--lh-border)',
                      borderRadius: '14px',
                      boxShadow: 'var(--lh-shadow-elevated)',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="steps" name="Steps" fill="#0ea5e9" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </GlassCard>

        <GlassCard>
          <h3 className="text-base font-semibold mb-1">Sleep Duration Trend</h3>
          <p className="text-xs lh-text-muted mb-4">Recorded hours per night</p>
          {data.health.sleepTrend.length === 0 ? (
            <p className="text-xs lh-text-muted py-16 text-center">No sleep entries recorded in this period.</p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.health.sleepTrend} margin={{ top: 8, right: 12, left: -24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: 'var(--lh-text-muted)' }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 12]} tick={{ fontSize: 10, fill: 'var(--lh-text-muted)' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--lh-surface-tooltip)',
                      backdropFilter: 'blur(18px) saturate(1.4)',
                      borderColor: 'var(--lh-border)',
                      borderRadius: '14px',
                      boxShadow: 'var(--lh-shadow-elevated)',
                      fontSize: '12px',
                    }}
                  />
                  <Line type="monotone" dataKey="hours" name="Hours" stroke="#8b5cf6" strokeWidth={2.5} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </GlassCard>
      </div>

      {data.study.courses.length > 0 && (
        <GlassCard>
          <h3 className="text-base font-semibold mb-4">Course Completion Progress</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {data.study.courses.map((c) => (
              <div key={c.name} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium truncate">{c.name}</span>
                  <span className="tabular-nums font-semibold">{c.progress}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-500/15 overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${c.progress}%`, backgroundColor: c.color }} />
                </div>
              </div>
            ))}
          </div>
        </GlassCard>
      )}
    </div>
  );
}
