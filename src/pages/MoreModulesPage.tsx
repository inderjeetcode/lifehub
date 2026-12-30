import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Download,
  FileText,
  FolderOpen,
  Plus,
  Settings,
  Target,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiDownloadBlob, apiRequest } from '../lib/api.ts';
import type { NavRoute } from '../shared/constants.ts';
import type { PersonalGoalRecord, UploadedFileRecord } from '../shared/types.ts';
import { EmptyState, ErrorState, GlassCard, LoadingState, Modal, useToast } from '../components/ui/Primitives.tsx';

export function MoreAppsPage({ onNavigate }: { onNavigate: (route: NavRoute) => void }) {
  const apps: Array<{ id: NavRoute; name: string; desc: string; icon: typeof Activity; color: string }> = [
    { id: 'health', name: 'Health & Fitness', desc: 'Diet, workouts, sleep, steps, water, and weight tracking.', icon: Activity, color: '#06b6d4' },
    { id: 'study', name: 'Study Management', desc: 'Courses, Pomodoro timer, schedule, and materials.', icon: BookOpen, color: '#f59e0b' },
    { id: 'analytics', name: 'Analytics', desc: 'Cross-module productivity, INR finance, health, and study charts.', icon: BarChart3, color: '#8b5cf6' },
    { id: 'notifications', name: 'Notifications', desc: 'Reminders, finance alerts, and browser notification preferences.', icon: Bell, color: '#0ea5e9' },
    { id: 'goals', name: 'Goals', desc: 'Track weekly, monthly, quarterly, and yearly personal targets.', icon: Target, color: '#10b981' },
    { id: 'files', name: 'Files', desc: 'Private uploads for PDFs, documents, and attachments.', icon: FolderOpen, color: '#6366f1' },
    { id: 'settings', name: 'Settings', desc: 'Light/Dark/Custom theme builder, goals, privacy, and exports.', icon: Settings, color: '#64748b' },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold tracking-tight">More Apps</h2>
        <p className="text-sm lh-text-muted">All additional Life Hub modules share your single account and theme.</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {apps.map((app) => {
          const Icon = app.icon;
          return (
            <button
              key={app.id}
              type="button"
              onClick={() => onNavigate(app.id)}
              className="lh-glass rounded-3xl p-5 text-left hover:border-sky-500/40 transition-colors flex items-start gap-4"
            >
              <div className="w-11 h-11 rounded-2xl flex items-center justify-center text-white shrink-0" style={{ backgroundColor: app.color }}>
                <Icon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-semibold">{app.name}</h3>
                <p className="text-xs lh-text-muted mt-1 leading-relaxed">{app.desc}</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function GoalsPage() {
  const { pushToast } = useToast();
  const [goals, setGoals] = useState<PersonalGoalRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('personal');
  const [period, setPeriod] = useState<'weekly' | 'monthly' | 'quarterly' | 'yearly'>('weekly');
  const [targetValue, setTargetValue] = useState('100');
  const [currentValue, setCurrentValue] = useState('0');
  const [unit, setUnit] = useState('%');
  const [dueDate, setDueDate] = useState('');

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await apiRequest<{ goals: PersonalGoalRecord[] }>('/goals');
      setGoals(res.goals);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load goals.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    await apiRequest('/goals', {
      method: 'POST',
      body: JSON.stringify({
        title,
        category,
        period,
        targetValue: Number(targetValue),
        currentValue: Number(currentValue),
        unit,
        dueDate: dueDate || null,
      }),
    });
    pushToast('Goal created.');
    setModalOpen(false);
    setTitle('');
    load();
  };

  if (loading) return <LoadingState label="Loading goals..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Personal Goals</h2>
          <p className="text-sm lh-text-muted">Weekly, monthly, and yearly milestones synced with your dashboard.</p>
        </div>
        <button type="button" onClick={() => setModalOpen(true)} className="px-4 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5">
          <Plus className="w-4 h-4" /> New Goal
        </button>
      </div>

      {goals.length === 0 ? (
        <GlassCard>
          <EmptyState icon={<Target className="w-6 h-6" />} title="No goals yet" description="Define a measurable weekly or monthly target." actionLabel="Create Goal" onAction={() => setModalOpen(true)} />
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {goals.map((g) => {
            const cur = Number(g.currentValue);
            const tgt = Number(g.targetValue);
            const pct = tgt > 0 ? Math.min(100, Math.round((cur / tgt) * 100)) : 0;
            return (
              <GlassCard key={g.id} className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs lh-text-muted capitalize">{g.period} · {g.category}</div>
                    <h3 className="text-base font-semibold mt-0.5">{g.title}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/goals/${g.id}`, { method: 'DELETE' });
                      load();
                    }}
                    className="p-1.5 lh-text-muted hover:text-rose-500"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex items-baseline justify-between text-sm tabular-nums">
                  <span className="font-semibold">{cur} / {tgt} {g.unit}</span>
                  <span className="lh-text-muted">{pct}%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-500/15 overflow-hidden">
                  <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      const next = Math.min(tgt, cur + Math.max(1, Math.round(tgt * 0.1)));
                      await apiRequest(`/goals/${g.id}`, { method: 'PATCH', body: JSON.stringify({ currentValue: next }) });
                      load();
                    }}
                    className="px-3 py-1.5 rounded-lg lh-glass-control text-xs font-medium"
                  >
                    +10% Progress
                  </button>
                  {g.status !== 'completed' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/goals/${g.id}`, { method: 'PATCH', body: JSON.stringify({ currentValue: tgt, status: 'completed' }) });
                        load();
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
                    >
                      Mark Complete
                    </button>
                  )}
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Goal">
        <form onSubmit={handleCreate} className="space-y-3.5">
          <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Goal title" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="lh-input rounded-xl px-3 py-2.5 text-sm">
              <option value="personal">Personal</option>
              <option value="work">Work</option>
              <option value="finance">Finance</option>
              <option value="health">Health</option>
              <option value="study">Study</option>
            </select>
            <select value={period} onChange={(e) => setPeriod(e.target.value as typeof period)} className="lh-input rounded-xl px-3 py-2.5 text-sm">
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="yearly">Yearly</option>
            </select>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <input type="number" step="0.1" min="0" value={currentValue} onChange={(e) => setCurrentValue(e.target.value)} placeholder="Current" className="lh-input rounded-xl px-3 py-2 text-sm font-mono-num" />
            <input type="number" step="0.1" min="1" required value={targetValue} onChange={(e) => setTargetValue(e.target.value)} placeholder="Target" className="lh-input rounded-xl px-3 py-2 text-sm font-mono-num" />
            <input type="text" required value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="Unit" className="lh-input rounded-xl px-3 py-2 text-sm" />
          </div>
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2.5 text-sm" />
          <div className="flex justify-end pt-2"><button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Save Goal</button></div>
        </form>
      </Modal>
    </div>
  );
}

export function FilesPage() {
  const { pushToast } = useToast();
  const [files, setFiles] = useState<UploadedFileRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<{ files: UploadedFileRecord[] }>('/files');
      setFiles(res.files);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('relatedType', 'general');
      await apiRequest('/files/upload', { method: 'POST', body: form });
      pushToast('File uploaded securely.');
      load();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  if (loading) return <LoadingState label="Loading files..." />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Files</h2>
          <p className="text-sm lh-text-muted">Private file storage linked to your profile, tasks, and study materials.</p>
        </div>
        <label className="px-4 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer">
          <Upload className="w-4 h-4" /> {uploading ? 'Uploading...' : 'Upload File'}
          <input type="file" className="hidden" onChange={handleUpload} disabled={uploading} />
        </label>
      </div>

      <GlassCard className="!p-0 overflow-hidden">
        {files.length === 0 ? (
          <EmptyState icon={<FolderOpen className="w-6 h-6" />} title="No uploaded files" description="PDFs, documents, and images uploaded across Life Hub appear here." />
        ) : (
          <div className="divide-y lh-border">
            {files.map((f) => (
              <div key={f.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <FileText className="w-5 h-5 text-sky-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{f.originalName}</div>
                    <div className="text-xs lh-text-muted tabular-nums capitalize">
                      {f.relatedType} · {(f.sizeBytes / 1024).toFixed(1)} KB · {new Date(f.createdAt).toLocaleDateString('en-IN')}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => apiDownloadBlob(`/files/${f.id}/download`, f.originalName)}
                    className="p-2 rounded-lg text-sky-500 hover:bg-sky-500/10"
                    aria-label={`Download ${f.originalName}`}
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/files/${f.id}`, { method: 'DELETE' });
                      pushToast('File deleted.');
                      load();
                    }}
                    className="p-2 rounded-lg lh-text-muted hover:text-rose-500"
                    aria-label={`Delete ${f.originalName}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
}
