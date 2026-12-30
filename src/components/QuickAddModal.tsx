import { useEffect, useState, type FormEvent } from 'react';
import { Bell, Calendar, CheckSquare, Plus, TrendingDown, TrendingUp, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { getTodayIsoDate } from '../shared/constants.ts';
import type { FinanceAccountRecord, FinanceCategoryRecord, TaskCategory } from '../shared/types.ts';
import { Modal, useToast } from './ui/Primitives.tsx';

export type QuickAddAction = 'task' | 'expense' | 'income' | 'reminder' | 'event' | null;

export function QuickAddMenu({
  onSelect,
}: {
  onSelect: (action: Exclude<QuickAddAction, null>) => void;
}) {
  const [open, setOpen] = useState(false);

  const actions: Array<{ id: Exclude<QuickAddAction, null>; label: string; icon: typeof CheckSquare; color: string }> = [
    { id: 'task', label: 'Add Task', icon: CheckSquare, color: '#0ea5e9' },
    { id: 'expense', label: 'Add Expense', icon: TrendingDown, color: '#ef4444' },
    { id: 'income', label: 'Add Income', icon: TrendingUp, color: '#10b981' },
    { id: 'reminder', label: 'Add Reminder', icon: Bell, color: '#f59e0b' },
    { id: 'event', label: 'Add Event', icon: Calendar, color: '#8b5cf6' },
  ];

  return (
    <div className="fixed bottom-[90px] lg:bottom-6 right-4 sm:right-6 z-40 flex flex-col items-end gap-2.5">
      {open && (
        <div className="lh-glass-solid rounded-3xl p-2 flex flex-col gap-1 min-w-[192px] mb-0.5">
          {actions.map((act) => {
            const Icon = act.icon;
            return (
              <button
                key={act.id}
                type="button"
                onClick={() => {
                  setOpen(false);
                  onSelect(act.id);
                }}
                className="flex items-center gap-3 px-3 py-2.5 rounded-2xl text-sm font-medium hover:bg-white/45 dark:hover:bg-white/10 transition-colors text-left"
              >
                <span
                  className="w-8 h-8 rounded-xl flex items-center justify-center text-white shrink-0 shadow-sm"
                  style={{ backgroundColor: act.color }}
                >
                  <Icon className="w-4 h-4" />
                </span>
                <span className="whitespace-nowrap">{act.label}</span>
              </button>
            );
          })}
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-13 h-13 rounded-full lh-fab-glass flex items-center justify-center"
        aria-label={open ? 'Close Quick Add menu' : 'Open Quick Add menu'}
      >
        {open ? <X className="w-6 h-6" /> : <Plus className="w-6 h-6" />}
      </button>
    </div>
  );
}

export function QuickAddModal({
  action,
  onClose,
  onCreated,
}: {
  action: QuickAddAction;
  onClose: () => void;
  onCreated: () => void;
}) {
  const { pushToast } = useToast();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(getTodayIsoDate());
  const [time, setTime] = useState('10:00');
  const [endTime, setEndTime] = useState('11:00');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [taskCategories, setTaskCategories] = useState<TaskCategory[]>([]);
  const [accounts, setAccounts] = useState<FinanceAccountRecord[]>([]);
  const [finCategories, setFinCategories] = useState<FinanceCategoryRecord[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!action) return;
    setTitle('');
    setDescription('');
    setAmount('');
    setDate(getTodayIsoDate());
    if (action === 'task') {
      apiRequest<{ categories: TaskCategory[] }>('/tasks/categories')
        .then((r) => setTaskCategories(r.categories))
        .catch(() => {});
    }
    if (action === 'expense' || action === 'income') {
      apiRequest<{ accounts: FinanceAccountRecord[]; categories: FinanceCategoryRecord[] }>('/finance/overview')
        .then((r) => {
          setAccounts(r.accounts);
          setFinCategories(r.categories.filter((c) => c.categoryType === action));
          if (r.accounts[0]) setAccountId(r.accounts[0].id);
        })
        .catch(() => {});
    }
  }, [action]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!action) return;
    setSubmitting(true);
    try {
      if (action === 'task') {
        await apiRequest('/tasks', {
          method: 'POST',
          body: JSON.stringify({
            title,
            description,
            priority,
            dueDate: date || null,
            categoryId: categoryId || null,
          }),
        });
        pushToast('Task added.');
      } else if (action === 'expense' || action === 'income') {
        if (!accountId) {
          pushToast('Please create a finance account first.', 'error');
          setSubmitting(false);
          return;
        }
        await apiRequest('/finance/transactions', {
          method: 'POST',
          body: JSON.stringify({
            title,
            type: action,
            amount: Number(amount),
            accountId,
            categoryId: categoryId || null,
            transactionDate: date,
            description,
          }),
        });
        pushToast(action === 'income' ? 'Income recorded.' : 'Expense recorded.');
      } else if (action === 'reminder') {
        const scheduledAt = new Date(`${date}T${time}:00`).toISOString();
        await apiRequest('/calendar/reminders', {
          method: 'POST',
          body: JSON.stringify({ title, description, scheduledAt }),
        });
        pushToast('Reminder scheduled.');
      } else if (action === 'event') {
        const startAt = new Date(`${date}T${time}:00`).toISOString();
        const endAt = new Date(`${date}T${endTime}:00`).toISOString();
        await apiRequest('/calendar/events', {
          method: 'POST',
          body: JSON.stringify({
            title,
            description,
            startAt,
            endAt,
            eventType: 'event',
            color: '#8b5cf6',
          }),
        });
        pushToast('Event created.');
      }
      onCreated();
      onClose();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to save entry.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const titles: Record<Exclude<QuickAddAction, null>, string> = {
    task: 'Quick Add Task',
    expense: 'Quick Add Expense',
    income: 'Quick Add Income',
    reminder: 'Quick Add Reminder',
    event: 'Quick Add Event',
  };

  return (
    <Modal open={Boolean(action)} onClose={onClose} title={action ? titles[action] : ''}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-medium mb-1.5">Title</label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Enter title..."
            className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm min-h-[44px]"
          />
        </div>

        {(action === 'expense' || action === 'income') && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1.5">Amount (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5">Account</label>
              <select
                required
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm min-h-[44px]"
              >
                {accounts.length === 0 && <option value="">No accounts yet</option>}
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1.5">Date</label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm min-h-[44px]"
            />
          </div>

          {action === 'task' && (
            <div>
              <label className="block text-xs font-medium mb-1.5">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as 'low' | 'medium' | 'high')}
                className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm min-h-[44px]"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
          )}

          {(action === 'reminder' || action === 'event') && (
            <div>
              <label className="block text-xs font-medium mb-1.5">Start Time</label>
              <input
                type="time"
                required
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>
          )}

          {(action === 'expense' || action === 'income') && (
            <div>
              <label className="block text-xs font-medium mb-1.5">Category</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm min-h-[44px]"
              >
                <option value="">Uncategorized</option>
                {finCategories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          )}
        </div>

        {action === 'event' && (
          <div>
            <label className="block text-xs font-medium mb-1.5">End Time</label>
            <input
              type="time"
              required
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm min-h-[44px]"
            />
          </div>
        )}

        {action === 'task' && taskCategories.length > 0 && (
          <div>
            <label className="block text-xs font-medium mb-1.5">Category</label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm min-h-[44px]"
            >
              <option value="">None</option>
              {taskCategories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium mb-1.5">Description (optional)</label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm"
            placeholder="Add context..."
          />
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium rounded-xl lh-glass-control"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2 text-sm font-semibold rounded-xl lh-btn-primary disabled:opacity-60"
          >
            {submitting ? 'Saving...' : 'Save'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
