import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Grid2x2,
  Home,
  Moon,
  Settings,
  Sun,
  Target,
  Timer,
  User,
  Wallet,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ThemeProvider, useTheme } from './context/ThemeContext.tsx';
import { PomodoroProvider, usePomodoro } from './context/PomodoroContext.tsx';
import { ToastProvider, LoadingState, UserAvatar } from './components/ui/Primitives.tsx';
import { AuthScreen } from './components/auth/AuthScreen.tsx';
import { QuickAddMenu, QuickAddModal, type QuickAddAction } from './components/QuickAddModal.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { TasksPage } from './pages/TasksPage.tsx';
import { TaskDetailPage } from './pages/TaskDetailPage.tsx';
import { CalendarPage } from './pages/CalendarPage.tsx';
import { FinancePage } from './pages/FinancePage.tsx';
import { HealthPage } from './pages/HealthPage.tsx';
import { StudyPage } from './pages/StudyPage.tsx';
import { AnalyticsPage } from './pages/AnalyticsPage.tsx';
import { NotificationsPage } from './pages/NotificationsPage.tsx';
import { ProfilePage } from './pages/ProfilePage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { FilesPage, GoalsPage, MoreAppsPage } from './pages/MoreModulesPage.tsx';
import { apiRequest } from './lib/api.ts';
import { getGreeting, type NavRoute } from './shared/constants.ts';

const SIDEBAR_ITEMS: Array<{ id: NavRoute; label: string; icon: typeof Home; group: 'primary' | 'secondary' }> = [
  { id: 'dashboard', label: 'Home', icon: Home, group: 'primary' },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare, group: 'primary' },
  { id: 'calendar', label: 'Calendar', icon: Calendar, group: 'primary' },
  { id: 'finance', label: 'Finance', icon: Wallet, group: 'primary' },
  { id: 'health', label: 'Health', icon: Activity, group: 'secondary' },
  { id: 'study', label: 'Study', icon: BookOpen, group: 'secondary' },
  { id: 'analytics', label: 'Analytics', icon: BarChart3, group: 'secondary' },
  { id: 'goals', label: 'Goals', icon: Target, group: 'secondary' },
  { id: 'files', label: 'Files', icon: FolderOpen, group: 'secondary' },
  { id: 'notifications', label: 'Notifications', icon: Bell, group: 'secondary' },
  { id: 'more', label: 'More Apps', icon: Grid2x2, group: 'secondary' },
  { id: 'profile', label: 'Profile', icon: User, group: 'secondary' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'secondary' },
];

// EXACTLY five primary mobile bottom navigation buttons as required
const MOBILE_NAV: Array<{ id: NavRoute; label: string; icon: typeof Home }> = [
  { id: 'dashboard', label: 'Home', icon: Home },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'finance', label: 'Finance', icon: Wallet },
  { id: 'profile', label: 'Profile', icon: User },
];

function LifeHubShell() {
  const { user, loading } = useAuth();
  const { effectiveDark, setPreviewTheme, saveTheme, theme } = useTheme();
  const pomodoro = usePomodoro();

  const [route, setRoute] = useState<NavRoute>('dashboard');
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [quickAdd, setQuickAdd] = useState<QuickAddAction>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    const initial = { lifeHubRoute: 'dashboard', taskId: null, depth: 0 };
    window.history.replaceState(initial, '');
    const restoreRoute = (event: PopStateEvent) => {
      const state = event.state;
      setRoute(state?.lifeHubRoute ?? 'dashboard');
      setActiveTaskId(state?.taskId ?? null);
      setQuickAdd(null);
      window.scrollTo(0, 0);
    };
    window.addEventListener('popstate', restoreRoute);
    return () => window.removeEventListener('popstate', restoreRoute);
  }, []);

  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return;
    const listener = CapacitorApp.addListener('backButton', () => {
      if (quickAdd) {
        setQuickAdd(null);
      } else if (window.history.state?.depth > 0) {
        window.history.back();
      } else {
        void CapacitorApp.exitApp();
      }
    });
    return () => { void listener.then((handle) => handle.remove()); };
  }, [quickAdd]);

  const loadUnread = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiRequest<{ notifications: Array<{ isRead: boolean }> }>('/notifications');
      setUnreadCount(res.notifications.filter((n) => !n.isRead).length);
    } catch {
      // ignore
    }
  }, [user]);

  useEffect(() => {
    loadUnread();
  }, [loadUnread, refreshKey]);

  const handleToggleDark = async () => {
    const nextMode = effectiveDark ? 'light' : 'dark';
    const nextTheme = { ...theme, themeMode: nextMode as 'light' | 'dark' };
    setPreviewTheme({ themeMode: nextMode });
    try {
      await saveTheme(nextTheme);
    } catch {
      // keep preview active
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <LoadingState label="Opening Life Hub..." />
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  const mm = String(Math.floor(pomodoro.secondsLeft / 60)).padStart(2, '0');
  const ss = String(pomodoro.secondsLeft % 60).padStart(2, '0');

  const todayFormatted = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const navigate = (next: NavRoute) => {
    if (next !== route) window.history.pushState({ lifeHubRoute: next, taskId: null, depth: (window.history.state?.depth ?? 0) + 1 }, '');
    setRoute(next);
    if (next !== 'task-detail') setActiveTaskId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openTask = (taskId: string) => {
    window.history.pushState({ lifeHubRoute: 'task-detail', taskId, depth: (window.history.state?.depth ?? 0) + 1 }, '');
    setActiveTaskId(taskId);
    setRoute('task-detail');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex">
      {/* Collapsible Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col sticky top-0 h-screen border-r lh-sidebar shrink-0 transition-[width] duration-200 z-30 ${
          collapsed ? 'w-[76px]' : 'w-[248px]'
        }`}
      >
        <div className="flex items-center justify-between px-4 h-16 border-b lh-border shrink-0">
          <button
            type="button"
            onClick={() => navigate('dashboard')}
            className="flex items-center gap-2.5 min-w-0"
          >
            <div
              className="w-9 h-9 rounded-2xl flex items-center justify-center text-white font-display font-bold text-base shrink-0"
              style={{ background: 'linear-gradient(135deg, var(--lh-primary), var(--lh-secondary))' }}
            >
              L
            </div>
            {!collapsed && <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap">Life Hub</span>}
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="w-7 h-7 rounded-lg lh-glass-control flex items-center justify-center lh-text-muted shrink-0"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = route === item.id || (item.id === 'tasks' && route === 'task-detail');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                title={collapsed ? item.label : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  active
                    ? 'lh-btn-primary'
                    : 'lh-text-muted hover:bg-white/40 dark:hover:bg-white/10 hover:opacity-100'
                } ${collapsed ? 'justify-center' : ''}`}
              >
                <Icon className="w-4.5 h-4.5 shrink-0" />
                {!collapsed && <span className="truncate whitespace-nowrap">{item.label}</span>}
                {!collapsed && item.id === 'notifications' && unreadCount > 0 && (
                  <span className={`ml-auto text-[11px] font-semibold tabular-nums ${active ? 'text-white' : 'text-sky-600 dark:text-sky-400'}`}>
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t lh-border shrink-0">
          <button
            type="button"
            onClick={() => navigate('profile')}
            className={`w-full flex items-center gap-2.5 p-2 rounded-2xl lh-glass-tile hover:scale-[1.01] transition-transform ${collapsed ? 'justify-center' : ''}`}
          >
            <UserAvatar name={user.fullName} avatarUrl={user.avatarUrl} size="sm" />
            {!collapsed && (
              <div className="text-left min-w-0 flex-1">
                <div className="text-xs font-semibold truncate">{user.fullName}</div>
                <div className="text-[11px] lh-text-muted truncate">{user.isDemo ? 'Demo Workspace' : user.email}</div>
              </div>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-20 h-16 px-4 sm:px-6 lg:px-8 lh-header flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate('profile')}
              className="lg:hidden shrink-0"
              aria-label="Open profile"
            >
              <UserAvatar name={user.fullName} avatarUrl={user.avatarUrl} size="sm" />
            </button>
            <div className="min-w-0">
              <div className="text-sm sm:text-base font-semibold truncate">
                {getGreeting()}, {(user.fullName || user.email || 'User').split(' ')[0]}
              </div>
              <div className="text-[11px] lh-text-muted truncate hidden sm:block">{todayFormatted}</div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {pomodoro.running && (
              <button
                type="button"
                onClick={() => navigate('study')}
                className="px-3 py-1.5 rounded-xl lh-glass-tile text-sky-700 dark:text-sky-300 text-xs font-semibold inline-flex items-center gap-1.5 tabular-nums whitespace-nowrap"
              >
                <Timer className="w-3.5 h-3.5" /> {mm}:{ss}
              </button>
            )}
            <button
              type="button"
              onClick={handleToggleDark}
              className="w-9 h-9 rounded-xl lh-glass-control flex items-center justify-center"
              aria-label={effectiveDark ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              {effectiveDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => navigate('notifications')}
              className="relative w-9 h-9 rounded-xl lh-glass-control flex items-center justify-center"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums shadow-sm">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => navigate('more')}
              className="lg:hidden w-9 h-9 rounded-xl lh-glass-control flex items-center justify-center"
              aria-label="More apps"
            >
              <Grid2x2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate('settings')}
              className="hidden sm:flex w-9 h-9 rounded-xl lh-glass-control items-center justify-center"
              aria-label="Settings"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </header>

        {user.isDemo && (
          <div className="bg-amber-500/12 backdrop-blur-md border-b border-amber-500/20 px-4 sm:px-6 lg:px-8 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-3">
            <span>Demo Workspace — showing clearly labeled sample records isolated from personal accounts.</span>
          </div>
        )}

        <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-32 lg:pb-12">
          {route === 'dashboard' && <DashboardPage onNavigate={navigate} onOpenTask={openTask} refreshKey={refreshKey} />}
          {route === 'tasks' && <TasksPage onOpenTask={openTask} refreshKey={refreshKey} />}
          {route === 'task-detail' && activeTaskId && (
            <TaskDetailPage taskId={activeTaskId} onBack={() => navigate('tasks')} />
          )}
          {route === 'calendar' && <CalendarPage refreshKey={refreshKey} />}
          {route === 'finance' && <FinancePage refreshKey={refreshKey} />}
          {route === 'health' && <HealthPage />}
          {route === 'study' && <StudyPage />}
          {route === 'analytics' && <AnalyticsPage />}
          {route === 'notifications' && <NotificationsPage onUnreadChange={loadUnread} />}
          {route === 'goals' && <GoalsPage />}
          {route === 'files' && <FilesPage />}
          {route === 'more' && <MoreAppsPage onNavigate={navigate} />}
          {route === 'profile' && <ProfilePage />}
          {route === 'settings' && (
            <SettingsPage
              onNavigate={navigate}
              onDataLoaded={() => {
                setRefreshKey((k) => k + 1);
                loadUnread();
              }}
            />
          )}
        </main>
      </div>

      {/* Quick Add Floating Action Button */}
      <QuickAddMenu onSelect={(action) => setQuickAdd(action)} />
      <QuickAddModal
        action={quickAdd}
        onClose={() => setQuickAdd(null)}
        onCreated={() => {
          setRefreshKey((k) => k + 1);
          loadUnread();
        }}
      />

      {/* Mobile Bottom Navigation — EXACTLY 5 buttons in floating iPhone Liquid Glass dock */}
      <nav
        aria-label="Primary mobile navigation"
        className="lg:hidden fixed left-3 right-3 z-30 lh-dock rounded-[26px] px-1.5 py-1.5"
      >
        <div className="grid grid-cols-5 h-[56px] items-center gap-1">
          {MOBILE_NAV.map((item) => {
            const Icon = item.icon;
            const active = route === item.id || (item.id === 'tasks' && route === 'task-detail');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`flex flex-col items-center justify-center gap-1 h-[48px] rounded-[20px] transition-all ${
                  active
                    ? 'lh-glass-control text-sky-600 dark:text-sky-400 font-semibold'
                    : 'lh-text-muted hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-[19px] h-[19px]" />
                <span className="text-[10px] leading-none">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <PomodoroProvider>
            <LifeHubShell />
          </PomodoroProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
