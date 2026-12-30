import { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { NotificationPreferencesRecord, NotificationRecord } from '../shared/types.ts';
import { EmptyState, ErrorState, GlassCard, LoadingState, useToast } from '../components/ui/Primitives.tsx';

export function NotificationsPage({ onUnreadChange }: { onUnreadChange?: () => void }) {
  const { pushToast } = useToast();
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [prefs, setPrefs] = useState<NotificationPreferencesRecord | null>(null);
  const [webPushConfigured, setWebPushConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const [browserPerm, setBrowserPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported',
  );

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await apiRequest<{
        notifications: NotificationRecord[];
        preferences: NotificationPreferencesRecord;
        webPushConfigured: boolean;
      }>('/notifications');
      setItems(res.notifications);
      setPrefs(res.preferences);
      setWebPushConfigured(res.webPushConfigured);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load notifications.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleMarkRead = async (id: string) => {
    await apiRequest(`/notifications/${id}/read`, { method: 'PATCH' });
    load();
    onUnreadChange?.();
  };

  const handleMarkAllRead = async () => {
    await apiRequest('/notifications/read-all', { method: 'POST' });
    pushToast('All notifications marked as read.');
    load();
    onUnreadChange?.();
  };

  const handleDelete = async (id: string) => {
    await apiRequest(`/notifications/${id}`, { method: 'DELETE' });
    load();
    onUnreadChange?.();
  };

  const handleTogglePref = async (key: keyof NotificationPreferencesRecord, value: boolean) => {
    try {
      const res = await apiRequest<{ preferences: NotificationPreferencesRecord }>('/notifications/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ [key]: value }),
      });
      setPrefs(res.preferences);
      pushToast('Notification preference updated.');
    } catch {
      pushToast('Unable to update preference.', 'error');
    }
  };

  const requestBrowserPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      pushToast('Browser notifications are not supported on this device.', 'error');
      return;
    }
    const perm = await Notification.requestPermission();
    setBrowserPerm(perm);
    if (perm === 'granted') {
      await handleTogglePref('browserEnabled', true);
      new Notification('Life Hub', { body: 'Browser notifications are now enabled.' });
    } else {
      await handleTogglePref('browserEnabled', false);
      pushToast('Browser notification permission was denied.', 'error');
    }
  };

  if (loading) return <LoadingState label="Loading notifications..." />;
  if (error) return <ErrorState message={error} onRetry={load} />;

  const visible = tab === 'unread' ? items.filter((n) => !n.isRead) : items;

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Notifications</h2>
          <p className="text-sm lh-text-muted tabular-nums">
            {items.filter((n) => !n.isRead).length} unread reminders and alerts
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center p-1 rounded-xl lh-glass-tile">
            <button type="button" onClick={() => setTab('all')} className={`px-3 py-1.5 rounded-lg text-xs font-medium ${tab === 'all' ? 'lh-btn-primary' : 'lh-text-muted'}`}>
              All
            </button>
            <button type="button" onClick={() => setTab('unread')} className={`px-3 py-1.5 rounded-lg text-xs font-medium ${tab === 'unread' ? 'lh-btn-primary' : 'lh-text-muted'}`}>
              Unread
            </button>
          </div>
          {items.some((n) => !n.isRead) && (
            <button type="button" onClick={handleMarkAllRead} className="px-3.5 py-2 rounded-xl lh-glass-control text-xs font-medium inline-flex items-center gap-1.5">
              <CheckCheck className="w-4 h-4" /> Mark all read
            </button>
          )}
        </div>
      </div>

      <GlassCard className="!p-0 overflow-hidden">
        {visible.length === 0 ? (
          <EmptyState
            icon={<Bell className="w-6 h-6" />}
            title={tab === 'unread' ? 'No unread notifications' : 'No notifications yet'}
            description="Task reminders, calendar alerts, and finance budget notices appear here."
          />
        ) : (
          <div className="divide-y lh-border">
            {visible.map((n) => (
              <div key={n.id} className={`px-5 py-4 flex items-start justify-between gap-4 ${n.isRead ? 'opacity-70' : 'bg-sky-500/[0.04]'}`}>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">{n.title}</div>
                  <p className="text-xs lh-text-muted mt-0.5 leading-relaxed">{n.message}</p>
                  <div className="text-[11px] lh-text-muted mt-1.5 capitalize">
                    {n.notificationType} · {new Date(n.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {!n.isRead && (
                    <button type="button" onClick={() => handleMarkRead(n.id)} className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/10">
                      Mark read
                    </button>
                  )}
                  <button type="button" onClick={() => handleDelete(n.id)} className="p-2 rounded-lg lh-text-muted hover:text-rose-500">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      {/* Preferences & Browser Permissions */}
      {prefs && (
        <GlassCard>
          <div className="flex flex-wrap items-start justify-between gap-3 pb-4 mb-4 border-b lh-border">
            <div>
              <h3 className="text-base font-semibold">Browser & Alert Preferences</h3>
              <p className="text-xs lh-text-muted mt-0.5">
                Browser permission status: <strong className="capitalize">{browserPerm}</strong>
                {!webPushConfigured && ' · Background Web Push requires VAPID keys on the server.'}
              </p>
            </div>
            <button
              type="button"
              onClick={requestBrowserPermission}
              className="px-3.5 py-2 rounded-xl lh-btn-primary text-xs font-semibold whitespace-nowrap"
            >
              {browserPerm === 'granted' ? 'Send Test Browser Alert' : 'Enable Browser Notifications'}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {([
              { key: 'taskEnabled', label: 'Task reminders' },
              { key: 'calendarEnabled', label: 'Calendar & birthday alerts' },
              { key: 'financeEnabled', label: 'Finance & budget alerts' },
              { key: 'healthEnabled', label: 'Health reminders' },
              { key: 'studyEnabled', label: 'Study & Pomodoro alerts' },
              { key: 'goalEnabled', label: 'Goal progress alerts' },
            ] as const).map((item) => (
              <label key={item.key} className="flex items-center justify-between gap-3 p-3.5 rounded-2xl lh-glass-tile cursor-pointer">
                <span className="text-sm font-medium">{item.label}</span>
                <input
                  type="checkbox"
                  checked={prefs[item.key]}
                  onChange={(e) => handleTogglePref(item.key, e.target.checked)}
                  className="w-4 h-4 accent-sky-500"
                />
              </label>
            ))}
          </div>
        </GlassCard>
      )}
    </div>
  );
}
