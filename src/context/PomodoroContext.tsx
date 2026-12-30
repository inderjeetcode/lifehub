import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { apiRequest } from '../lib/api.ts';

export type PomodoroMode = 'focus' | 'short_break' | 'long_break';

interface PomodoroContextValue {
  mode: PomodoroMode;
  secondsLeft: number;
  totalSeconds: number;
  running: boolean;
  courseId: string;
  setCourseId: (id: string) => void;
  setMode: (mode: PomodoroMode) => void;
  toggleRun: () => void;
  reset: () => void;
  durations: { focus: number; short_break: number; long_break: number };
  updateDurations: (d: { focus: number; short_break: number; long_break: number }) => void;
  completedTick: number;
}

const PomodoroContext = createContext<PomodoroContextValue | null>(null);

export function PomodoroProvider({ children }: { children: ReactNode }) {
  const [durations, setDurations] = useState({
    focus: 25 * 60,
    short_break: 5 * 60,
    long_break: 15 * 60,
  });
  const [mode, setModeState] = useState<PomodoroMode>('focus');
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [courseId, setCourseId] = useState('');
  const [completedTick, setCompletedTick] = useState(0);
  const startedAtRef = useRef<string | null>(null);

  const setMode = useCallback(
    (nextMode: PomodoroMode) => {
      setRunning(false);
      setModeState(nextMode);
      setSecondsLeft(durations[nextMode]);
      startedAtRef.current = null;
    },
    [durations],
  );

  const updateDurations = useCallback(
    (d: { focus: number; short_break: number; long_break: number }) => {
      setDurations(d);
      if (!running) {
        setSecondsLeft(d[mode]);
      }
    },
    [mode, running],
  );

  const reset = useCallback(() => {
    setRunning(false);
    setSecondsLeft(durations[mode]);
    startedAtRef.current = null;
  }, [durations, mode]);

  const toggleRun = useCallback(() => {
    setRunning((prev) => {
      if (!prev && !startedAtRef.current) {
        startedAtRef.current = new Date().toISOString();
      }
      return !prev;
    });
  }, []);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          const durationSeconds = durations[mode];
          const startedAt = startedAtRef.current ?? new Date(Date.now() - durationSeconds * 1000).toISOString();
          startedAtRef.current = null;

          // Record completed session to PostgreSQL
          apiRequest('/study/pomodoro', {
            method: 'POST',
            body: JSON.stringify({
              courseId: courseId || null,
              sessionType: mode,
              durationSeconds,
              completed: true,
              startedAt,
            }),
          })
            .then(() => setCompletedTick((n) => n + 1))
            .catch(() => {});

          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification('Life Hub Pomodoro', {
              body: mode === 'focus' ? 'Focus session complete! Time for a short break.' : 'Break finished. Ready to focus again?',
            });
          }
          return durations[mode];
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running, mode, durations, courseId]);

  return (
    <PomodoroContext.Provider
      value={{
        mode,
        secondsLeft,
        totalSeconds: durations[mode],
        running,
        courseId,
        setCourseId,
        setMode,
        toggleRun,
        reset,
        durations,
        updateDurations,
        completedTick,
      }}
    >
      {children}
    </PomodoroContext.Provider>
  );
}

export function usePomodoro() {
  const ctx = useContext(PomodoroContext);
  if (!ctx) throw new Error('usePomodoro must be used inside PomodoroProvider');
  return ctx;
}
