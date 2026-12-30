import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  BookOpen,
  Calendar,
  Download,
  FileText,
  LayoutGrid,
  List,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiDownloadBlob, apiRequest } from '../lib/api.ts';
import { usePomodoro } from '../context/PomodoroContext.tsx';
import { formatShortDate } from '../shared/constants.ts';
import type { CourseRecord, PomodoroSessionRecord, StudyMaterialRecord, StudySessionRecord } from '../shared/types.ts';
import { EmptyState, ErrorState, GlassCard, LoadingState, Modal, ProgressRing, useToast } from '../components/ui/Primitives.tsx';

interface StudyOverviewData {
  courses: CourseRecord[];
  sessions: StudySessionRecord[];
  pomodoros: PomodoroSessionRecord[];
  materials: StudyMaterialRecord[];
}

type StudyTab = 'courses' | 'pomodoro' | 'schedule' | 'materials';

export function StudyPage() {
  const { pushToast } = useToast();
  const pomodoro = usePomodoro();
  const [data, setData] = useState<StudyOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<StudyTab>('courses');
  const [matView, setMatView] = useState<'cards' | 'list'>('cards');

  const [courseModal, setCourseModal] = useState(false);
  const [sessionModal, setSessionModal] = useState(false);
  const [materialModal, setMaterialModal] = useState(false);
  const [openMaterial, setOpenMaterial] = useState<StudyMaterialRecord | null>(null);

  // Course form
  const [cName, setCName] = useState('');
  const [cSubject, setCSubject] = useState('');
  const [cDesc, setCDesc] = useState('');
  const [cTarget, setCTarget] = useState('');
  const [cColor, setCColor] = useState('#0ea5e9');

  // Session form
  const [sTitle, setSTitle] = useState('');
  const [sCourse, setSCourse] = useState('');
  const [sStart, setSStart] = useState('');
  const [sEnd, setSEnd] = useState('');
  const [sDesc, setSDesc] = useState('');

  // Material form
  const [mTitle, setMTitle] = useState('');
  const [mCourse, setMCourse] = useState('');
  const [mType, setMType] = useState<'text' | 'pdf' | 'document'>('text');
  const [mContent, setMContent] = useState('');
  const [mFileId, setMFileId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await apiRequest<StudyOverviewData>('/study/overview');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load study data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, pomodoro.completedTick]);

  const handleAddCourse = async (e: FormEvent) => {
    e.preventDefault();
    await apiRequest('/study/courses', {
      method: 'POST',
      body: JSON.stringify({
        name: cName,
        subject: cSubject || 'General',
        description: cDesc,
        targetDate: cTarget || null,
        color: cColor,
      }),
    });
    pushToast('Course added.');
    setCourseModal(false);
    setCName('');
    setCSubject('');
    setCDesc('');
    load();
  };

  const handleCourseProgress = async (id: string, progress: number) => {
    setData((prev) =>
      prev
        ? { ...prev, courses: prev.courses.map((c) => (c.id === id ? { ...c, progress } : c)) }
        : prev,
    );
    await apiRequest(`/study/courses/${id}`, { method: 'PATCH', body: JSON.stringify({ progress }) });
  };

  const handleAddSession = async (e: FormEvent) => {
    e.preventDefault();
    await apiRequest('/study/sessions', {
      method: 'POST',
      body: JSON.stringify({
        title: sTitle,
        courseId: sCourse || null,
        startAt: new Date(sStart).toISOString(),
        endAt: new Date(sEnd).toISOString(),
        description: sDesc,
      }),
    });
    pushToast('Study session scheduled.');
    setSessionModal(false);
    setSTitle('');
    setSDesc('');
    load();
  };

  const handleUploadStudyFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('relatedType', 'study');
      const res = await apiRequest<{ file: { id: string; originalName: string; mimeType: string } }>('/files/upload', {
        method: 'POST',
        body: form,
      });
      setMFileId(res.file.id);
      if (!mTitle) setMTitle(res.file.originalName);
      setMType(res.file.mimeType === 'application/pdf' ? 'pdf' : 'document');
      pushToast('File uploaded and ready to save.');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleAddMaterial = async (e: FormEvent) => {
    e.preventDefault();
    await apiRequest('/study/materials', {
      method: 'POST',
      body: JSON.stringify({
        title: mTitle,
        courseId: mCourse || null,
        materialType: mType,
        textContent: mContent,
        fileId: mFileId,
      }),
    });
    pushToast('Study material saved.');
    setMaterialModal(false);
    setMTitle('');
    setMContent('');
    setMFileId(null);
    load();
  };

  const mm = String(Math.floor(pomodoro.secondsLeft / 60)).padStart(2, '0');
  const ss = String(pomodoro.secondsLeft % 60).padStart(2, '0');

  if (loading) return <LoadingState label="Loading study workspace..." />;
  if (error || !data) return <ErrorState message={error || 'Unable to load'} onRetry={load} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Study Management</h2>
          <p className="text-sm lh-text-muted">Courses, persistent Pomodoro timer, study timetable, and learning materials.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setCourseModal(true)} className="px-3.5 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5">
            <Plus className="w-4 h-4" /> Course
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl lh-glass-tile overflow-x-auto w-fit max-w-full">
        {([
          { id: 'courses', label: 'Courses' },
          { id: 'pomodoro', label: `Pomodoro${pomodoro.running ? ` (${mm}:${ss})` : ''}` },
          { id: 'schedule', label: 'Schedule' },
          { id: 'materials', label: 'Materials' },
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

      {tab === 'courses' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.courses.map((c) => (
            <GlassCard key={c.id} className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-xs lh-text-muted">{c.subject}</span>
                  <h3 className="text-base font-semibold mt-0.5 truncate">{c.name}</h3>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await apiRequest(`/study/courses/${c.id}`, { method: 'DELETE' });
                    load();
                  }}
                  className="p-1.5 lh-text-muted hover:text-rose-500"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              {c.description && <p className="text-xs lh-text-muted line-clamp-2">{c.description}</p>}
              <div className="mt-auto pt-2">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="capitalize font-medium">{c.status}</span>
                  <span className="tabular-nums font-semibold">{c.progress}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={c.progress}
                  onChange={(e) => handleCourseProgress(c.id, Number(e.target.value))}
                  className="w-full accent-sky-500 cursor-pointer"
                  aria-label={`Progress for ${c.name}`}
                />
                {c.targetDate && <p className="text-[11px] lh-text-muted mt-1">Target: {formatShortDate(c.targetDate)}</p>}
              </div>
            </GlassCard>
          ))}
          {data.courses.length === 0 && (
            <GlassCard className="md:col-span-3">
              <EmptyState icon={<BookOpen className="w-6 h-6" />} title="No courses yet" description="Add your courses or learning tracks to monitor progress." actionLabel="Add Course" onAction={() => setCourseModal(true)} />
            </GlassCard>
          )}
        </div>
      )}

      {tab === 'pomodoro' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <GlassCard className="lg:col-span-2 flex flex-col items-center text-center py-8">
            <div className="flex items-center gap-1 p-1 rounded-xl lh-glass-tile mb-6">
              {([
                { id: 'focus', label: 'Focus (25m)' },
                { id: 'short_break', label: 'Short Break (5m)' },
                { id: 'long_break', label: 'Long Break (15m)' },
              ] as const).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => pomodoro.setMode(m.id)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium ${pomodoro.mode === m.id ? 'lh-btn-primary' : 'lh-text-muted'}`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <ProgressRing
              value={pomodoro.totalSeconds - pomodoro.secondsLeft}
              max={pomodoro.totalSeconds}
              size={220}
              strokeWidth={12}
              color={pomodoro.mode === 'focus' ? 'var(--lh-primary)' : 'var(--lh-secondary)'}
              label={`${mm}:${ss}`}
            />

            <div className="w-full max-w-xs mt-6">
              <select
                value={pomodoro.courseId}
                onChange={(e) => pomodoro.setCourseId(e.target.value)}
                className="lh-input w-full rounded-xl px-3.5 py-2 text-xs"
              >
                <option value="">Link to course (optional)</option>
                {data.courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>

            <div className="flex items-center gap-3 mt-6">
              <button
                type="button"
                onClick={pomodoro.toggleRun}
                className="px-6 py-3 rounded-2xl lh-btn-primary text-sm font-semibold inline-flex items-center gap-2 min-w-[140px] justify-center"
              >
                {pomodoro.running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                {pomodoro.running ? 'Pause' : 'Start'}
              </button>
              <button
                type="button"
                onClick={pomodoro.reset}
                className="p-3 rounded-2xl lh-glass-control"
                aria-label="Reset timer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs lh-text-muted mt-4">The timer keeps running when you switch pages inside Life Hub.</p>
          </GlassCard>

          <GlassCard>
            <h3 className="text-base font-semibold mb-3">Session History</h3>
            <div className="divide-y lh-border max-h-80 overflow-y-auto">
              {data.pomodoros.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium capitalize">{p.sessionType.replace('_', ' ')}</div>
                    <div className="lh-text-muted truncate">{p.courseName || 'General study'}</div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="font-semibold">{Math.round(p.durationSeconds / 60)} min</div>
                    <div className="lh-text-muted">{new Date(p.startedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</div>
                  </div>
                </div>
              ))}
              {data.pomodoros.length === 0 && (
                <p className="text-xs lh-text-muted py-6 text-center">Complete a focus session to record history.</p>
              )}
            </div>
          </GlassCard>
        </div>
      )}

      {tab === 'schedule' && (
        <GlassCard className="!p-0 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b lh-border">
            <h3 className="text-base font-semibold">Study Timetable</h3>
            <button type="button" onClick={() => setSessionModal(true)} className="px-3.5 py-1.5 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5" /> Schedule Session
            </button>
          </div>
          {data.sessions.length === 0 ? (
            <EmptyState icon={<Calendar className="w-6 h-6" />} title="No study sessions scheduled" description="Plan upcoming study blocks linked to your courses." actionLabel="Schedule Session" onAction={() => setSessionModal(true)} />
          ) : (
            <div className="divide-y lh-border">
              {data.sessions.map((s) => (
                <div key={s.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{s.title}</div>
                    <div className="text-xs lh-text-muted tabular-nums">
                      {s.courseName ? `${s.courseName} · ` : ''}
                      {new Date(s.startAt).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      value={s.status}
                      onChange={async (e) => {
                        await apiRequest(`/study/sessions/${s.id}`, { method: 'PATCH', body: JSON.stringify({ status: e.target.value }) });
                        load();
                      }}
                      className="lh-input rounded-lg px-2 py-1 text-xs"
                    >
                      <option value="scheduled">Scheduled</option>
                      <option value="completed">Completed</option>
                      <option value="missed">Missed</option>
                    </select>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/study/sessions/${s.id}`, { method: 'DELETE' });
                        load();
                      }}
                      className="p-1.5 lh-text-muted hover:text-rose-500"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      )}

      {tab === 'materials' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center p-1 rounded-xl lh-glass-tile">
              <button type="button" onClick={() => setMatView('cards')} className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 ${matView === 'cards' ? 'lh-btn-primary' : 'lh-text-muted'}`}>
                <LayoutGrid className="w-3.5 h-3.5" /> Cards
              </button>
              <button type="button" onClick={() => setMatView('list')} className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 ${matView === 'list' ? 'lh-btn-primary' : 'lh-text-muted'}`}>
                <List className="w-3.5 h-3.5" /> List
              </button>
            </div>
            <button type="button" onClick={() => setMaterialModal(true)} className="px-4 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> Add Material
            </button>
          </div>

          {matView === 'cards' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {data.materials.map((m) => (
                <GlassCard key={m.id} className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[11px] lh-text-muted uppercase">{m.materialType} {m.courseName ? `· ${m.courseName}` : ''}</span>
                      <h3 className="text-base font-semibold mt-0.5 truncate">{m.title}</h3>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/study/materials/${m.id}`, { method: 'DELETE' });
                        load();
                      }}
                      className="p-1 lh-text-muted hover:text-rose-500"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-xs lh-text-muted line-clamp-3 flex-1">
                    {m.textContent || m.fileName || 'Uploaded learning resource'}
                  </p>
                  <div className="pt-2 flex items-center gap-2">
                    <button type="button" onClick={() => setOpenMaterial(m)} className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline">
                      Open
                    </button>
                    {m.fileId && (
                      <button
                        type="button"
                        onClick={() => apiDownloadBlob(`/files/${m.fileId}/download`, m.fileName || m.title)}
                        className="text-xs font-medium lh-text-muted inline-flex items-center gap-1 hover:underline ml-auto"
                      >
                        <Download className="w-3.5 h-3.5" /> Download
                      </button>
                    )}
                  </div>
                </GlassCard>
              ))}
              {data.materials.length === 0 && (
                <GlassCard className="md:col-span-3">
                  <EmptyState icon={<FileText className="w-6 h-6" />} title="No study materials yet" description="Save reference text, PDFs, or documents linked to your courses." actionLabel="Add Material" onAction={() => setMaterialModal(true)} />
                </GlassCard>
              )}
            </div>
          ) : (
            <GlassCard className="!p-0 overflow-hidden">
              <div className="divide-y lh-border">
                {data.materials.map((m) => (
                  <div key={m.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <button type="button" onClick={() => setOpenMaterial(m)} className="text-left min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">{m.title}</div>
                      <div className="text-xs lh-text-muted uppercase">{m.materialType} {m.courseName ? `· ${m.courseName}` : ''}</div>
                    </button>
                    <div className="flex items-center gap-2">
                      {m.fileId && (
                        <button type="button" onClick={() => apiDownloadBlob(`/files/${m.fileId}/download`, m.fileName || m.title)} className="p-1.5 text-sky-500">
                          <Download className="w-4 h-4" />
                        </button>
                      )}
                      <button type="button" onClick={async () => { await apiRequest(`/study/materials/${m.id}`, { method: 'DELETE' }); load(); }} className="p-1.5 lh-text-muted hover:text-rose-500">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </GlassCard>
          )}
        </div>
      )}

      {/* Modals */}
      <Modal open={courseModal} onClose={() => setCourseModal(false)} title="Add Course">
        <form onSubmit={handleAddCourse} className="space-y-3.5">
          <input type="text" required value={cName} onChange={(e) => setCName(e.target.value)} placeholder="Course name" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input type="text" required value={cSubject} onChange={(e) => setCSubject(e.target.value)} placeholder="Subject" className="lh-input rounded-xl px-3.5 py-2.5 text-sm" />
            <input type="date" value={cTarget} onChange={(e) => setCTarget(e.target.value)} className="lh-input rounded-xl px-3.5 py-2.5 text-sm" />
          </div>
          <textarea rows={3} value={cDesc} onChange={(e) => setCDesc(e.target.value)} placeholder="Course description" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="flex items-center gap-2">
            {['#0ea5e9', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899'].map((col) => (
              <button key={col} type="button" onClick={() => setCColor(col)} className={`w-7 h-7 rounded-full ${cColor === col ? 'ring-2 ring-offset-2 ring-slate-500' : ''}`} style={{ backgroundColor: col }} />
            ))}
          </div>
          <div className="flex justify-end pt-2"><button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Save Course</button></div>
        </form>
      </Modal>

      <Modal open={sessionModal} onClose={() => setSessionModal(false)} title="Schedule Study Session">
        <form onSubmit={handleAddSession} className="space-y-3.5">
          <input type="text" required value={sTitle} onChange={(e) => setSTitle(e.target.value)} placeholder="Session topic" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <select value={sCourse} onChange={(e) => setSCourse(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2.5 text-sm">
            <option value="">General (no course)</option>
            {data.courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input type="datetime-local" required value={sStart} onChange={(e) => setSStart(e.target.value)} className="lh-input rounded-xl px-3 py-2.5 text-sm" />
            <input type="datetime-local" required value={sEnd} onChange={(e) => setSEnd(e.target.value)} className="lh-input rounded-xl px-3 py-2.5 text-sm" />
          </div>
          <textarea rows={2} value={sDesc} onChange={(e) => setSDesc(e.target.value)} placeholder="Session goals (optional)" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="flex justify-end pt-2"><button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Schedule</button></div>
        </form>
      </Modal>

      <Modal open={materialModal} onClose={() => setMaterialModal(false)} title="Add Study Material">
        <form onSubmit={handleAddMaterial} className="space-y-3.5">
          <input type="text" required value={mTitle} onChange={(e) => setMTitle(e.target.value)} placeholder="Material title" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <select value={mType} onChange={(e) => setMType(e.target.value as typeof mType)} className="lh-input rounded-xl px-3 py-2.5 text-sm">
              <option value="text">Text Material</option>
              <option value="pdf">PDF Document</option>
              <option value="document">Document File</option>
            </select>
            <select value={mCourse} onChange={(e) => setMCourse(e.target.value)} className="lh-input rounded-xl px-3 py-2.5 text-sm">
              <option value="">No linked course</option>
              {data.courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <textarea rows={4} value={mContent} onChange={(e) => setMContent(e.target.value)} placeholder="Paste summary or study content..." className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <label className="w-full py-3 rounded-xl border border-dashed lh-border flex items-center justify-center gap-2 text-xs font-medium cursor-pointer hover:bg-slate-500/5">
            <Upload className="w-4 h-4" /> {uploading ? 'Uploading...' : mFileId ? 'File attached! Replace?' : 'Upload PDF or document (max 10 MB)'}
            <input type="file" accept=".pdf,.doc,.docx,.txt,.ppt,.pptx,.xlsx" className="hidden" onChange={handleUploadStudyFile} />
          </label>
          <div className="flex justify-end pt-2"><button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Save Material</button></div>
        </form>
      </Modal>

      <Modal open={Boolean(openMaterial)} onClose={() => setOpenMaterial(null)} title={openMaterial?.title || ''}>
        <div className="space-y-4">
          <div className="text-xs lh-text-muted uppercase">{openMaterial?.materialType} {openMaterial?.courseName ? `· ${openMaterial.courseName}` : ''}</div>
          {openMaterial?.textContent && <p className="text-sm whitespace-pre-wrap leading-relaxed">{openMaterial.textContent}</p>}
          {openMaterial?.fileId && (
            <button
              type="button"
              onClick={() => apiDownloadBlob(`/files/${openMaterial.fileId}/download`, openMaterial.fileName || openMaterial.title)}
              className="px-4 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-2"
            >
              <Download className="w-4 h-4" /> Download {openMaterial.fileName || 'File'}
            </button>
          )}
        </div>
      </Modal>
    </div>
  );
}
