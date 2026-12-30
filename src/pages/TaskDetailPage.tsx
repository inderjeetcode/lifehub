import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { ArrowLeft, Check, Download, Paperclip, Plus, Trash2, Upload } from 'lucide-react';
import { apiDownloadBlob, apiRequest } from '../lib/api.ts';
import { formatShortDate } from '../shared/constants.ts';
import type { TaskRecord } from '../shared/types.ts';
import { ConfirmDialog, ErrorState, GlassCard, LoadingState, useToast } from '../components/ui/Primitives.tsx';

export function TaskDetailPage({
  taskId,
  onBack,
}: {
  taskId: string;
  onBack: () => void;
}) {
  const { pushToast } = useToast();
  const [task, setTask] = useState<TaskRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newSubtask, setNewSubtask] = useState('');
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDue, setEditDue] = useState('');
  const [editPriority, setEditPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [editStatus, setEditStatus] = useState<'todo' | 'in_progress' | 'completed'>('todo');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [uploading, setUploading] = useState(false);

  const loadDetail = useCallback(async () => {
    try {
      setError(null);
      const res = await apiRequest<{ task: TaskRecord }>(`/tasks/${taskId}`);
      setTask(res.task);
      setEditTitle(res.task.title);
      setEditDesc(res.task.description);
      setEditDue(res.task.dueDate || '');
      setEditPriority(res.task.priority);
      setEditStatus(res.task.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load task details.');
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest(`/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editTitle,
          description: editDesc,
          dueDate: editDue || null,
          priority: editPriority,
          status: editStatus,
        }),
      });
      setEditing(false);
      pushToast('Task updated.');
      loadDetail();
    } catch {
      pushToast('Unable to save changes.', 'error');
    }
  };

  const handleAddSubtask = async (e: FormEvent) => {
    e.preventDefault();
    if (!newSubtask.trim()) return;
    try {
      await apiRequest(`/tasks/${taskId}/subtasks`, {
        method: 'POST',
        body: JSON.stringify({ title: newSubtask.trim() }),
      });
      setNewSubtask('');
      loadDetail();
    } catch {
      pushToast('Unable to add subtask.', 'error');
    }
  };

  const handleToggleSubtask = async (subId: string, current: boolean) => {
    try {
      await apiRequest(`/tasks/${taskId}/subtasks/${subId}`, {
        method: 'PATCH',
        body: JSON.stringify({ isCompleted: !current }),
      });
      loadDetail();
    } catch {
      pushToast('Unable to update subtask.', 'error');
    }
  };

  const handleDeleteSubtask = async (subId: string) => {
    try {
      await apiRequest(`/tasks/${taskId}/subtasks/${subId}`, { method: 'DELETE' });
      loadDetail();
    } catch {
      pushToast('Unable to remove subtask.', 'error');
    }
  };

  const handleUploadAttachment = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('relatedType', 'task');
      form.append('relatedId', taskId);
      await apiRequest('/files/upload', { method: 'POST', body: form });
      pushToast('Attachment uploaded.');
      loadDetail();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleDeleteTask = async () => {
    try {
      await apiRequest(`/tasks/${taskId}`, { method: 'DELETE' });
      pushToast('Task deleted.');
      onBack();
    } catch {
      pushToast('Unable to delete task.', 'error');
    }
  };

  if (loading) return <LoadingState label="Loading task details..." />;
  if (error || !task) return <ErrorState message={error || 'Task not found.'} onRetry={loadDetail} />;

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium lh-text-muted hover:opacity-80"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Tasks
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              await apiRequest(`/tasks/${taskId}/complete`, { method: 'POST' });
              loadDetail();
            }}
            className="px-3.5 py-2 rounded-xl lh-glass-control text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" /> {task.status === 'completed' ? 'Reopen Task' : 'Mark Complete'}
          </button>
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="px-3.5 py-2 rounded-xl lh-btn-primary text-xs font-semibold"
          >
            {editing ? 'Cancel Edit' : 'Edit Task'}
          </button>
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="p-2 rounded-xl lh-glass-control text-rose-500 hover:bg-rose-500/10"
            aria-label="Delete task"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <GlassCard>
        {editing ? (
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <input type="text" required value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="lh-input w-full rounded-xl px-4 py-2.5 text-lg font-semibold" />
            <textarea rows={4} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className="lh-input w-full rounded-xl px-4 py-2.5 text-sm" placeholder="Task description..." />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select value={editPriority} onChange={(e) => setEditPriority(e.target.value as 'low' | 'medium' | 'high')} className="lh-input rounded-xl px-3 py-2 text-sm">
                <option value="low">Low Priority</option>
                <option value="medium">Medium Priority</option>
                <option value="high">High Priority</option>
              </select>
              <select value={editStatus} onChange={(e) => setEditStatus(e.target.value as 'todo' | 'in_progress' | 'completed')} className="lh-input rounded-xl px-3 py-2 text-sm">
                <option value="todo">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
              </select>
              <input type="date" value={editDue} onChange={(e) => setEditDue(e.target.value)} className="lh-input rounded-xl px-3 py-2 text-sm" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Save Changes</button>
            </div>
          </form>
        ) : (
          <div>
            <h1 className={`text-2xl font-bold tracking-tight ${task.status === 'completed' ? 'line-through opacity-60' : ''}`}>
              {task.title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs lh-text-muted mt-2">
              <span>{task.status === 'in_progress' ? 'In Progress' : task.status === 'completed' ? 'Completed' : 'To Do'}</span>
              <span aria-hidden="true">·</span>
              <span>{task.priority.charAt(0).toUpperCase() + task.priority.slice(1)} priority</span>
              {task.categoryName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{task.categoryName}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>Due {formatShortDate(task.dueDate)}</span>
              {task.repeatRule !== 'none' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Repeats {task.repeatRule}</span>
                </>
              )}
            </div>
            <p className="text-sm leading-relaxed mt-5 whitespace-pre-wrap">
              {task.description || 'No description provided yet.'}
            </p>
          </div>
        )}
      </GlassCard>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Subtasks */}
        <GlassCard>
          <h3 className="text-base font-semibold mb-3">Checklist & Subtasks</h3>
          <form onSubmit={handleAddSubtask} className="flex gap-2 mb-4">
            <input
              type="text"
              value={newSubtask}
              onChange={(e) => setNewSubtask(e.target.value)}
              placeholder="Add checklist item..."
              className="lh-input flex-1 rounded-xl px-3 py-2 text-xs min-h-[38px]"
            />
            <button type="submit" className="px-3 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1">
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </form>
          <div className="divide-y lh-border">
            {(task.subtasks ?? []).map((s) => (
              <div key={s.id} className="flex items-center gap-3 py-2.5">
                <button
                  type="button"
                  onClick={() => handleToggleSubtask(s.id, s.isCompleted)}
                  className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                    s.isCompleted ? 'bg-emerald-500 border-emerald-500 text-white' : 'lh-border'
                  }`}
                >
                  {s.isCompleted && <Check className="w-3 h-3" />}
                </button>
                <span className={`text-sm flex-1 ${s.isCompleted ? 'line-through opacity-55' : ''}`}>{s.title}</span>
                <button type="button" onClick={() => handleDeleteSubtask(s.id)} className="p-1 lh-text-muted hover:text-rose-500">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {(task.subtasks ?? []).length === 0 && (
              <p className="text-xs lh-text-muted py-3">No subtasks added yet.</p>
            )}
          </div>
        </GlassCard>

        {/* Attachments & Activity */}
        <div className="space-y-5">
          <GlassCard>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-semibold">Attachments</h3>
              <label className="px-3 py-1.5 rounded-xl lh-glass-control text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> {uploading ? 'Uploading...' : 'Attach File'}
                <input type="file" className="hidden" onChange={handleUploadAttachment} disabled={uploading} />
              </label>
            </div>
            {(task.attachments ?? []).length === 0 ? (
              <p className="text-xs lh-text-muted">No files attached.</p>
            ) : (
              <div className="divide-y lh-border">
                {(task.attachments ?? []).map((f) => (
                  <div key={f.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Paperclip className="w-3.5 h-3.5 lh-text-muted shrink-0" />
                      <span className="text-xs font-medium truncate">{f.originalName}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => apiDownloadBlob(`/files/${f.id}/download`, f.originalName)}
                      className="p-1.5 rounded-lg text-sky-600 dark:text-sky-400 hover:bg-sky-500/10"
                      aria-label={`Download ${f.originalName}`}
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>

          <GlassCard>
            <h3 className="text-base font-semibold mb-3">Activity History</h3>
            <div className="space-y-2.5 max-h-56 overflow-y-auto">
              {(task.activity ?? []).map((a) => (
                <div key={a.id} className="text-xs flex items-center justify-between gap-2">
                  <span className="font-medium capitalize">{a.action.replace(/_/g, ' ')}</span>
                  <span className="lh-text-muted tabular-nums">
                    {new Date(a.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))}
            </div>
          </GlassCard>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete task"
        description="This task will be removed from your list."
        confirmLabel="Delete"
        danger
        onConfirm={handleDeleteTask}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  );
}
