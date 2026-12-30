import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  useDroppable,
  useDraggable,
  type DragEndEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import {
  Check,
  CheckSquare,
  Columns3,
  Filter,
  List,
  Plus,
  Repeat,
  Search,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatShortDate, getTodayIsoDate } from '../shared/constants.ts';
import type { TaskCategory, TaskRecord } from '../shared/types.ts';
import { ConfirmDialog, EmptyState, ErrorState, GlassCard, LoadingState, Modal, useToast } from '../components/ui/Primitives.tsx';

type TaskTab = 'all' | 'today' | 'upcoming' | 'completed';
type ViewMode = 'list' | 'kanban';
type TaskStatus = 'todo' | 'in_progress' | 'completed';

const STATUS_COLUMNS: Array<{ id: TaskStatus; label: string }> = [
  { id: 'todo', label: 'To Do' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'completed', label: 'Completed' },
];

function KanbanCard({
  task,
  onOpen,
  onToggle,
}: {
  task: TaskRecord;
  onOpen: (id: string) => void;
  onToggle: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: task.id,
  });

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      style={{
        transform: CSS.Translate.toString(transform),
        opacity: isDragging ? 0.6 : 1,
      }}
      className="lh-glass-solid rounded-2xl p-3.5 cursor-grab active:cursor-grabbing hover:border-sky-500/40 transition-colors"
    >
      <div className="flex items-start gap-2.5">
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onToggle(task.id);
          }}
          className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border transition-colors ${
            task.status === 'completed'
              ? 'bg-emerald-500 border-emerald-500 text-white'
              : 'lh-border hover:border-sky-500'
          }`}
          aria-label="Toggle complete"
        >
          {task.status === 'completed' && <Check className="w-3 h-3" />}
        </button>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => onOpen(task.id)}
          className="text-left flex-1 min-w-0"
        >
          <div className={`text-sm font-medium leading-snug ${task.status === 'completed' ? 'line-through opacity-60' : ''}`}>
            {task.title}
          </div>
          <div className="text-xs lh-text-muted mt-1.5 flex items-center flex-wrap gap-x-2 gap-y-1">
            <span className={task.priority === 'high' ? 'text-rose-500 font-medium' : task.priority === 'medium' ? 'text-amber-600 dark:text-amber-400' : ''}>
              {task.priority.charAt(0).toUpperCase() + task.priority.slice(1)}
            </span>
            {task.categoryName && (
              <>
                <span aria-hidden="true">·</span>
                <span>{task.categoryName}</span>
              </>
            )}
            {task.dueDate && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{formatShortDate(task.dueDate)}</span>
              </>
            )}
          </div>
          {(task.subtaskCount ?? 0) > 0 && (
            <div className="text-[11px] lh-text-muted mt-1.5 tabular-nums">
              {task.subtaskCompletedCount}/{task.subtaskCount} subtasks done
            </div>
          )}
        </button>
      </div>
    </div>
  );
}

function KanbanColumn({
  status,
  label,
  tasks,
  onOpen,
  onToggle,
}: {
  status: TaskStatus;
  label: string;
  tasks: TaskRecord[];
  onOpen: (id: string) => void;
  onToggle: (id: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <div
      ref={setNodeRef}
      className={`lh-glass rounded-3xl p-4 min-h-[320px] flex flex-col gap-3 transition-colors ${
        isOver ? 'ring-2 ring-sky-500/40' : ''
      }`}
    >
      <div className="flex items-center justify-between px-1">
        <h3 className="text-sm font-semibold">{label}</h3>
        <span className="text-xs lh-text-muted tabular-nums">{tasks.length}</span>
      </div>
      <div className="flex flex-col gap-2.5 flex-1">
        {tasks.map((t) => (
          <KanbanCard key={t.id} task={t} onOpen={onOpen} onToggle={onToggle} />
        ))}
        {tasks.length === 0 && (
          <div className="flex-1 flex items-center justify-center text-xs lh-text-muted border border-dashed lh-border rounded-2xl p-6 text-center">
            Drop a task here
          </div>
        )}
      </div>
    </div>
  );
}

export function TasksPage({
  onOpenTask,
  refreshKey,
}: {
  onOpenTask: (taskId: string) => void;
  refreshKey: number;
}) {
  const { pushToast } = useToast();
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [categories, setCategories] = useState<TaskCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tab, setTab] = useState<TaskTab>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [search, setSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [repeatingOnly, setRepeatingOnly] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<TaskRecord | null>(null);

  // Create form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [status, setStatus] = useState<TaskStatus>('todo');
  const [categoryId, setCategoryId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState(getTodayIsoDate());
  const [repeatRule, setRepeatRule] = useState<'none' | 'daily' | 'weekly' | 'monthly' | 'custom'>('none');
  const [reminderAt, setReminderAt] = useState('');
  const [subtasksText, setSubtasksText] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const loadTasks = useCallback(async () => {
    try {
      setError(null);
      const res = await apiRequest<{ tasks: TaskRecord[]; categories: TaskCategory[] }>('/tasks');
      setTasks(res.tasks);
      setCategories(res.categories);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load tasks.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTasks();
  }, [loadTasks, refreshKey]);

  const today = getTodayIsoDate();

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (tab === 'today' && t.dueDate !== today) return false;
      if (tab === 'upcoming' && (!t.dueDate || t.dueDate <= today || t.status === 'completed')) return false;
      if (tab === 'completed' && t.status !== 'completed') return false;
      if (search && !t.title.toLowerCase().includes(search.toLowerCase()) && !t.description.toLowerCase().includes(search.toLowerCase())) return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (categoryFilter !== 'all' && t.categoryId !== categoryFilter) return false;
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (overdueOnly && !(t.dueDate && t.dueDate < today && t.status !== 'completed')) return false;
      if (repeatingOnly && t.repeatRule === 'none') return false;
      if (dateFrom && (!t.dueDate || t.dueDate < dateFrom)) return false;
      if (dateTo && (!t.dueDate || t.dueDate > dateTo)) return false;
      return true;
    });
  }, [tasks, tab, today, search, priorityFilter, categoryFilter, statusFilter, overdueOnly, repeatingOnly, dateFrom, dateTo]);

  const handleToggle = async (id: string) => {
    try {
      await apiRequest(`/tasks/${id}/complete`, { method: 'POST' });
      loadTasks();
    } catch {
      pushToast('Unable to update task.', 'error');
    }
  };

  const handleKanbanDrop = async (e: DragEndEvent) => {
    const taskId = String(e.active.id);
    const overId = e.over?.id ? String(e.over.id) : null;
    if (!overId || !['todo', 'in_progress', 'completed'].includes(overId)) return;
    const task = tasks.find((t) => t.id === taskId);
    if (!task || task.status === overId) return;

    const nextStatus = overId as TaskStatus;
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, status: nextStatus } : t)));
    try {
      await apiRequest(`/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      pushToast(`Moved to ${STATUS_COLUMNS.find((c) => c.id === nextStatus)?.label}.`);
    } catch {
      pushToast('Unable to move task.', 'error');
      loadTasks();
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const subtasks = subtasksText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      await apiRequest('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title,
          description,
          priority,
          status,
          categoryId: categoryId || null,
          startDate: startDate || null,
          dueDate: dueDate || null,
          repeatRule,
          reminderAt: reminderAt ? new Date(reminderAt).toISOString() : null,
          subtasks,
        }),
      });
      pushToast('Task created.');
      setCreateOpen(false);
      setTitle('');
      setDescription('');
      setSubtasksText('');
      setReminderAt('');
      loadTasks();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to create task.', 'error');
    }
  };

  const handleAddCategory = async () => {
    if (!newCategoryName.trim()) return;
    try {
      const res = await apiRequest<{ category: TaskCategory }>('/tasks/categories', {
        method: 'POST',
        body: JSON.stringify({ name: newCategoryName.trim(), color: '#06b6d4' }),
      });
      setCategories((prev) => [...prev, res.category]);
      setCategoryId(res.category.id);
      setNewCategoryName('');
      pushToast('Category added.');
    } catch {
      pushToast('Unable to add category.', 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/tasks/${deleteTarget.id}`, { method: 'DELETE' });
      pushToast('Task deleted.');
      setDeleteTarget(null);
      loadTasks();
    } catch {
      pushToast('Unable to delete task.', 'error');
    }
  };

  if (loading) return <LoadingState label="Loading tasks..." />;
  if (error) return <ErrorState message={error} onRetry={loadTasks} />;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Tasks</h2>
          <p className="text-sm lh-text-muted tabular-nums">
            {tasks.filter((t) => t.status !== 'completed').length} open · {tasks.filter((t) => t.status === 'completed').length} completed
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center p-1 rounded-xl lh-glass-tile">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 ${viewMode === 'list' ? 'lh-btn-primary' : 'lh-text-muted'}`}
            >
              <List className="w-3.5 h-3.5" /> List
            </button>
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 ${viewMode === 'kanban' ? 'lh-btn-primary' : 'lh-text-muted'}`}
            >
              <Columns3 className="w-3.5 h-3.5" /> Kanban
            </button>
          </div>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="px-4 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> New Task
          </button>
        </div>
      </div>

      {/* Tabs + Search + Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl lh-glass-tile overflow-x-auto">
          {([
            { id: 'all', label: 'All' },
            { id: 'today', label: 'Today' },
            { id: 'upcoming', label: 'Upcoming' },
            { id: 'completed', label: 'Completed' },
          ] as const).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                tab === item.id ? 'lh-btn-primary' : 'lh-text-muted hover:opacity-80'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-4 h-4 lh-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks..."
              className="lh-input w-full rounded-xl pl-9 pr-3 py-2 text-xs min-h-[38px]"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={`px-3 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 min-h-[38px] ${
              showFilters ? 'lh-btn-primary' : 'lh-glass-control'
            }`}
          >
            <Filter className="w-3.5 h-3.5" /> Filters
          </button>
        </div>
      </div>

      {showFilters && (
        <GlassCard className="!p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-[11px] font-medium lh-text-muted mb-1">Priority</label>
              <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2 text-xs">
                <option value="all">All priorities</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium lh-text-muted mb-1">Category</label>
              <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2 text-xs">
                <option value="all">All categories</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium lh-text-muted mb-1">Status</label>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2 text-xs">
                <option value="all">All statuses</option>
                <option value="todo">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium lh-text-muted mb-1">Due From</label>
              <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="block text-[11px] font-medium lh-text-muted mb-1">Due To</label>
              <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2 text-xs" />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 mt-3 pt-3 border-t lh-border">
            <div className="flex items-center gap-4 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} className="rounded" />
                <span>Overdue only</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={repeatingOnly} onChange={(e) => setRepeatingOnly(e.target.checked)} className="rounded" />
                <span>Repeating only</span>
              </label>
            </div>
            <button
              type="button"
              onClick={() => {
                setPriorityFilter('all');
                setCategoryFilter('all');
                setStatusFilter('all');
                setOverdueOnly(false);
                setRepeatingOnly(false);
                setDateFrom('');
                setDateTo('');
                setSearch('');
              }}
              className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
            >
              Reset filters
            </button>
          </div>
        </GlassCard>
      )}

      {/* List View */}
      {viewMode === 'list' && (
        <GlassCard className="!p-0 overflow-hidden">
          {filteredTasks.length === 0 ? (
            <EmptyState
              icon={<CheckSquare className="w-6 h-6" />}
              title="No matching tasks"
              description="Create a task or adjust your active filters."
              actionLabel="New Task"
              onAction={() => setCreateOpen(true)}
            />
          ) : (
            <div className="divide-y lh-border">
              {filteredTasks.map((t) => {
                const isOverdue = Boolean(t.dueDate && t.dueDate < today && t.status !== 'completed');
                return (
                  <div
                    key={t.id}
                    className="flex items-center gap-3.5 px-5 py-3.5 hover:bg-slate-500/5 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => handleToggle(t.id)}
                      className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                        t.status === 'completed'
                          ? 'bg-emerald-500 border-emerald-500 text-white'
                          : 'lh-border hover:border-sky-500'
                      }`}
                      aria-label={`Toggle ${t.title}`}
                    >
                      {t.status === 'completed' && <Check className="w-3.5 h-3.5" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenTask(t.id)}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className={`text-sm font-medium truncate ${t.status === 'completed' ? 'line-through opacity-55' : ''}`}>
                        {t.title}
                      </div>
                      <div className="text-xs lh-text-muted mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className={t.priority === 'high' ? 'text-rose-500 font-medium' : t.priority === 'medium' ? 'text-amber-600 dark:text-amber-400' : ''}>
                          {t.priority.charAt(0).toUpperCase() + t.priority.slice(1)} priority
                        </span>
                        {t.categoryName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{t.categoryName}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{t.status === 'in_progress' ? 'In Progress' : t.status === 'completed' ? 'Completed' : 'To Do'}</span>
                        {t.dueDate && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className={`tabular-nums ${isOverdue ? 'text-rose-500 font-medium' : ''}`}>
                              {isOverdue ? 'Overdue · ' : ''}{formatShortDate(t.dueDate)}
                            </span>
                          </>
                        )}
                        {t.repeatRule !== 'none' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1">
                              <Repeat className="w-3 h-3" /> {t.repeatRule}
                            </span>
                          </>
                        )}
                        {(t.subtaskCount ?? 0) > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{t.subtaskCompletedCount}/{t.subtaskCount} subtasks</span>
                          </>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(t)}
                      className="p-2 rounded-xl lh-text-muted hover:text-rose-500 hover:bg-rose-500/10 transition-colors shrink-0"
                      aria-label={`Delete ${t.title}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </GlassCard>
      )}

      {/* Kanban View */}
      {viewMode === 'kanban' && (
        <DndContext sensors={sensors} onDragEnd={handleKanbanDrop}>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {STATUS_COLUMNS.map((col) => (
              <KanbanColumn
                key={col.id}
                status={col.id}
                label={col.label}
                tasks={filteredTasks.filter((t) => t.status === col.id)}
                onOpen={onOpenTask}
                onToggle={handleToggle}
              />
            ))}
          </div>
        </DndContext>
      )}

      {/* Create Task Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Task" maxWidth="max-w-xl">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1.5">Title</label>
            <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm min-h-[44px]" placeholder="What needs to get done?" />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5">Description</label>
            <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" placeholder="Details, links, or checklist context..." />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1.5">Priority</label>
              <select value={priority} onChange={(e) => setPriority(e.target.value as 'low' | 'medium' | 'high')} className="lh-input w-full rounded-xl px-3 py-2.5 text-sm">
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5">Status</label>
              <select value={status} onChange={(e) => setStatus(e.target.value as TaskStatus)} className="lh-input w-full rounded-xl px-3 py-2.5 text-sm">
                <option value="todo">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
              </select>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-xs font-medium mb-1.5">Repeat</label>
              <select value={repeatRule} onChange={(e) => setRepeatRule(e.target.value as typeof repeatRule)} className="lh-input w-full rounded-xl px-3 py-2.5 text-sm">
                <option value="none">None</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="custom">Custom</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1.5">Start Date</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2.5 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5">Due Date</label>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2.5 text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1.5">Category</label>
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2.5 text-sm">
                <option value="">None</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <div className="flex items-center gap-2 mt-2">
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="New category..."
                  className="lh-input flex-1 rounded-lg px-2.5 py-1.5 text-xs"
                />
                <button type="button" onClick={handleAddCategory} className="px-2.5 py-1.5 rounded-lg lh-glass-control text-xs font-medium">
                  Add
                </button>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5">Reminder (optional)</label>
              <input type="datetime-local" value={reminderAt} onChange={(e) => setReminderAt(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2.5 text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5">Subtasks / Checklist (one per line)</label>
            <textarea rows={2} value={subtasksText} onChange={(e) => setSubtasksText(e.target.value)} className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" placeholder="Draft outline&#10;Review with team" />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="px-4 py-2 rounded-xl lh-glass-control text-sm font-medium">Cancel</button>
            <button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Create Task</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete task"
        description={`Are you sure you want to delete "${deleteTarget?.title}"?`}
        confirmLabel="Delete"
        danger
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
