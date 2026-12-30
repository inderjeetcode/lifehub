import type { ThemeTokens, WidgetType } from './constants.ts';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  emailVerifiedAt: string | null;
  isDemo: boolean;
  createdAt: string;
  hasPassword?: boolean;
}

export interface UserSettingsData extends ThemeTokens {
  timezone: string;
  currency: string;
  pomodoroFocusMin: number;
  pomodoroShortBreakMin: number;
  pomodoroLongBreakMin: number;
  stepGoal: number;
  waterGoalMl: number;
  sleepGoalMinutes: number;
  calorieGoal: number;
  targetWeightKg: string | null;
  privacyMode: boolean;
}

export interface DashboardWidgetRecord {
  id: string;
  widgetType: WidgetType;
  position: number;
  size: 'small' | 'medium' | 'large';
  isVisible: boolean;
  configuration: Record<string, unknown>;
}

export interface TaskCategory {
  id: string;
  name: string;
  color: string;
}

export interface TaskSubtask {
  id: string;
  taskId: string;
  title: string;
  isCompleted: boolean;
  position: number;
}

export interface TaskActivityItem {
  id: string;
  taskId: string;
  action: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface TaskRecord {
  id: string;
  title: string;
  description: string;
  priority: 'low' | 'medium' | 'high';
  status: 'todo' | 'in_progress' | 'completed';
  categoryId: string | null;
  categoryName?: string | null;
  categoryColor?: string | null;
  startDate: string | null;
  dueDate: string | null;
  repeatRule: 'none' | 'daily' | 'weekly' | 'monthly' | 'custom';
  reminderAt: string | null;
  position: number;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  subtaskCount?: number;
  subtaskCompletedCount?: number;
  subtasks?: TaskSubtask[];
  activity?: TaskActivityItem[];
  attachments?: UploadedFileRecord[];
}

export interface CalendarEventRecord {
  id: string;
  title: string;
  description: string;
  eventType: string;
  startAt: string;
  endAt: string;
  allDay: boolean;
  color: string;
  recurrenceRule: string;
  location: string;
}

export interface BirthdayRecord {
  id: string;
  name: string;
  date: string;
  reminderEnabled: boolean;
  notes: string;
}

export interface ReminderRecord {
  id: string;
  title: string;
  description: string;
  scheduledAt: string;
  relatedType: string;
  relatedId: string | null;
  status: string;
}

export interface FinanceAccountRecord {
  id: string;
  name: string;
  accountType: 'cash' | 'bank' | 'savings' | 'wallet' | 'custom';
  currency: string;
  openingBalance: string;
  currentBalance: string;
  color: string;
  isActive: boolean;
}

export interface FinanceCategoryRecord {
  id: string;
  name: string;
  categoryType: 'income' | 'expense';
  color: string;
}

export interface FinanceTransactionRecord {
  id: string;
  accountId: string;
  accountName?: string;
  categoryId: string | null;
  categoryName?: string | null;
  categoryColor?: string | null;
  title: string;
  type: 'income' | 'expense' | 'transfer';
  amount: string;
  description: string;
  transactionDate: string;
  transferGroupId: string | null;
  transferDirection: 'in' | 'out' | null;
  createdAt: string;
}

export interface BudgetRecord {
  id: string;
  categoryId: string | null;
  categoryName?: string | null;
  categoryColor?: string | null;
  title: string;
  budgetType: 'weekly' | 'monthly';
  amount: string;
  spent: number;
  remaining: number;
  startDate: string;
  endDate: string;
}

export interface SavingsGoalRecord {
  id: string;
  title: string;
  targetAmount: string;
  currentAmount: string;
  targetDate: string | null;
  status: 'active' | 'completed';
  color: string;
  contributions?: Array<{
    id: string;
    amount: string;
    contributionDate: string;
    note: string;
  }>;
}

export interface HealthDailyLogRecord {
  id?: string;
  logDate: string;
  steps: number;
  waterMl: number;
  weightKg: string | null;
  notes?: string;
}

export interface NutritionLogRecord {
  id: string;
  logDate: string;
  mealType: string;
  foodName: string;
  calories: number;
  proteinG: string;
  carbsG: string;
  fatsG: string;
  createdAt: string;
}

export interface WorkoutSessionRecord {
  id: string;
  workoutName: string;
  workoutDate: string;
  durationMinutes: number;
  caloriesBurned: number;
  notes: string;
  exercises: Array<{
    id: string;
    exerciseName: string;
    sets: number;
    reps: number;
    weightKg: string;
  }>;
}

export interface SleepLogRecord {
  id: string;
  logDate: string;
  sleepStart: string;
  wakeTime: string;
  durationMinutes: number;
  quality: string;
}

export interface HealthGoalRecord {
  id: string;
  title: string;
  goalType: string;
  targetValue: string;
  unit: string;
  period: string;
  startDate: string;
  endDate: string | null;
}

export type StepSource = 'health_connect' | 'apple_health' | 'manual';

export type HealthIntegrationStatus =
  | 'disconnected'
  | 'connected'
  | 'permission_revoked'
  | 'unavailable'
  | 'error';

export type HealthPermissionState =
  | 'unknown'
  | 'granted'
  | 'denied'
  | 'revoked'
  | 'history_restricted';

export interface HealthIntegrationRecord {
  id: string;
  provider: string;
  status: HealthIntegrationStatus;
  permissionState: HealthPermissionState;
  grantedScopes: string[];
  historyDaysAllowed: number;
  externalReference: string | null;
  lastSyncedAt: string | null;
  lastAttemptAt: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
}

export interface StepRecordItem {
  id: string;
  recordDate: string;
  steps: number;
  distanceMeters: number;
  estimatedCalories: number;
  source: StepSource;
  sourceAppPackage: string | null;
  externalRecordId: string | null;
  isEstimatedMetrics: boolean;
  recordedAt: string;
  updatedAt: string;
}

export interface StepSyncLogRecord {
  id: string;
  provider: string;
  status: 'success' | 'partial' | 'permission_revoked' | 'error';
  triggerType: 'manual' | 'auto' | 'background';
  dateFrom: string | null;
  dateTo: string | null;
  recordsReceived: number;
  recordsInserted: number;
  recordsUpdated: number;
  recordsSkipped: number;
  errorCode: string | null;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string;
}

export interface StepDayPoint {
  date: string;
  label: string;
  steps: number;
  distanceKm: number;
  estimatedCalories: number;
  source: StepSource | null;
  sourceAppPackage: string | null;
  goalMet: boolean;
}

export interface StepSummaryResponse {
  range: 'week' | 'month';
  stepGoal: number;
  today: {
    date: string;
    steps: number;
    distanceKm: number;
    estimatedCalories: number;
    progressPct: number;
    source: StepSource | null;
    sourceAppPackage: string | null;
    isEstimatedMetrics: boolean;
  };
  totals: {
    totalSteps: number;
    avgSteps: number;
    totalDistanceKm: number;
    totalEstimatedCalories: number;
    daysGoalMet: number;
    daysWithData: number;
  };
  points: StepDayPoint[];
  records: StepRecordItem[];
  primaryIntegration: HealthIntegrationRecord | null;
  syncLogs: StepSyncLogRecord[];
}

export interface CourseRecord {
  id: string;
  name: string;
  subject: string;
  description: string;
  startDate: string | null;
  targetDate: string | null;
  progress: number;
  status: 'active' | 'completed' | 'paused';
  color: string;
}

export interface StudySessionRecord {
  id: string;
  courseId: string | null;
  courseName?: string | null;
  title: string;
  startAt: string;
  endAt: string;
  description: string;
  status: 'scheduled' | 'completed' | 'missed';
}

export interface PomodoroSessionRecord {
  id: string;
  courseId: string | null;
  courseName?: string | null;
  sessionType: 'focus' | 'short_break' | 'long_break';
  durationSeconds: number;
  completed: boolean;
  startedAt: string;
  completedAt: string | null;
}

export interface StudyMaterialRecord {
  id: string;
  courseId: string | null;
  courseName?: string | null;
  title: string;
  materialType: 'text' | 'pdf' | 'document';
  textContent: string;
  fileId: string | null;
  fileName?: string | null;
  mimeType?: string | null;
  sizeBytes?: number | null;
  createdAt: string;
}

export interface NotificationRecord {
  id: string;
  title: string;
  message: string;
  notificationType: string;
  relatedType: string | null;
  relatedId: string | null;
  isRead: boolean;
  scheduledAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
}

export interface NotificationPreferencesRecord {
  browserEnabled: boolean;
  taskEnabled: boolean;
  calendarEnabled: boolean;
  financeEnabled: boolean;
  healthEnabled: boolean;
  studyEnabled: boolean;
  goalEnabled: boolean;
}

export interface UploadedFileRecord {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  relatedType: string;
  relatedId: string | null;
  createdAt: string;
}

export interface PersonalGoalRecord {
  id: string;
  title: string;
  category: string;
  period: string;
  targetValue: string;
  currentValue: string;
  unit: string;
  dueDate: string | null;
  status: string;
}
