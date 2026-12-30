import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  DndContext,
  PointerSensor,
  KeyboardSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  GripVertical,
  LayoutGrid,
  Plus,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Target,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../lib/api.ts';
import { ALL_WIDGETS, formatINR, formatShortDate, type NavRoute, type WidgetType } from '../shared/constants.ts';
import type { DashboardWidgetRecord, PersonalGoalRecord, TaskRecord } from '../shared/types.ts';
import { EmptyState, ErrorState, GlassCard, LoadingState, Modal, ProgressRing, useToast } from '../components/ui/Primitives.tsx';

interface DashboardPayload {
  widgets: DashboardWidgetRecord[];
  unreadNotificationCount: number;
  tasks: {
    total: number;
    completedCount: number;
    pendingCount: number;
    overdueCount: number;
    completionRate: number;
    todaysTasks: TaskRecord[];
    recentCompleted: TaskRecord[];
    productivityTrend: Array<{ date: string; day: string; completed: number; due: number }>;
  };
  events: {
    upcoming: Array<{ id: string; title: string; startAt: string; color: string; eventType: string }>;
    reminders: Array<{ id: string; title: string; scheduledAt: string }>;
  };
  finance: {
    totalBalance: number;
    monthlyIncome: number;
    monthlyExpense: number;
    monthlySavings: number;
    accountCount: number;
  };
  health: {
    steps: number;
    waterMl: number;
    weightKg: number | null;
    calories: number;
    sleepMinutes: number;
    stepGoal: number;
    waterGoalMl: number;
    sleepGoalMinutes: number;
    calorieGoal: number;
  };
  study: {
    activeCoursesCount: number;
    completedCoursesCount: number;
    avgCourseProgress: number;
    focusMinutesWeek: number;
    pomodoroCompletedCount: number;
    courses: Array<{ id: string; name: string; progress: number; color: string }>;
  };
  goals: PersonalGoalRecord[];
  dailyActivity: Array<{ date: string; day: string; steps: number; focusSessions: number; tasksDone: number }>;
}

function SortableWidget({
  widget,
  editMode,
  onResize,
  onRemove,
  children,
}: {
  widget: DashboardWidgetRecord;
  editMode: boolean;
  onResize: (size: 'small' | 'medium' | 'large') => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: widget.widgetType,
    disabled: !editMode,
  });

  const colSpanClass =
    widget.size === 'large'
      ? 'md:col-span-2 xl:col-span-3'
      : widget.size === 'medium'
        ? 'md:col-span-2 xl:col-span-2'
        : 'md:col-span-1 xl:col-span-1';

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.65 : 1,
      }}
      className={`${colSpanClass} min-w-0`}
    >
      <GlassCard className={`h-full flex flex-col ${editMode ? 'ring-1 ring-sky-500/40' : ''}`}>
        {editMode && (
          <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b lh-border">
            <button
              type="button"
              {...attributes}
              {...listeners}
              className="flex items-center gap-1.5 text-xs font-medium lh-text-muted cursor-grab active:cursor-grabbing"
              aria-label="Drag to reorder widget"
            >
              <GripVertical className="w-4 h-4" />
              <span>Drag</span>
            </button>
            <div className="flex items-center gap-1">
              {(['small', 'medium', 'large'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => onResize(sz)}
                  className={`px-2 py-1 text-[11px] font-medium rounded-lg transition-all ${
                    widget.size === sz
                      ? 'lh-btn-primary'
                      : 'lh-glass-control lh-text-muted'
                  }`}
                >
                  {sz[0]?.toUpperCase()}
                </button>
              ))}
              <button
                type="button"
                onClick={onRemove}
                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 ml-1"
                aria-label="Remove widget"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
        {children}
      </GlassCard>
    </div>
  );
}

export function DashboardPage({
  onNavigate,
  onOpenTask,
  refreshKey,
}: {
  onNavigate: (route: NavRoute) => void;
  onOpenTask: (taskId: string) => void;
  refreshKey: number;
}) {
  const { pushToast } = useToast();
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [draftWidgets, setDraftWidgets] = useState<DashboardWidgetRecord[]>([]);
  const [savingLayout, setSavingLayout] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const fetchDashboard = useCallback(async () => {
    try {
      setError(null);
      const res = await apiRequest<DashboardPayload>('/dashboard');
      setData(res);
      setDraftWidgets(res.widgets.filter((w) => w.isVisible));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard, refreshKey]);

  const handleToggleTask = async (taskId: string) => {
    try {
      await apiRequest(`/tasks/${taskId}/complete`, { method: 'POST' });
      fetchDashboard();
    } catch {
      pushToast('Unable to update task.', 'error');
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setDraftWidgets((items) => {
      const oldIdx = items.findIndex((i) => i.widgetType === active.id);
      const newIdx = items.findIndex((i) => i.widgetType === over.id);
      return arrayMove(items, oldIdx, newIdx).map((item, idx) => ({ ...item, position: idx }));
    });
  };

  const handleSaveLayout = async () => {
    setSavingLayout(true);
    try {
      const payload = draftWidgets.map((w, idx) => ({
        widgetType: w.widgetType,
        position: idx,
        size: w.size,
        isVisible: true,
        configuration: w.configuration ?? {},
      }));
      await apiRequest('/dashboard/widgets', {
        method: 'PUT',
        body: JSON.stringify({ widgets: payload }),
      });
      setEditMode(false);
      pushToast('Dashboard layout saved.');
      fetchDashboard();
    } catch {
      pushToast('Unable to save layout.', 'error');
    } finally {
      setSavingLayout(false);
    }
  };

  const handleDiscardLayout = () => {
    if (data) setDraftWidgets(data.widgets.filter((w) => w.isVisible));
    setEditMode(false);
  };

  const handleAddWidget = (type: WidgetType) => {
    const meta = ALL_WIDGETS.find((m) => m.type === type);
    if (!meta) return;
    if (draftWidgets.some((w) => w.widgetType === type)) return;
    setDraftWidgets((prev) => [
      ...prev,
      {
        id: `temp-${type}`,
        widgetType: type,
        position: prev.length,
        size: meta.defaultSize,
        isVisible: true,
        configuration: {},
      },
    ]);
    setAddModalOpen(false);
  };

  if (loading) return <LoadingState label="Preparing your dashboard..." />;
  if (error || !data) return <ErrorState message={error || 'No data'} onRetry={fetchDashboard} />;

  const missingWidgets = ALL_WIDGETS.filter(
    (meta) => !draftWidgets.some((w) => w.widgetType === meta.type),
  );

  const renderWidgetContent = (type: WidgetType) => {
    switch (type) {
      case 'todays_tasks':
        return (
          <div className="flex flex-col h-full">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-base font-semibold">Today's Tasks</h3>
                <p className="text-xs lh-text-muted tabular-nums">
                  {data.tasks.pendingCount} pending · {data.tasks.overdueCount} overdue
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('tasks')}
                className="text-xs font-medium text-sky-600 dark:text-sky-400 inline-flex items-center gap-1 hover:underline whitespace-nowrap"
              >
                View all <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {data.tasks.todaysTasks.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="w-6 h-6" />}
                title="All caught up today"
                description="No overdue or due tasks waiting right now."
                actionLabel="Manage Tasks"
                onAction={() => onNavigate('tasks')}
              />
            ) : (
              <div className="divide-y lh-border">
                {data.tasks.todaysTasks.map((t) => (
                  <div key={t.id} className="flex items-center gap-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => handleToggleTask(t.id)}
                      className="w-5 h-5 rounded-md border lh-border flex items-center justify-center hover:border-sky-500 shrink-0"
                      aria-label={`Mark ${t.title} complete`}
                    />
                    <button
                      type="button"
                      onClick={() => onOpenTask(t.id)}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="text-sm font-medium truncate">{t.title}</div>
                      <div className="text-xs lh-text-muted">
                        {t.priority.charAt(0).toUpperCase() + t.priority.slice(1)} priority · {formatShortDate(t.dueDate)}
                      </div>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        );

      case 'completed_tasks':
        return (
          <div className="flex flex-col justify-between h-full">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold">Completed Tasks</h3>
                <p className="text-xs lh-text-muted mt-0.5">Completion rate</p>
              </div>
              <ProgressRing value={data.tasks.completedCount} max={Math.max(1, data.tasks.total)} color="var(--lh-secondary)" />
            </div>
            <div className="mt-4">
              <div className="text-3xl font-bold tabular-nums font-display">
                {data.tasks.completedCount}
                <span className="text-base font-normal lh-text-muted"> / {data.tasks.total}</span>
              </div>
              <div className="mt-3 space-y-1.5">
                {data.tasks.recentCompleted.slice(0, 2).map((t) => (
                  <div key={t.id} className="flex items-center gap-2 text-xs lh-text-muted truncate">
                    <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span className="truncate">{t.title}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );

      case 'finance_overview':
        return (
          <div className="flex flex-col h-full">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-emerald-500" />
                <h3 className="text-base font-semibold">Finance Overview</h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('finance')}
                className="text-xs font-medium text-sky-600 dark:text-sky-400 inline-flex items-center gap-1 hover:underline whitespace-nowrap"
              >
                Open <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div>
              <p className="text-xs lh-text-muted">Total Balance ({data.finance.accountCount} accounts)</p>
              <div className="text-3xl font-bold font-display tabular-nums mt-0.5">
                {formatINR(data.finance.totalBalance)}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 mt-5 pt-4 border-t lh-border">
              <div>
                <p className="text-[11px] lh-text-muted">Income</p>
                <p className="text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {formatINR(data.finance.monthlyIncome, true)}
                </p>
              </div>
              <div>
                <p className="text-[11px] lh-text-muted">Expenses</p>
                <p className="text-sm font-semibold tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
                  {formatINR(data.finance.monthlyExpense, true)}
                </p>
              </div>
              <div>
                <p className="text-[11px] lh-text-muted">Savings</p>
                <p className="text-sm font-semibold tabular-nums mt-0.5">
                  {formatINR(data.finance.monthlySavings, true)}
                </p>
              </div>
            </div>
          </div>
        );

      case 'health_overview':
        return (
          <div className="flex flex-col h-full">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-cyan-500" />
                <h3 className="text-base font-semibold">Health Overview</h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('health')}
                className="text-xs font-medium text-sky-600 dark:text-sky-400 inline-flex items-center gap-1 hover:underline whitespace-nowrap"
              >
                Track <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 items-center mt-auto mb-auto">
              <div className="flex flex-col items-center text-center gap-1.5">
                <ProgressRing value={data.health.steps} max={data.health.stepGoal} size={58} color="#0ea5e9" />
                <div className="text-xs font-semibold tabular-nums">{data.health.steps.toLocaleString('en-IN')}</div>
                <div className="text-[11px] lh-text-muted">Steps</div>
              </div>
              <div className="flex flex-col items-center text-center gap-1.5">
                <ProgressRing value={data.health.waterMl} max={data.health.waterGoalMl} size={58} color="#06b6d4" />
                <div className="text-xs font-semibold tabular-nums">{(data.health.waterMl / 1000).toFixed(2)}L</div>
                <div className="text-[11px] lh-text-muted">Water</div>
              </div>
              <div className="flex flex-col items-center text-center gap-1.5">
                <ProgressRing value={data.health.sleepMinutes} max={data.health.sleepGoalMinutes} size={58} color="#8b5cf6" />
                <div className="text-xs font-semibold tabular-nums">{(data.health.sleepMinutes / 60).toFixed(1)}h</div>
                <div className="text-[11px] lh-text-muted">Sleep</div>
              </div>
              <div className="flex flex-col items-center text-center gap-1.5">
                <ProgressRing value={data.health.calories} max={data.health.calorieGoal} size={58} color="#10b981" />
                <div className="text-xs font-semibold tabular-nums">{data.health.calories}</div>
                <div className="text-[11px] lh-text-muted">kcal</div>
              </div>
            </div>
          </div>
        );

      case 'upcoming_events':
        return (
          <div className="flex flex-col h-full">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-violet-500" />
                <h3 className="text-base font-semibold">Upcoming Events</h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('calendar')}
                className="text-xs font-medium text-sky-600 dark:text-sky-400 inline-flex items-center gap-1 hover:underline whitespace-nowrap"
              >
                Calendar <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {data.events.upcoming.length === 0 ? (
              <EmptyState
                icon={<Calendar className="w-6 h-6" />}
                title="Clear schedule ahead"
                description="No events scheduled for the next 7 days."
                actionLabel="Open Calendar"
                onAction={() => onNavigate('calendar')}
              />
            ) : (
              <div className="divide-y lh-border">
                {data.events.upcoming.slice(0, 4).map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ev.color }} />
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">{ev.title}</div>
                        <div className="text-xs lh-text-muted">
                          {new Date(ev.startAt).toLocaleString('en-IN', {
                            weekday: 'short',
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );

      case 'study_progress':
        return (
          <div className="flex flex-col h-full">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-amber-500" />
                <h3 className="text-base font-semibold">Study Progress</h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('study')}
                className="text-xs font-medium text-sky-600 dark:text-sky-400 inline-flex items-center gap-1 hover:underline whitespace-nowrap"
              >
                Study <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div>
                <p className="text-[11px] lh-text-muted">Focus this week</p>
                <p className="text-xl font-bold tabular-nums font-display">{data.study.focusMinutesWeek} min</p>
              </div>
              <div>
                <p className="text-[11px] lh-text-muted">Avg Course Progress</p>
                <p className="text-xl font-bold tabular-nums font-display">{data.study.avgCourseProgress}%</p>
              </div>
            </div>
            <div className="space-y-2.5">
              {data.study.courses.slice(0, 3).map((c) => (
                <div key={c.id}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium truncate">{c.name}</span>
                    <span className="tabular-nums lh-text-muted">{c.progress}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-500/15 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${c.progress}%`, backgroundColor: c.color }}
                    />
                  </div>
                </div>
              ))}
              {data.study.courses.length === 0 && (
                <p className="text-xs lh-text-muted">Add a course in Study to track progress here.</p>
              )}
            </div>
          </div>
        );

      case 'weekly_goals':
        return (
          <div className="flex flex-col h-full">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-violet-500" />
                <h3 className="text-base font-semibold">Weekly Goals</h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('goals')}
                className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
              >
                Manage
              </button>
            </div>
            {data.goals.length === 0 ? (
              <p className="text-xs lh-text-muted my-auto">Set weekly or monthly goals to monitor progress.</p>
            ) : (
              <div className="space-y-3">
                {data.goals.slice(0, 3).map((g) => {
                  const pct = Math.min(100, Math.round((Number(g.currentValue) / Math.max(1, Number(g.targetValue))) * 100));
                  return (
                    <div key={g.id}>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-medium truncate">{g.title}</span>
                        <span className="tabular-nums lh-text-muted">{pct}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-500/15 overflow-hidden">
                        <div className="h-full rounded-full bg-violet-500" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );

      case 'productivity_overview':
        return (
          <div className="flex flex-col h-full">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-base font-semibold">Productivity Overview</h3>
                <p className="text-xs lh-text-muted">Tasks due vs completed over the past 7 days</p>
              </div>
            </div>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.tasks.productivityTrend} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                  <defs>
                    <linearGradient id="lhProdDone" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: 'var(--lh-text-muted)' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--lh-text-muted)' }} axisLine={false} tickLine={false} />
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
                  <Area type="monotone" dataKey="due" name="Due" stroke="#8b5cf6" fill="transparent" strokeWidth={2} strokeDasharray="4 4" />
                  <Area type="monotone" dataKey="completed" name="Completed" stroke="#0ea5e9" fill="url(#lhProdDone)" strokeWidth={2.5} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        );

      case 'daily_activity':
        return (
          <div className="flex flex-col h-full">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-base font-semibold">Daily Activity</h3>
                <p className="text-xs lh-text-muted">Tasks completed and Pomodoro focus sessions logged daily</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('analytics')}
                className="text-xs font-medium text-sky-600 dark:text-sky-400 inline-flex items-center gap-1 hover:underline whitespace-nowrap"
              >
                Full Analytics <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.dailyActivity} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: 'var(--lh-text-muted)' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--lh-text-muted)' }} axisLine={false} tickLine={false} />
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
                  <Bar dataKey="tasksDone" name="Tasks Completed" fill="#10b981" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="focusSessions" name="Focus Sessions" fill="#0ea5e9" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Overview</h2>
          <p className="text-sm lh-text-muted">Your live summary across tasks, calendar, INR finance, health, and study.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {!editMode ? (
            <button
              type="button"
              onClick={() => setEditMode(true)}
              className="px-3.5 py-2 rounded-xl lh-glass-control text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> Edit Dashboard
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setAddModalOpen(true)}
                className="px-3 py-2 rounded-xl lh-glass-control text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" /> Add Widget
              </button>
              <button
                type="button"
                onClick={handleDiscardLayout}
                className="px-3 py-2 rounded-xl lh-glass-control text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Discard Changes
              </button>
              <button
                type="button"
                onClick={handleSaveLayout}
                disabled={savingLayout}
                className="px-4 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" /> {savingLayout ? 'Saving...' : 'Save Layout'}
              </button>
            </>
          )}
        </div>
      </div>

      {editMode && (
        <div className="rounded-2xl bg-sky-500/12 backdrop-blur-md border border-sky-500/25 px-4 py-2.5 text-xs text-sky-800 dark:text-sky-200 flex items-center gap-2">
          <LayoutGrid className="w-4 h-4 shrink-0" />
          <span>Edit Mode active. Drag widgets to reorder, choose Small (S), Medium (M), or Large (L), then click Save Layout. Changes are not permanent until saved.</span>
        </div>
      )}

      {draftWidgets.length === 0 ? (
        <GlassCard>
          <EmptyState
            icon={<LayoutGrid className="w-6 h-6" />}
            title="No widgets visible"
            description="Add widgets to personalize your Life Hub dashboard."
            actionLabel="Add Widget"
            onAction={() => {
              setEditMode(true);
              setAddModalOpen(true);
            }}
          />
        </GlassCard>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={draftWidgets.map((w) => w.widgetType)} strategy={rectSortingStrategy}>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5">
              {draftWidgets.map((w) => (
                <SortableWidget
                  key={w.widgetType}
                  widget={w}
                  editMode={editMode}
                  onResize={(sz) =>
                    setDraftWidgets((prev) =>
                      prev.map((item) => (item.widgetType === w.widgetType ? { ...item, size: sz } : item)),
                    )
                  }
                  onRemove={() =>
                    setDraftWidgets((prev) => prev.filter((item) => item.widgetType !== w.widgetType))
                  }
                >
                  {renderWidgetContent(w.widgetType)}
                </SortableWidget>
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}

      <Modal open={addModalOpen} onClose={() => setAddModalOpen(false)} title="Add Dashboard Widget">
        {missingWidgets.length === 0 ? (
          <p className="text-sm lh-text-muted py-4 text-center">All available widgets are currently on your dashboard.</p>
        ) : (
          <div className="space-y-2">
            {missingWidgets.map((meta) => (
              <button
                key={meta.type}
                type="button"
                onClick={() => handleAddWidget(meta.type)}
                className="w-full p-3.5 rounded-2xl lh-glass-tile hover:scale-[1.01] transition-all flex items-center justify-between gap-3 text-left"
              >
                <div>
                  <div className="text-sm font-semibold">{meta.title}</div>
                  <div className="text-xs lh-text-muted">{meta.description}</div>
                </div>
                <Plus className="w-4 h-4 text-sky-500 shrink-0" />
              </button>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
