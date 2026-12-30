import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  Droplets,
  Dumbbell,
  Moon,
  Plus,
  Scale,
  Trash2,
  Utensils,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../lib/api.ts';
import { formatShortDate, getTodayIsoDate } from '../shared/constants.ts';
import type {
  HealthDailyLogRecord,
  HealthGoalRecord,
  HealthIntegrationRecord,
  NutritionLogRecord,
  SleepLogRecord,
  WorkoutSessionRecord,
} from '../shared/types.ts';
import { StepTrackingPanel } from '../components/health/StepTrackingPanel.tsx';
import { ErrorState, GlassCard, LoadingState, Modal, ProgressRing, useToast } from '../components/ui/Primitives.tsx';

interface HealthOverviewData {
  today: {
    logDate: string;
    steps: number;
    waterMl: number;
    latestWeightKg: number | null;
    macros: { calories: number; proteinG: number; carbsG: number; fatsG: number };
  };
  goalsConfig: {
    stepGoal: number;
    waterGoalMl: number;
    sleepGoalMinutes: number;
    calorieGoal: number;
    targetWeightKg: number | null;
  };
  dailyHistory: HealthDailyLogRecord[];
  nutritionLogs: NutritionLogRecord[];
  workouts: WorkoutSessionRecord[];
  sleepLogs: SleepLogRecord[];
  healthGoals: HealthGoalRecord[];
  integrations: HealthIntegrationRecord[];
}

type HealthTab = 'overview' | 'diet' | 'workout' | 'sleep' | 'goals';

export function HealthPage() {
  const { pushToast } = useToast();
  const [data, setData] = useState<HealthOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<HealthTab>('overview');

  const [foodModal, setFoodModal] = useState(false);
  const [workoutModal, setWorkoutModal] = useState(false);
  const [sleepModal, setSleepModal] = useState(false);
  const [goalModal, setGoalModal] = useState(false);
  const [weightInput, setWeightInput] = useState('');

  // Food form
  const [fName, setFName] = useState('');
  const [fMeal, setFMeal] = useState<'breakfast' | 'lunch' | 'dinner' | 'snack'>('lunch');
  const [fCals, setFCals] = useState('');
  const [fProt, setFProt] = useState('0');
  const [fCarb, setFCarb] = useState('0');
  const [fFat, setFFat] = useState('0');

  // Workout form
  const [wName, setWName] = useState('');
  const [wDur, setWDur] = useState('45');
  const [wCal, setWCal] = useState('250');
  const [wExName, setWExName] = useState('');
  const [wSets, setWSets] = useState('3');
  const [wReps, setWReps] = useState('10');
  const [wWeight, setWWeight] = useState('0');

  // Sleep form
  const [slStart, setSlStart] = useState(`${getTodayIsoDate()}T23:00`);
  const [slWake, setSlWake] = useState(`${getTodayIsoDate()}T07:00`);
  const [slQual, setSlQual] = useState<'poor' | 'fair' | 'good' | 'excellent'>('good');

  // Health goal form
  const [hgTitle, setHgTitle] = useState('');
  const [hgType, setHgType] = useState<'steps' | 'water' | 'sleep' | 'calories' | 'workout' | 'weight'>('steps');
  const [hgTarget, setHgTarget] = useState('');
  const [hgUnit, setHgUnit] = useState('steps');
  const [hgPeriod, setHgPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await apiRequest<HealthOverviewData>('/health/overview');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load health records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleQuickWater = async (ml: number) => {
    try {
      await apiRequest('/health/activity', { method: 'POST', body: JSON.stringify({ addWaterMl: ml }) });
      pushToast(`Added ${ml} ml water.`);
      load();
    } catch {
      pushToast('Unable to log water.', 'error');
    }
  };

  const handleLogWeight = async (e: FormEvent) => {
    e.preventDefault();
    if (!weightInput) return;
    await apiRequest('/health/weight', { method: 'POST', body: JSON.stringify({ weightKg: Number(weightInput) }) });
    setWeightInput('');
    pushToast('Weight recorded.');
    load();
  };

  const handleAddFood = async (e: FormEvent) => {
    e.preventDefault();
    await apiRequest('/health/nutrition', {
      method: 'POST',
      body: JSON.stringify({
        mealType: fMeal,
        foodName: fName,
        calories: Number(fCals),
        proteinG: Number(fProt),
        carbsG: Number(fCarb),
        fatsG: Number(fFat),
      }),
    });
    pushToast('Meal logged.');
    setFoodModal(false);
    setFName('');
    setFCals('');
    load();
  };

  const handleAddWorkout = async (e: FormEvent) => {
    e.preventDefault();
    const exercises = wExName.trim()
      ? [{ exerciseName: wExName.trim(), sets: Number(wSets), reps: Number(wReps), weightKg: Number(wWeight) }]
      : [];
    await apiRequest('/health/workouts', {
      method: 'POST',
      body: JSON.stringify({
        workoutName: wName,
        durationMinutes: Number(wDur),
        caloriesBurned: Number(wCal),
        exercises,
      }),
    });
    pushToast('Workout saved.');
    setWorkoutModal(false);
    setWName('');
    setWExName('');
    load();
  };

  const handleAddSleep = async (e: FormEvent) => {
    e.preventDefault();
    await apiRequest('/health/sleep', {
      method: 'POST',
      body: JSON.stringify({
        sleepStart: new Date(slStart).toISOString(),
        wakeTime: new Date(slWake).toISOString(),
        quality: slQual,
      }),
    });
    pushToast('Sleep log saved.');
    setSleepModal(false);
    load();
  };

  const handleAddGoal = async (e: FormEvent) => {
    e.preventDefault();
    await apiRequest('/health/goals', {
      method: 'POST',
      body: JSON.stringify({
        title: hgTitle,
        goalType: hgType,
        targetValue: Number(hgTarget),
        unit: hgUnit,
        period: hgPeriod,
      }),
    });
    pushToast('Health goal saved.');
    setGoalModal(false);
    setHgTitle('');
    setHgTarget('');
    load();
  };

  if (loading) return <LoadingState label="Loading health metrics..." />;
  if (error || !data) return <ErrorState message={error || 'Unable to load'} onRetry={load} />;

  const latestSleep = data.sleepLogs[0];
  const weightChartData = data.dailyHistory.filter((d) => d.weightKg !== null).map((d) => ({ date: d.logDate.slice(5), weight: Number(d.weightKg) }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Health & Fitness</h2>
          <p className="text-sm lh-text-muted">Android Health Connect step sync ready via native wrapper, plus manual tracking backed by PostgreSQL.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setFoodModal(true)} className="px-3 py-2 rounded-xl lh-glass-control text-xs font-medium inline-flex items-center gap-1.5">
            <Utensils className="w-3.5 h-3.5 text-emerald-500" /> Log Meal
          </button>
          <button type="button" onClick={() => setWorkoutModal(true)} className="px-3 py-2 rounded-xl lh-glass-control text-xs font-medium inline-flex items-center gap-1.5">
            <Dumbbell className="w-3.5 h-3.5 text-violet-500" /> Log Workout
          </button>
          <button type="button" onClick={() => setSleepModal(true)} className="px-3 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5">
            <Moon className="w-3.5 h-3.5" /> Log Sleep
          </button>
        </div>
      </div>

      {/* Top Vital Rings */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <GlassCard className="flex items-center gap-4">
          <ProgressRing value={data.today.steps} max={data.goalsConfig.stepGoal} color="#0ea5e9" />
          <div className="min-w-0">
            <p className="text-xs lh-text-muted">Steps Today</p>
            <div className="text-xl font-bold tabular-nums">{data.today.steps.toLocaleString('en-IN')}</div>
            <p className="text-[11px] lh-text-muted tabular-nums">Goal {data.goalsConfig.stepGoal.toLocaleString('en-IN')}</p>
          </div>
        </GlassCard>
        <GlassCard className="flex items-center gap-4">
          <ProgressRing value={data.today.waterMl} max={data.goalsConfig.waterGoalMl} color="#06b6d4" />
          <div className="min-w-0">
            <p className="text-xs lh-text-muted">Water Intake</p>
            <div className="text-xl font-bold tabular-nums">{(data.today.waterMl / 1000).toFixed(2)} L</div>
            <p className="text-[11px] lh-text-muted tabular-nums">Goal {(data.goalsConfig.waterGoalMl / 1000).toFixed(1)} L</p>
          </div>
        </GlassCard>
        <GlassCard className="flex items-center gap-4">
          <ProgressRing value={data.today.macros.calories} max={data.goalsConfig.calorieGoal} color="#10b981" />
          <div className="min-w-0">
            <p className="text-xs lh-text-muted">Calories</p>
            <div className="text-xl font-bold tabular-nums">{data.today.macros.calories}</div>
            <p className="text-[11px] lh-text-muted tabular-nums">Goal {data.goalsConfig.calorieGoal} kcal</p>
          </div>
        </GlassCard>
        <GlassCard className="flex items-center gap-4">
          <ProgressRing value={latestSleep?.durationMinutes ?? 0} max={data.goalsConfig.sleepGoalMinutes} color="#8b5cf6" />
          <div className="min-w-0">
            <p className="text-xs lh-text-muted">Last Sleep</p>
            <div className="text-xl font-bold tabular-nums">
              {latestSleep ? `${(latestSleep.durationMinutes / 60).toFixed(1)} h` : '—'}
            </div>
            <p className="text-[11px] lh-text-muted tabular-nums">Goal {(data.goalsConfig.sleepGoalMinutes / 60).toFixed(1)} h</p>
          </div>
        </GlassCard>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl lh-glass-tile overflow-x-auto w-fit max-w-full">
        {([
          { id: 'overview', label: 'Overview & Activity' },
          { id: 'diet', label: 'Diet & Nutrition' },
          { id: 'workout', label: 'Workouts' },
          { id: 'sleep', label: 'Sleep' },
          { id: 'goals', label: 'Goals & Devices' },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${tab === t.id ? 'lh-btn-primary' : 'lh-text-muted'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-5">
          <StepTrackingPanel onUpdated={load} />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Quick Water / Weight */}
            <GlassCard className="space-y-5">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2 mb-2">
                  <Droplets className="w-4 h-4 text-cyan-500" /> Quick Add Water
                </h3>
                <div className="grid grid-cols-3 gap-2">
                  {[250, 500, 750].map((ml) => (
                    <button
                      key={ml}
                      type="button"
                      onClick={() => handleQuickWater(ml)}
                      className="py-2 rounded-xl lh-glass-control text-xs font-semibold tabular-nums"
                    >
                      +{ml} ml
                    </button>
                  ))}
                </div>
              </div>
              <form onSubmit={handleLogWeight} className="pt-4 border-t lh-border">
                <label className="text-sm font-semibold flex items-center gap-2 mb-2">
                  <Scale className="w-4 h-4 text-violet-500" /> Log Weight (kg)
                </label>
                <p className="text-xs lh-text-muted mb-2 tabular-nums">
                  Current: {data.today.latestWeightKg ? `${data.today.latestWeightKg} kg` : 'Not logged'}
                  {data.goalsConfig.targetWeightKg ? ` · Target: ${data.goalsConfig.targetWeightKg} kg` : ''}
                </p>
                <div className="flex gap-2">
                  <input type="number" step="0.1" min="20" value={weightInput} onChange={(e) => setWeightInput(e.target.value)} placeholder="e.g., 71.5" className="lh-input flex-1 rounded-xl px-3 py-2 text-xs font-mono-num" />
                  <button type="submit" className="px-4 py-2 rounded-xl lh-btn-primary text-xs font-semibold">Save</button>
                </div>
              </form>
            </GlassCard>

            <GlassCard className="lg:col-span-2">
              <h3 className="text-base font-semibold mb-1">Weight Progress</h3>
              <p className="text-xs lh-text-muted mb-4">Logged body weight entries over the past 30 days</p>
              {weightChartData.length > 0 ? (
                <div className="h-48 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={weightChartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--lh-text-muted)' }} axisLine={false} tickLine={false} />
                      <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11, fill: 'var(--lh-text-muted)' }} axisLine={false} tickLine={false} />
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
                      <Line type="monotone" dataKey="weight" name="Weight (kg)" stroke="#8b5cf6" strokeWidth={2.5} dot={{ r: 3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-40 flex items-center justify-center text-xs lh-text-muted rounded-2xl border border-dashed lh-border">
                  Log your first weight entry to visualize progress over time.
                </div>
              )}
            </GlassCard>
          </div>
        </div>
      )}

      {tab === 'diet' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <GlassCard><p className="text-xs lh-text-muted">Calories</p><div className="text-2xl font-bold tabular-nums mt-0.5">{data.today.macros.calories} kcal</div></GlassCard>
            <GlassCard><p className="text-xs lh-text-muted">Protein</p><div className="text-2xl font-bold tabular-nums mt-0.5 text-emerald-500">{data.today.macros.proteinG} g</div></GlassCard>
            <GlassCard><p className="text-xs lh-text-muted">Carbs</p><div className="text-2xl font-bold tabular-nums mt-0.5 text-sky-500">{data.today.macros.carbsG} g</div></GlassCard>
            <GlassCard><p className="text-xs lh-text-muted">Fat</p><div className="text-2xl font-bold tabular-nums mt-0.5 text-amber-500">{data.today.macros.fatsG} g</div></GlassCard>
          </div>
          <GlassCard className="!p-0 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b lh-border">
              <h3 className="text-base font-semibold">Nutrition History</h3>
              <button type="button" onClick={() => setFoodModal(true)} className="px-3 py-1.5 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" /> Add Meal
              </button>
            </div>
            <div className="divide-y lh-border">
              {data.nutritionLogs.map((n) => (
                <div key={n.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium">{n.foodName}</div>
                    <div className="text-xs lh-text-muted capitalize tabular-nums">
                      {n.mealType} · {formatShortDate(n.logDate)} · P {Number(n.proteinG)}g · C {Number(n.carbsG)}g · F {Number(n.fatsG)}g
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-semibold tabular-nums">{n.calories} kcal</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/health/nutrition/${n.id}`, { method: 'DELETE' });
                        load();
                      }}
                      className="p-1.5 lh-text-muted hover:text-rose-500"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
              {data.nutritionLogs.length === 0 && (
                <p className="text-sm lh-text-muted p-8 text-center">No meals logged yet.</p>
              )}
            </div>
          </GlassCard>
        </div>
      )}

      {tab === 'workout' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button type="button" onClick={() => setWorkoutModal(true)} className="px-4 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> Log Workout
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.workouts.map((w) => (
              <GlassCard key={w.id}>
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div>
                    <h3 className="text-base font-semibold">{w.workoutName}</h3>
                    <p className="text-xs lh-text-muted tabular-nums">
                      {formatShortDate(w.workoutDate)} · {w.durationMinutes} min · {w.caloriesBurned} kcal
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/health/workouts/${w.id}`, { method: 'DELETE' });
                      load();
                    }}
                    className="p-1.5 lh-text-muted hover:text-rose-500"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                {w.exercises.length > 0 && (
                  <div className="divide-y lh-border text-xs">
                    {w.exercises.map((ex) => (
                      <div key={ex.id} className="py-2 flex items-center justify-between">
                        <span className="font-medium">{ex.exerciseName}</span>
                        <span className="lh-text-muted tabular-nums">
                          {ex.sets} × {ex.reps} {Number(ex.weightKg) > 0 ? `@ ${Number(ex.weightKg)} kg` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </GlassCard>
            ))}
            {data.workouts.length === 0 && (
              <GlassCard className="md:col-span-2 text-center py-8">
                <p className="text-sm lh-text-muted">No workouts logged yet.</p>
              </GlassCard>
            )}
          </div>
        </div>
      )}

      {tab === 'sleep' && (
        <GlassCard className="!p-0 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b lh-border">
            <h3 className="text-base font-semibold">Sleep History</h3>
            <button type="button" onClick={() => setSleepModal(true)} className="px-3 py-1.5 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1">
              <Plus className="w-3.5 h-3.5" /> Log Sleep
            </button>
          </div>
          <div className="divide-y lh-border">
            {data.sleepLogs.map((s) => (
              <div key={s.id} className="px-5 py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium tabular-nums">{formatShortDate(s.logDate)}</div>
                  <div className="text-xs lh-text-muted capitalize">
                    Quality: {s.quality}
                  </div>
                </div>
                <span className="text-sm font-bold tabular-nums">{(s.durationMinutes / 60).toFixed(1)} hrs</span>
              </div>
            ))}
            {data.sleepLogs.length === 0 && (
              <p className="text-sm lh-text-muted p-8 text-center">No sleep sessions recorded yet.</p>
            )}
          </div>
        </GlassCard>
      )}

      {tab === 'goals' && (
        <div className="space-y-5">
          <GlassCard>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold">Health Goals</h3>
              <button type="button" onClick={() => setGoalModal(true)} className="px-3 py-1.5 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" /> Add Goal
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {data.healthGoals.map((g) => (
                <div key={g.id} className="p-3.5 rounded-2xl lh-glass-tile flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold">{g.title}</div>
                    <div className="text-xs lh-text-muted capitalize tabular-nums">
                      {g.period} · Target: {Number(g.targetValue).toLocaleString('en-IN')} {g.unit}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/health/goals/${g.id}`, { method: 'DELETE' });
                      load();
                    }}
                    className="p-1.5 lh-text-muted hover:text-rose-500"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </GlassCard>

          <GlassCard>
            <div className="flex items-center gap-2 mb-1">
              <Activity className="w-4 h-4 text-sky-500" />
              <h3 className="text-base font-semibold">Device & Platform Integrations</h3>
            </div>
            <p className="text-xs lh-text-muted mb-4">
              Modular provider architecture built around read-step-only permissions. Android Health Connect is primary via the native wrapper in <code className="font-mono text-[11px]">android-health-connect/</code>.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                { key: 'health_connect', name: 'Android Health Connect', note: 'Primary step source (READ_STEPS only). Requires Android native wrapper.' },
                { key: 'apple_health', name: 'Apple Health (HealthKit)', note: 'Modular adapter ready for future iOS companion bridge.' },
                { key: 'fitbit', name: 'Fitbit Web API', note: 'Requires OAuth client credentials.' },
                { key: 'garmin', name: 'Garmin Connect', note: 'Requires Garmin partner API approval.' },
              ].map((prov) => {
                const record = data.integrations.find((i) => i.provider === prov.key);
                const statusText = record?.status
                  ? record.status.replace('_', ' ')
                  : 'not connected';
                return (
                  <div key={prov.key} className="p-4 rounded-2xl lh-glass-tile flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold">{prov.name}</div>
                      <div className="text-xs lh-text-muted mt-0.5">{prov.note}</div>
                    </div>
                    <span
                      className={`text-[11px] font-medium capitalize shrink-0 ${
                        record?.status === 'connected'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : record?.status === 'permission_revoked'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'lh-text-muted'
                      }`}
                    >
                      {statusText}
                    </span>
                  </div>
                );
              })}
            </div>
          </GlassCard>
        </div>
      )}

      {/* Modals */}
      <Modal open={foodModal} onClose={() => setFoodModal(false)} title="Log Meal">
        <form onSubmit={handleAddFood} className="space-y-3.5">
          <input type="text" required value={fName} onChange={(e) => setFName(e.target.value)} placeholder="Food or meal name" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <select value={fMeal} onChange={(e) => setFMeal(e.target.value as typeof fMeal)} className="lh-input rounded-xl px-3 py-2.5 text-sm">
              <option value="breakfast">Breakfast</option>
              <option value="lunch">Lunch</option>
              <option value="dinner">Dinner</option>
              <option value="snack">Snack</option>
            </select>
            <input type="number" min="0" required value={fCals} onChange={(e) => setFCals(e.target.value)} placeholder="Calories (kcal)" className="lh-input rounded-xl px-3.5 py-2.5 text-sm font-mono-num" />
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div><label className="text-[11px] lh-text-muted">Protein (g)</label><input type="number" step="0.1" value={fProt} onChange={(e) => setFProt(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2 text-sm font-mono-num" /></div>
            <div><label className="text-[11px] lh-text-muted">Carbs (g)</label><input type="number" step="0.1" value={fCarb} onChange={(e) => setFCarb(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2 text-sm font-mono-num" /></div>
            <div><label className="text-[11px] lh-text-muted">Fat (g)</label><input type="number" step="0.1" value={fFat} onChange={(e) => setFFat(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2 text-sm font-mono-num" /></div>
          </div>
          <div className="flex justify-end pt-2"><button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Save Meal</button></div>
        </form>
      </Modal>

      <Modal open={workoutModal} onClose={() => setWorkoutModal(false)} title="Log Workout">
        <form onSubmit={handleAddWorkout} className="space-y-3.5">
          <input type="text" required value={wName} onChange={(e) => setWName(e.target.value)} placeholder="Workout name (e.g., Upper Body)" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input type="number" min="1" required value={wDur} onChange={(e) => setWDur(e.target.value)} placeholder="Duration (min)" className="lh-input rounded-xl px-3.5 py-2.5 text-sm font-mono-num" />
            <input type="number" min="0" value={wCal} onChange={(e) => setWCal(e.target.value)} placeholder="Est. kcal burned" className="lh-input rounded-xl px-3.5 py-2.5 text-sm font-mono-num" />
          </div>
          <div className="pt-2 border-t lh-border space-y-2">
            <p className="text-xs font-medium lh-text-muted">Add primary exercise (optional)</p>
            <input type="text" value={wExName} onChange={(e) => setWExName(e.target.value)} placeholder="Exercise name" className="lh-input w-full rounded-xl px-3.5 py-2 text-sm" />
            <div className="grid grid-cols-3 gap-2">
              <input type="number" min="1" value={wSets} onChange={(e) => setWSets(e.target.value)} placeholder="Sets" className="lh-input rounded-xl px-3 py-2 text-xs font-mono-num" />
              <input type="number" min="1" value={wReps} onChange={(e) => setWReps(e.target.value)} placeholder="Reps" className="lh-input rounded-xl px-3 py-2 text-xs font-mono-num" />
              <input type="number" step="0.5" min="0" value={wWeight} onChange={(e) => setWWeight(e.target.value)} placeholder="kg" className="lh-input rounded-xl px-3 py-2 text-xs font-mono-num" />
            </div>
          </div>
          <div className="flex justify-end pt-2"><button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Save Workout</button></div>
        </form>
      </Modal>

      <Modal open={sleepModal} onClose={() => setSleepModal(false)} title="Log Sleep Session">
        <form onSubmit={handleAddSleep} className="space-y-3.5">
          <div><label className="text-xs lh-text-muted block mb-1">Sleep Start</label><input type="datetime-local" required value={slStart} onChange={(e) => setSlStart(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2.5 text-sm" /></div>
          <div><label className="text-xs lh-text-muted block mb-1">Wake-up Time</label><input type="datetime-local" required value={slWake} onChange={(e) => setSlWake(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2.5 text-sm" /></div>
          <select value={slQual} onChange={(e) => setSlQual(e.target.value as typeof slQual)} className="lh-input w-full rounded-xl px-3 py-2.5 text-sm">
            <option value="excellent">Excellent</option>
            <option value="good">Good</option>
            <option value="fair">Fair</option>
            <option value="poor">Poor</option>
          </select>
          <div className="flex justify-end pt-2"><button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Save Sleep</button></div>
        </form>
      </Modal>

      <Modal open={goalModal} onClose={() => setGoalModal(false)} title="Create Health Goal">
        <form onSubmit={handleAddGoal} className="space-y-3.5">
          <input type="text" required value={hgTitle} onChange={(e) => setHgTitle(e.target.value)} placeholder="Goal title" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <select value={hgType} onChange={(e) => setHgType(e.target.value as typeof hgType)} className="lh-input rounded-xl px-3 py-2.5 text-sm">
              <option value="steps">Steps</option>
              <option value="water">Water</option>
              <option value="sleep">Sleep</option>
              <option value="calories">Calories</option>
              <option value="workout">Workouts</option>
              <option value="weight">Weight</option>
            </select>
            <select value={hgPeriod} onChange={(e) => setHgPeriod(e.target.value as typeof hgPeriod)} className="lh-input rounded-xl px-3 py-2.5 text-sm">
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input type="number" step="0.1" min="1" required value={hgTarget} onChange={(e) => setHgTarget(e.target.value)} placeholder="Target value" className="lh-input rounded-xl px-3.5 py-2.5 text-sm font-mono-num" />
            <input type="text" required value={hgUnit} onChange={(e) => setHgUnit(e.target.value)} placeholder="Unit (steps, ml, hrs)" className="lh-input rounded-xl px-3.5 py-2.5 text-sm" />
          </div>
          <div className="flex justify-end pt-2"><button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Save Goal</button></div>
        </form>
      </Modal>
    </div>
  );
}
