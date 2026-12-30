import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// ==========================================
// 1. AUTHENTICATION & USERS
// ==========================================
export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    firebaseUid: text('firebase_uid').unique(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    passwordHash: text('password_hash'),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    avatarUrl: text('avatar_url'),
    isDemo: boolean('is_demo').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_users_email').on(t.email)],
);

export const userSessions = pgTable(
  'user_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    userAgent: text('user_agent').default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_user_sessions_user').on(t.userId)],
);

export const verificationTokens = pgTable(
  'verification_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_verification_tokens_user').on(t.userId)],
);

export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_password_reset_tokens_user').on(t.userId)],
);

// ==========================================
// 2. USER SETTINGS & DASHBOARD WIDGETS
// ==========================================
export const userSettings = pgTable('user_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  themeMode: text('theme_mode').default('light').notNull(), // light | dark | system | custom
  themePreset: text('theme_preset').default('ocean').notNull(),
  primaryColor: text('primary_color').default('#0ea5e9').notNull(),
  secondaryColor: text('secondary_color').default('#10b981').notNull(),
  accentColor: text('accent_color').default('#8b5cf6').notNull(),
  backgroundColor: text('background_color').default('#f1f6fb').notNull(),
  cardColor: text('card_color').default('#ffffff').notNull(),
  textColor: text('text_color').default('#0f172a').notNull(),
  sidebarColor: text('sidebar_color').default('#ffffff').notNull(),
  buttonColor: text('button_color').default('#0284c7').notNull(),
  borderColor: text('border_color').default('#e2e8f0').notNull(),
  glassmorphismEnabled: boolean('glassmorphism_enabled').default(true).notNull(),
  timezone: text('timezone').default('Asia/Kolkata').notNull(),
  currency: text('currency').default('INR').notNull(),
  pomodoroFocusMin: integer('pomodoro_focus_min').default(25).notNull(),
  pomodoroShortBreakMin: integer('pomodoro_short_break_min').default(5).notNull(),
  pomodoroLongBreakMin: integer('pomodoro_long_break_min').default(15).notNull(),
  stepGoal: integer('step_goal').default(8000).notNull(),
  waterGoalMl: integer('water_goal_ml').default(2500).notNull(),
  sleepGoalMinutes: integer('sleep_goal_minutes').default(480).notNull(),
  calorieGoal: integer('calorie_goal').default(2000).notNull(),
  targetWeightKg: numeric('target_weight_kg', { precision: 6, scale: 2 }),
  privacyMode: boolean('privacy_mode').default(false).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const dashboardWidgets = pgTable(
  'dashboard_widgets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    widgetType: text('widget_type').notNull(),
    position: integer('position').notNull().default(0),
    size: text('size').notNull().default('medium'), // small | medium | large
    isVisible: boolean('is_visible').default(true).notNull(),
    configuration: jsonb('configuration').$type<Record<string, unknown>>().default({}).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_dashboard_widgets_user').on(t.userId)],
);

// ==========================================
// 3. TASKS
// ==========================================
export const taskCategories = pgTable(
  'task_categories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    color: text('color').default('#0ea5e9').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_task_categories_user').on(t.userId)],
);

export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    categoryId: uuid('category_id').references(() => taskCategories.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    description: text('description').default('').notNull(),
    priority: text('priority').default('medium').notNull(), // low | medium | high
    status: text('status').default('todo').notNull(), // todo | in_progress | completed
    startDate: text('start_date'), // YYYY-MM-DD
    dueDate: text('due_date'), // YYYY-MM-DD
    repeatRule: text('repeat_rule').default('none').notNull(), // none | daily | weekly | monthly | custom
    reminderAt: timestamp('reminder_at', { withTimezone: true }),
    position: integer('position').default(0).notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('idx_tasks_user_status').on(t.userId, t.status),
    index('idx_tasks_user_due').on(t.userId, t.dueDate),
  ],
);

export const taskSubtasks = pgTable(
  'task_subtasks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    taskId: uuid('task_id')
      .references(() => tasks.id, { onDelete: 'cascade' })
      .notNull(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    isCompleted: boolean('is_completed').default(false).notNull(),
    position: integer('position').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_task_subtasks_task').on(t.taskId)],
);

export const taskActivity = pgTable(
  'task_activity',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    taskId: uuid('task_id')
      .references(() => tasks.id, { onDelete: 'cascade' })
      .notNull(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    action: text('action').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_task_activity_task').on(t.taskId)],
);

// ==========================================
// 4. CALENDAR, BIRTHDAYS & REMINDERS
// ==========================================
export const calendarEvents = pgTable(
  'calendar_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    description: text('description').default('').notNull(),
    eventType: text('event_type').default('event').notNull(), // event | meeting | personal | work | health | study
    startAt: timestamp('start_at', { withTimezone: true }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true }).notNull(),
    allDay: boolean('all_day').default(false).notNull(),
    color: text('color').default('#0ea5e9').notNull(),
    recurrenceRule: text('recurrence_rule').default('none').notNull(), // none | daily | weekly | monthly | yearly
    location: text('location').default('').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_calendar_events_user_start').on(t.userId, t.startAt)],
);

export const birthdays = pgTable(
  'birthdays',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    date: text('date').notNull(), // YYYY-MM-DD (calendar date, timezone-safe)
    reminderEnabled: boolean('reminder_enabled').default(true).notNull(),
    notes: text('notes').default('').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_birthdays_user').on(t.userId)],
);

export const reminders = pgTable(
  'reminders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    description: text('description').default('').notNull(),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
    relatedType: text('related_type').default('general').notNull(),
    relatedId: uuid('related_id'),
    status: text('status').default('pending').notNull(), // pending | completed | dismissed
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_reminders_user_scheduled').on(t.userId, t.scheduledAt)],
);

// ==========================================
// 5. FINANCE MANAGEMENT (numeric decimal-safe)
// ==========================================
export const financeAccounts = pgTable(
  'finance_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    accountType: text('account_type').default('bank').notNull(), // cash | bank | savings | wallet | custom
    currency: text('currency').default('INR').notNull(),
    openingBalance: numeric('opening_balance', { precision: 14, scale: 2 }).default('0.00').notNull(),
    currentBalance: numeric('current_balance', { precision: 14, scale: 2 }).default('0.00').notNull(),
    color: text('color').default('#0ea5e9').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_finance_accounts_user').on(t.userId)],
);

export const financeCategories = pgTable(
  'finance_categories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    categoryType: text('category_type').default('expense').notNull(), // income | expense
    color: text('color').default('#10b981').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_finance_categories_user').on(t.userId)],
);

export const financeTransactions = pgTable(
  'finance_transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    accountId: uuid('account_id')
      .references(() => financeAccounts.id, { onDelete: 'cascade' })
      .notNull(),
    categoryId: uuid('category_id').references(() => financeCategories.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    type: text('type').notNull(), // income | expense | transfer
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    description: text('description').default('').notNull(),
    transactionDate: text('transaction_date').notNull(), // YYYY-MM-DD
    transferGroupId: uuid('transfer_group_id'),
    transferDirection: text('transfer_direction'), // in | out
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_finance_tx_user_date').on(t.userId, t.transactionDate),
    index('idx_finance_tx_account').on(t.accountId),
  ],
);

export const budgets = pgTable(
  'budgets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    categoryId: uuid('category_id').references(() => financeCategories.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    budgetType: text('budget_type').default('monthly').notNull(), // weekly | monthly
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_budgets_user').on(t.userId)],
);

export const savingsGoals = pgTable(
  'savings_goals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    targetAmount: numeric('target_amount', { precision: 14, scale: 2 }).notNull(),
    currentAmount: numeric('current_amount', { precision: 14, scale: 2 }).default('0.00').notNull(),
    targetDate: text('target_date'),
    status: text('status').default('active').notNull(), // active | completed
    color: text('color').default('#8b5cf6').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_savings_goals_user').on(t.userId)],
);

export const savingsContributions = pgTable(
  'savings_contributions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    goalId: uuid('goal_id')
      .references(() => savingsGoals.id, { onDelete: 'cascade' })
      .notNull(),
    accountId: uuid('account_id').references(() => financeAccounts.id, {
      onDelete: 'set null',
    }),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    contributionDate: text('contribution_date').notNull(),
    note: text('note').default('').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_savings_contrib_goal').on(t.goalId)],
);

// ==========================================
// 6. HEALTH & FITNESS
// ==========================================
export const healthDailyLogs = pgTable(
  'health_daily_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    logDate: text('log_date').notNull(), // YYYY-MM-DD
    steps: integer('steps').default(0).notNull(),
    waterMl: integer('water_ml').default(0).notNull(),
    weightKg: numeric('weight_kg', { precision: 6, scale: 2 }),
    notes: text('notes').default('').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('uq_health_daily_user_date').on(t.userId, t.logDate)],
);

export const nutritionLogs = pgTable(
  'nutrition_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    logDate: text('log_date').notNull(),
    mealType: text('meal_type').default('lunch').notNull(), // breakfast | lunch | dinner | snack
    foodName: text('food_name').notNull(),
    calories: integer('calories').default(0).notNull(),
    proteinG: numeric('protein_g', { precision: 6, scale: 2 }).default('0.00').notNull(),
    carbsG: numeric('carbs_g', { precision: 6, scale: 2 }).default('0.00').notNull(),
    fatsG: numeric('fats_g', { precision: 6, scale: 2 }).default('0.00').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_nutrition_user_date').on(t.userId, t.logDate)],
);

export const workoutSessions = pgTable(
  'workout_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workoutName: text('workout_name').notNull(),
    workoutDate: text('workout_date').notNull(),
    durationMinutes: integer('duration_minutes').default(30).notNull(),
    caloriesBurned: integer('calories_burned').default(0).notNull(),
    notes: text('notes').default('').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_workouts_user_date').on(t.userId, t.workoutDate)],
);

export const workoutExercises = pgTable(
  'workout_exercises',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    workoutSessionId: uuid('workout_session_id')
      .references(() => workoutSessions.id, { onDelete: 'cascade' })
      .notNull(),
    exerciseName: text('exercise_name').notNull(),
    sets: integer('sets').default(3).notNull(),
    reps: integer('reps').default(10).notNull(),
    weightKg: numeric('weight_kg', { precision: 6, scale: 2 }).default('0.00').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_workout_exercises_session').on(t.workoutSessionId)],
);

export const sleepLogs = pgTable(
  'sleep_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    logDate: text('log_date').notNull(),
    sleepStart: timestamp('sleep_start', { withTimezone: true }).notNull(),
    wakeTime: timestamp('wake_time', { withTimezone: true }).notNull(),
    durationMinutes: integer('duration_minutes').notNull(),
    quality: text('quality').default('good').notNull(), // poor | fair | good | excellent
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_sleep_user_date').on(t.userId, t.logDate)],
);

export const healthGoals = pgTable(
  'health_goals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    goalType: text('goal_type').notNull(), // steps | water | sleep | calories | workout | weight
    targetValue: numeric('target_value', { precision: 10, scale: 2 }).notNull(),
    unit: text('unit').notNull(),
    period: text('period').default('daily').notNull(), // daily | weekly | monthly
    startDate: text('start_date').notNull(),
    endDate: text('end_date'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_health_goals_user').on(t.userId)],
);

export const healthIntegrations = pgTable(
  'health_integrations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    provider: text('provider').notNull(), // health_connect | apple_health | garmin | fitbit
    status: text('status').default('disconnected').notNull(), // disconnected | connected | permission_revoked | unavailable | error
    permissionState: text('permission_state').default('unknown').notNull(), // unknown | granted | denied | revoked | history_restricted
    grantedScopes: jsonb('granted_scopes').$type<string[]>().default([]).notNull(),
    historyDaysAllowed: integer('history_days_allowed').default(30).notNull(),
    externalReference: text('external_reference'),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
    lastErrorCode: text('last_error_code'),
    lastErrorMessage: text('last_error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('uq_health_integrations_user_provider').on(t.userId, t.provider)],
);

export const stepRecords = pgTable(
  'step_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    recordDate: text('record_date').notNull(), // YYYY-MM-DD (local user calendar day)
    steps: integer('steps').default(0).notNull(),
    distanceMeters: integer('distance_meters').default(0).notNull(),
    estimatedCalories: integer('estimated_calories').default(0).notNull(),
    source: text('source').notNull(), // health_connect | apple_health | manual
    sourceAppPackage: text('source_app_package'),
    externalRecordId: text('external_record_id'),
    isEstimatedMetrics: boolean('is_estimated_metrics').default(true).notNull(),
    syncBatchId: uuid('sync_batch_id'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('uq_step_records_user_date_source').on(t.userId, t.recordDate, t.source),
    index('idx_step_records_user_date').on(t.userId, t.recordDate),
  ],
);

export const stepSyncLogs = pgTable(
  'step_sync_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    provider: text('provider').notNull(), // health_connect | apple_health
    status: text('status').notNull(), // success | partial | permission_revoked | error
    triggerType: text('trigger_type').default('manual').notNull(), // manual | auto | background
    dateFrom: text('date_from'),
    dateTo: text('date_to'),
    recordsReceived: integer('records_received').default(0).notNull(),
    recordsInserted: integer('records_inserted').default(0).notNull(),
    recordsUpdated: integer('records_updated').default(0).notNull(),
    recordsSkipped: integer('records_skipped').default(0).notNull(),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_step_sync_logs_user_started').on(t.userId, t.startedAt)],
);


// ==========================================
// 7. STUDY MANAGEMENT
// ==========================================
export const courses = pgTable(
  'courses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    subject: text('subject').default('General').notNull(),
    description: text('description').default('').notNull(),
    startDate: text('start_date'),
    targetDate: text('target_date'),
    progress: integer('progress').default(0).notNull(),
    status: text('status').default('active').notNull(), // active | completed | paused
    color: text('color').default('#0ea5e9').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_courses_user').on(t.userId)],
);

export const studySessions = pgTable(
  'study_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    courseId: uuid('course_id').references(() => courses.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    startAt: timestamp('start_at', { withTimezone: true }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true }).notNull(),
    description: text('description').default('').notNull(),
    status: text('status').default('scheduled').notNull(), // scheduled | completed | missed
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_study_sessions_user_start').on(t.userId, t.startAt)],
);

export const pomodoroSessions = pgTable(
  'pomodoro_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    courseId: uuid('course_id').references(() => courses.id, {
      onDelete: 'set null',
    }),
    sessionType: text('session_type').default('focus').notNull(), // focus | short_break | long_break
    durationSeconds: integer('duration_seconds').notNull(),
    completed: boolean('completed').default(true).notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [index('idx_pomodoro_user_started').on(t.userId, t.startedAt)],
);

export const studyMaterials = pgTable(
  'study_materials',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    courseId: uuid('course_id').references(() => courses.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    materialType: text('material_type').default('text').notNull(), // text | pdf | document
    textContent: text('text_content').default('').notNull(),
    fileId: uuid('file_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_study_materials_user').on(t.userId)],
);

// ==========================================
// 8. NOTIFICATIONS & PUSH
// ==========================================
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    notificationType: text('notification_type').default('general').notNull(), // task | calendar | finance | health | study | goal | general
    relatedType: text('related_type'),
    relatedId: uuid('related_id'),
    isRead: boolean('is_read').default(false).notNull(),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_notifications_user_read').on(t.userId, t.isRead)],
);

export const notificationPreferences = pgTable('notification_preferences', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  browserEnabled: boolean('browser_enabled').default(false).notNull(),
  taskEnabled: boolean('task_enabled').default(true).notNull(),
  calendarEnabled: boolean('calendar_enabled').default(true).notNull(),
  financeEnabled: boolean('finance_enabled').default(true).notNull(),
  healthEnabled: boolean('health_enabled').default(true).notNull(),
  studyEnabled: boolean('study_enabled').default(true).notNull(),
  goalEnabled: boolean('goal_enabled').default(true).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    endpoint: text('endpoint').notNull(),
    encryptedSubscriptionData: text('encrypted_subscription_data').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_push_subs_user').on(t.userId)],
);

// ==========================================
// 9. FILES (Metadata only; binaries in storage dir / object storage)
// ==========================================
export const uploadedFiles = pgTable(
  'uploaded_files',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    originalName: text('original_name').notNull(),
    storageKey: text('storage_key').notNull().unique(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    relatedType: text('related_type').default('general').notNull(), // avatar | task | study | general
    relatedId: uuid('related_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_uploaded_files_user').on(t.userId)],
);

// ==========================================
// 10. PERSONAL GOALS (More Apps -> Goals & Weekly Goals widget)
// ==========================================
export const personalGoals = pgTable(
  'personal_goals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    category: text('category').default('personal').notNull(),
    period: text('period').default('weekly').notNull(), // weekly | monthly | quarterly | yearly
    targetValue: numeric('target_value', { precision: 10, scale: 2 }).default('100.00').notNull(),
    currentValue: numeric('current_value', { precision: 10, scale: 2 }).default('0.00').notNull(),
    unit: text('unit').default('%').notNull(),
    dueDate: text('due_date'),
    status: text('status').default('active').notNull(), // active | completed
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_personal_goals_user').on(t.userId)],
);
