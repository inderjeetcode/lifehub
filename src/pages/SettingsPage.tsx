import { useState, type FormEvent } from 'react';
import { Database, Download, Layers, Monitor, Moon, Palette, RotateCcw, Save, Sparkles, Sun } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { usePomodoro } from '../context/PomodoroContext.tsx';
import { apiDownloadBlob, apiRequest } from '../lib/api.ts';
import { THEME_PRESETS, type NavRoute, type ThemeMode } from '../shared/constants.ts';
import type { UserSettingsData } from '../shared/types.ts';
import { GlassCard, useToast } from '../components/ui/Primitives.tsx';

type SettingsTab = 'appearance' | 'custom-theme' | 'preferences' | 'privacy' | 'data';

const COLOR_FIELDS: Array<{ key: keyof UserSettingsData; label: string }> = [
  { key: 'primaryColor', label: 'Primary Color' },
  { key: 'secondaryColor', label: 'Secondary Color' },
  { key: 'accentColor', label: 'Accent Color' },
  { key: 'backgroundColor', label: 'Background Color' },
  { key: 'cardColor', label: 'Card Color' },
  { key: 'textColor', label: 'Text Color' },
  { key: 'sidebarColor', label: 'Sidebar Color' },
  { key: 'buttonColor', label: 'Button Color' },
  { key: 'borderColor', label: 'Border Color' },
];

export function SettingsPage({
  onNavigate,
  onDataLoaded,
}: {
  onNavigate: (route: NavRoute) => void;
  onDataLoaded?: () => void;
}) {
  const { theme, glassmorphismEnabled, setPreviewTheme, toggleGlassmorphism, applyPreset, saveTheme, resetTheme } = useTheme();
  const { settings, setSettings } = useAuth();
  const { updateDurations } = usePomodoro();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<SettingsTab>('appearance');
  const [saving, setSaving] = useState(false);

  const [timezone, setTimezone] = useState(settings?.timezone || 'Asia/Kolkata');
  const [stepGoal, setStepGoal] = useState(String(settings?.stepGoal ?? 8000));
  const [waterGoalMl, setWaterGoalMl] = useState(String(settings?.waterGoalMl ?? 2500));
  const [calorieGoal, setCalorieGoal] = useState(String(settings?.calorieGoal ?? 2000));
  const [sleepGoalHours, setSleepGoalHours] = useState(String((settings?.sleepGoalMinutes ?? 480) / 60));
  const [targetWeightKg, setTargetWeightKg] = useState(settings?.targetWeightKg || '');
  const [pFocus, setPFocus] = useState(String(settings?.pomodoroFocusMin ?? 25));
  const [pShort, setPShort] = useState(String(settings?.pomodoroShortBreakMin ?? 5));
  const [pLong, setPLong] = useState(String(settings?.pomodoroLongBreakMin ?? 15));
  const [privacyMode, setPrivacyMode] = useState(Boolean(settings?.privacyMode));

  const handleSaveTheme = async () => {
    setSaving(true);
    try {
      await saveTheme();
      pushToast('Theme saved to your account.');
    } catch {
      pushToast('Unable to save theme.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetTheme = async () => {
    setSaving(true);
    try {
      await resetTheme();
      pushToast('Theme reset to default Cyan Mist.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePrefs = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        timezone,
        stepGoal: Number(stepGoal),
        waterGoalMl: Number(waterGoalMl),
        calorieGoal: Number(calorieGoal),
        sleepGoalMinutes: Math.round(Number(sleepGoalHours) * 60),
        targetWeightKg: targetWeightKg ? Number(targetWeightKg) : null,
        pomodoroFocusMin: Number(pFocus),
        pomodoroShortBreakMin: Number(pShort),
        pomodoroLongBreakMin: Number(pLong),
        privacyMode,
      };
      const res = await apiRequest<{ settings: UserSettingsData }>('/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setSettings(res.settings);
      updateDurations({
        focus: Number(pFocus) * 60,
        short_break: Number(pShort) * 60,
        long_break: Number(pLong) * 60,
      });
      pushToast('Preferences saved.');
    } catch {
      pushToast('Unable to save preferences.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleLoadSampleData = async () => {
    setSaving(true);
    try {
      await apiRequest('/settings/load-sample-data', { method: 'POST' });
      pushToast('Sample records loaded into empty modules.');
      onDataLoaded?.();
    } catch {
      pushToast('Unable to load sample data.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div>
        <h2 className="text-xl font-bold tracking-tight">Settings</h2>
        <p className="text-sm lh-text-muted">Appearance, custom theme builder, study & health defaults, security, and data management.</p>
      </div>

      <div className="flex items-center gap-1 p-1 rounded-xl lh-glass-tile overflow-x-auto w-fit max-w-full">
        {([
          { id: 'appearance', label: 'Appearance' },
          { id: 'custom-theme', label: 'Theme Customization' },
          { id: 'preferences', label: 'Goals & Timer' },
          { id: 'privacy', label: 'Privacy & Security' },
          { id: 'data', label: 'Data Management' },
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

      {tab === 'appearance' && (
        <div className="space-y-5">
          {/* Dedicated Glassmorphism Effects Toggle */}
          <GlassCard className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Sparkles className="w-4 h-4 text-sky-500 shrink-0" />
                  <h3 className="text-base font-semibold">Glassmorphism Effects</h3>
                  <span
                    className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
                      glassmorphismEnabled
                        ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                        : 'bg-slate-500/15 lh-text-muted'
                    }`}
                  >
                    {glassmorphismEnabled ? 'ON · Frosted Glass' : 'OFF · Solid Modern'}
                  </span>
                </div>
                <p className="text-xs lh-text-muted leading-relaxed">
                  Switch instantly between frosted translucent surfaces and a clean flat solid interface across all modules, navigation, modals, and widgets. Works in Light, Dark, and Custom themes.
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={glassmorphismEnabled}
                aria-label="Toggle Glassmorphism Effects"
                onClick={async () => {
                  const next = !glassmorphismEnabled;
                  await toggleGlassmorphism(next, true);
                  if (settings) setSettings({ ...settings, glassmorphismEnabled: next });
                  pushToast(next ? 'Glassmorphism enabled.' : 'Switched to clean solid UI.');
                }}
                className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 ${
                  glassmorphismEnabled
                    ? 'border-sky-500/50 bg-sky-500'
                    : 'lh-border bg-slate-400/35 dark:bg-slate-600/60'
                }`}
              >
                <span
                  className={`inline-block h-6 w-6 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
                    glassmorphismEnabled ? 'translate-x-7' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Interactive Side-by-Side Preview Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={async () => {
                  if (glassmorphismEnabled) return;
                  await toggleGlassmorphism(true, true);
                  if (settings) setSettings({ ...settings, glassmorphismEnabled: true });
                  pushToast('Glassmorphism enabled.');
                }}
                className={`group rounded-2xl p-3.5 text-left transition-all ${
                  glassmorphismEnabled
                    ? 'lh-glass-tile ring-2 ring-sky-500/45 border-sky-500'
                    : 'lh-glass-tile opacity-85 hover:opacity-100'
                }`}
              >
                <div
                  className="rounded-xl p-3 mb-2.5 overflow-hidden relative"
                  style={{
                    background:
                      'radial-gradient(at 10% 10%, rgba(14,165,233,0.4), transparent 60%), radial-gradient(at 90% 80%, rgba(139,92,246,0.35), transparent 60%), linear-gradient(135deg, rgba(16,185,129,0.2), rgba(14,165,233,0.18))',
                  }}
                >
                  <div
                    className="rounded-lg p-2.5 border border-white/40 dark:border-white/15 shadow-sm"
                    style={{
                      backgroundColor: 'rgba(255, 255, 255, 0.55)',
                      backdropFilter: 'blur(10px)',
                      WebkitBackdropFilter: 'blur(10px)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="h-2 w-16 rounded-full bg-slate-800/70" />
                      <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
                    </div>
                    <div className="h-1.5 w-24 rounded-full bg-slate-700/40" />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-sky-500" />
                    Glassmorphism ON
                  </span>
                  <span className="text-[11px] font-medium lh-text-muted">
                    {glassmorphismEnabled ? 'Active' : 'Select'}
                  </span>
                </div>
                <p className="text-[11px] lh-text-muted mt-0.5">
                  Frosted blur, soft depth, luminous borders.
                </p>
              </button>

              <button
                type="button"
                onClick={async () => {
                  if (!glassmorphismEnabled) return;
                  await toggleGlassmorphism(false, true);
                  if (settings) setSettings({ ...settings, glassmorphismEnabled: false });
                  pushToast('Switched to clean solid UI.');
                }}
                className={`group rounded-2xl p-3.5 text-left transition-all ${
                  !glassmorphismEnabled
                    ? 'lh-glass-tile ring-2 ring-sky-500/45 border-sky-500'
                    : 'lh-glass-tile opacity-85 hover:opacity-100'
                }`}
              >
                <div
                  className="rounded-xl p-3 mb-2.5"
                  style={{ backgroundColor: 'var(--lh-bg)' }}
                >
                  <div
                    className="rounded-lg p-2.5 border"
                    style={{
                      backgroundColor: 'var(--lh-card-solid)',
                      borderColor: 'var(--lh-border-solid)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="h-2 w-16 rounded-full bg-slate-500/50" />
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                    </div>
                    <div className="h-1.5 w-24 rounded-full bg-slate-400/40" />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-emerald-500" />
                    Glassmorphism OFF
                  </span>
                  <span className="text-[11px] font-medium lh-text-muted">
                    {!glassmorphismEnabled ? 'Active' : 'Select'}
                  </span>
                </div>
                <p className="text-[11px] lh-text-muted mt-0.5">
                  Solid cards, crisp borders, minimal flat styling.
                </p>
              </button>
            </div>
          </GlassCard>

          <GlassCard>
            <h3 className="text-base font-semibold mb-3">Theme Mode</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {([
                { id: 'light', label: 'Light', icon: Sun },
                { id: 'dark', label: 'Dark', icon: Moon },
                { id: 'system', label: 'System', icon: Monitor },
                { id: 'custom', label: 'Custom', icon: Palette },
              ] as Array<{ id: ThemeMode; label: string; icon: typeof Sun }>).map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPreviewTheme({ themeMode: m.id })}
                    className={`p-4 rounded-2xl flex flex-col items-center gap-2 transition-all ${
                      theme.themeMode === m.id
                        ? 'border border-sky-500 bg-sky-500/14 backdrop-blur-sm shadow-sm'
                        : 'lh-glass-tile hover:scale-[1.02]'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                    <span className="text-xs font-semibold">{m.label}</span>
                  </button>
                );
              })}
            </div>
          </GlassCard>

          <GlassCard>
            <h3 className="text-base font-semibold mb-3">Theme Presets</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {THEME_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  className={`p-4 rounded-2xl text-left transition-all ${
                    theme.themePreset === preset.id && theme.themeMode !== 'custom'
                      ? 'lh-glass-tile border-sky-500 ring-2 ring-sky-500/35'
                      : 'lh-glass-tile hover:scale-[1.01]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 mb-2.5">
                    {[preset.tokens.primaryColor, preset.tokens.secondaryColor, preset.tokens.accentColor, preset.tokens.backgroundColor].map((c, idx) => (
                      <span key={idx} className="w-5 h-5 rounded-full border border-slate-500/20" style={{ backgroundColor: c }} />
                    ))}
                  </div>
                  <div className="text-sm font-semibold">{preset.name}</div>
                  <div className="text-xs lh-text-muted mt-0.5">{preset.description}</div>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 mt-5 pt-4 border-t lh-border">
              <button type="button" onClick={handleResetTheme} className="px-4 py-2 rounded-xl lh-glass-control text-xs font-medium inline-flex items-center gap-1.5">
                <RotateCcw className="w-3.5 h-3.5" /> Reset Theme
              </button>
              <button type="button" onClick={handleSaveTheme} disabled={saving} className="px-5 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5">
                <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save Theme'}
              </button>
            </div>
          </GlassCard>
        </div>
      )}

      {tab === 'custom-theme' && (
        <GlassCard>
          <div className="mb-4">
            <h3 className="text-base font-semibold">Full Custom Theme Builder</h3>
            <p className="text-xs lh-text-muted">Colors preview live immediately. Click Save Theme to persist them to PostgreSQL.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {COLOR_FIELDS.map((field) => {
              const value = (theme[field.key as keyof typeof theme] as string) || '#0ea5e9';
              return (
                <div key={field.key} className="p-3.5 rounded-2xl lh-glass-tile flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">{field.label}</div>
                    <div className="text-[11px] font-mono-num lh-text-muted uppercase">{value}</div>
                  </div>
                  <input
                    type="color"
                    value={value}
                    onChange={(e) =>
                      setPreviewTheme({
                        themeMode: 'custom',
                        [field.key]: e.target.value,
                      })
                    }
                    className="w-10 h-10 rounded-xl cursor-pointer border-0 bg-transparent shrink-0"
                    aria-label={field.label}
                  />
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 mt-6 pt-4 border-t lh-border">
            <button type="button" onClick={handleResetTheme} className="px-4 py-2 rounded-xl lh-glass-control text-xs font-medium inline-flex items-center gap-1.5">
              <RotateCcw className="w-3.5 h-3.5" /> Reset to Default
            </button>
            <button type="button" onClick={handleSaveTheme} disabled={saving} className="px-5 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5">
              <Save className="w-3.5 h-3.5" /> Save Custom Theme
            </button>
          </div>
        </GlassCard>
      )}

      {tab === 'preferences' && (
        <GlassCard>
          <form onSubmit={handleSavePrefs} className="space-y-5">
            <div>
              <h3 className="text-base font-semibold mb-3">Regional & Health Goals</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-medium mb-1">Timezone</label>
                  <select value={timezone} onChange={(e) => setTimezone(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2 text-sm">
                    <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                    <option value="UTC">UTC</option>
                    <option value="America/New_York">America/New_York (EST)</option>
                    <option value="America/Los_Angeles">America/Los_Angeles (PST)</option>
                    <option value="Europe/London">Europe/London (GMT)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Daily Step Goal</label>
                  <input type="number" value={stepGoal} onChange={(e) => setStepGoal(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2 text-sm font-mono-num" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Water Goal (ml)</label>
                  <input type="number" value={waterGoalMl} onChange={(e) => setWaterGoalMl(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2 text-sm font-mono-num" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Calorie Goal (kcal)</label>
                  <input type="number" value={calorieGoal} onChange={(e) => setCalorieGoal(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2 text-sm font-mono-num" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Sleep Goal (hours)</label>
                  <input type="number" step="0.5" value={sleepGoalHours} onChange={(e) => setSleepGoalHours(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2 text-sm font-mono-num" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Target Weight (kg)</label>
                  <input type="number" step="0.1" value={targetWeightKg} onChange={(e) => setTargetWeightKg(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2 text-sm font-mono-num" placeholder="Optional" />
                </div>
              </div>
            </div>

            <div className="pt-4 border-t lh-border">
              <h3 className="text-base font-semibold mb-3">Pomodoro Defaults (minutes)</h3>
              <div className="grid grid-cols-3 gap-3">
                <div><label className="block text-xs font-medium mb-1">Focus</label><input type="number" min="5" max="120" value={pFocus} onChange={(e) => setPFocus(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2 text-sm font-mono-num" /></div>
                <div><label className="block text-xs font-medium mb-1">Short Break</label><input type="number" min="1" max="30" value={pShort} onChange={(e) => setPShort(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2 text-sm font-mono-num" /></div>
                <div><label className="block text-xs font-medium mb-1">Long Break</label><input type="number" min="5" max="60" value={pLong} onChange={(e) => setPLong(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2 text-sm font-mono-num" /></div>
              </div>
            </div>

            <div className="flex justify-end">
              <button type="submit" disabled={saving} className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Save Preferences</button>
            </div>
          </form>
        </GlassCard>
      )}

      {tab === 'privacy' && (
        <GlassCard className="space-y-4">
          <h3 className="text-base font-semibold">Privacy & Security</h3>
          <label className="flex items-center justify-between gap-4 p-4 rounded-2xl lh-glass-tile cursor-pointer">
            <div>
              <div className="text-sm font-semibold">Private Workspace Mode</div>
              <div className="text-xs lh-text-muted">All records are already isolated per authenticated user ID on the server.</div>
            </div>
            <input type="checkbox" checked={privacyMode} onChange={(e) => setPrivacyMode(e.target.checked)} className="w-4 h-4 accent-sky-500" />
          </label>
          <div className="flex flex-wrap gap-3 pt-2">
            <button type="button" onClick={() => onNavigate('profile')} className="px-4 py-2 rounded-xl lh-glass-control text-xs font-semibold">
              Manage Password & Account
            </button>
            <button type="button" onClick={() => onNavigate('notifications')} className="px-4 py-2 rounded-xl lh-glass-control text-xs font-semibold">
              Notification Preferences
            </button>
          </div>
        </GlassCard>
      )}

      {tab === 'data' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <GlassCard className="flex flex-col justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold">Export Account Data</h3>
              <p className="text-xs lh-text-muted mt-1">Download a JSON backup of your tasks, calendar, accounts, transactions, savings goals, courses, and goals.</p>
            </div>
            <button
              type="button"
              onClick={() => apiDownloadBlob('/settings/export', 'life-hub-export.json')}
              className="w-fit px-4 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-2"
            >
              <Download className="w-4 h-4" /> Download JSON Backup
            </button>
          </GlassCard>

          <GlassCard className="flex flex-col justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold">Load Sample Demo Data</h3>
              <p className="text-xs lh-text-muted mt-1">If your account is empty, optionally insert sample tasks, INR finance entries, health logs, and courses to explore faster.</p>
            </div>
            <button
              type="button"
              onClick={handleLoadSampleData}
              disabled={saving}
              className="w-fit px-4 py-2 rounded-xl lh-glass-control text-xs font-semibold inline-flex items-center gap-2"
            >
              <Database className="w-4 h-4" /> Load Sample Data
            </button>
          </GlassCard>
        </div>
      )}
    </div>
  );
}
