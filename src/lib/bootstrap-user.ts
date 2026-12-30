import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  birthdays,
  budgets,
  calendarEvents,
  courses,
  dashboardWidgets,
  financeAccounts,
  financeCategories,
  financeTransactions,
  healthDailyLogs,
  healthGoals,
  healthIntegrations,
  notificationPreferences,
  notifications,
  nutritionLogs,
  personalGoals,
  pomodoroSessions,
  reminders,
  savingsContributions,
  savingsGoals,
  sleepLogs,
  studyMaterials,
  studySessions,
  taskActivity,
  taskCategories,
  taskSubtasks,
  tasks,
  userSettings,
  workoutExercises,
  workoutSessions,
} from '../db/schema.ts';

function isoDaysOffset(days: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + days);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function dateAt(daysOffset: number, hour: number, minute = 0): Date {
  const dt = new Date();
  dt.setDate(dt.getDate() + daysOffset);
  dt.setHours(hour, minute, 0, 0);
  return dt;
}

export const DEFAULT_WIDGETS: Array<{
  widgetType: string;
  position: number;
  size: 'small' | 'medium' | 'large';
}> = [
  { widgetType: 'todays_tasks', position: 0, size: 'medium' },
  { widgetType: 'finance_overview', position: 1, size: 'medium' },
  { widgetType: 'completed_tasks', position: 2, size: 'small' },
  { widgetType: 'health_overview', position: 3, size: 'medium' },
  { widgetType: 'upcoming_events', position: 4, size: 'medium' },
  { widgetType: 'study_progress', position: 5, size: 'medium' },
  { widgetType: 'weekly_goals', position: 6, size: 'small' },
  { widgetType: 'productivity_overview', position: 7, size: 'large' },
  { widgetType: 'daily_activity', position: 8, size: 'large' },
];

export async function ensureUserDefaults(userId: string) {
  await db
    .insert(userSettings)
    .values({ userId })
    .onConflictDoNothing({ target: userSettings.userId });

  await db
    .insert(notificationPreferences)
    .values({ userId })
    .onConflictDoNothing({ target: notificationPreferences.userId });

  const existingWidgets = await db
    .select({ id: dashboardWidgets.id })
    .from(dashboardWidgets)
    .where(eq(dashboardWidgets.userId, userId));

  if (existingWidgets.length === 0) {
    await db.insert(dashboardWidgets).values(
      DEFAULT_WIDGETS.map((w) => ({
        userId,
        widgetType: w.widgetType,
        position: w.position,
        size: w.size,
        isVisible: true,
        configuration: {},
      })),
    );
  }

  const existingTaskCats = await db
    .select({ id: taskCategories.id })
    .from(taskCategories)
    .where(eq(taskCategories.userId, userId));

  if (existingTaskCats.length === 0) {
    await db.insert(taskCategories).values([
      { userId, name: 'Work', color: '#0ea5e9' },
      { userId, name: 'Personal', color: '#8b5cf6' },
      { userId, name: 'Health', color: '#10b981' },
      { userId, name: 'Study', color: '#f59e0b' },
    ]);
  }

  const existingFinCats = await db
    .select({ id: financeCategories.id })
    .from(financeCategories)
    .where(eq(financeCategories.userId, userId));

  if (existingFinCats.length === 0) {
    await db.insert(financeCategories).values([
      { userId, name: 'Salary', categoryType: 'income', color: '#10b981' },
      { userId, name: 'Freelance', categoryType: 'income', color: '#0ea5e9' },
      { userId, name: 'Groceries', categoryType: 'expense', color: '#f59e0b' },
      { userId, name: 'Rent & Bills', categoryType: 'expense', color: '#8b5cf6' },
      { userId, name: 'Dining', categoryType: 'expense', color: '#ec4899' },
      { userId, name: 'Transport', categoryType: 'expense', color: '#06b6d4' },
      { userId, name: 'Health & Fitness', categoryType: 'expense', color: '#14b8a6' },
      { userId, name: 'Education', categoryType: 'expense', color: '#6366f1' },
    ]);
  }

  const providers = ['apple_health', 'health_connect', 'garmin', 'fitbit'];
  for (const provider of providers) {
    await db
      .insert(healthIntegrations)
      .values({ userId, provider, status: 'disconnected' })
      .onConflictDoNothing();
  }
}

export async function seedDemoDataForUser(userId: string) {
  await ensureUserDefaults(userId);

  const existingTasks = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(eq(tasks.userId, userId));
  if (existingTasks.length > 0) return; // Already seeded

  const tCats = await db
    .select()
    .from(taskCategories)
    .where(eq(taskCategories.userId, userId));
  const fCats = await db
    .select()
    .from(financeCategories)
    .where(eq(financeCategories.userId, userId));

  const catId = (name: string) => tCats.find((c) => c.name === name)?.id ?? null;
  const fCatId = (name: string) => fCats.find((c) => c.name === name)?.id ?? null;

  // Tasks
  const [task1, task2, task3] = await db
    .insert(tasks)
    .values([
      {
        userId,
        categoryId: catId('Work'),
        title: 'Finalize quarterly roadmap slides',
        description: 'Summarize milestone targets, resource plan, and risk mitigations before Friday review.',
        priority: 'high',
        status: 'in_progress',
        startDate: isoDaysOffset(-1),
        dueDate: isoDaysOffset(0),
        repeatRule: 'none',
        position: 0,
      },
      {
        userId,
        categoryId: catId('Health'),
        title: 'Evening 5 km brisk walk',
        description: 'Maintain steady pace around the lake loop.',
        priority: 'medium',
        status: 'todo',
        startDate: isoDaysOffset(0),
        dueDate: isoDaysOffset(0),
        repeatRule: 'daily',
        position: 1,
      },
      {
        userId,
        categoryId: catId('Study'),
        title: 'Review SQL indexing chapter',
        description: 'Focus on composite B-tree indexes and query execution plans.',
        priority: 'medium',
        status: 'todo',
        startDate: isoDaysOffset(0),
        dueDate: isoDaysOffset(2),
        repeatRule: 'none',
        position: 2,
      },
      {
        userId,
        categoryId: catId('Personal'),
        title: 'Pay electricity & broadband bills',
        description: 'Settle utility invoices before the due date.',
        priority: 'high',
        status: 'completed',
        startDate: isoDaysOffset(-2),
        dueDate: isoDaysOffset(-1),
        repeatRule: 'monthly',
        completedAt: dateAt(-1, 18, 20),
        position: 3,
      },
      {
        userId,
        categoryId: catId('Work'),
        title: 'Clear inbox & reply to client feedback',
        description: 'Address design polish notes and schedule handoff call.',
        priority: 'low',
        status: 'completed',
        startDate: isoDaysOffset(-1),
        dueDate: isoDaysOffset(0),
        repeatRule: 'none',
        completedAt: dateAt(0, 10, 15),
        position: 4,
      },
    ])
    .returning();

  if (task1) {
    await db.insert(taskSubtasks).values([
      { taskId: task1.id, userId, title: 'Update revenue & retention metrics', isCompleted: true, position: 0 },
      { taskId: task1.id, userId, title: 'Add mobile launch timeline', isCompleted: true, position: 1 },
      { taskId: task1.id, userId, title: 'Proofread executive summary slide', isCompleted: false, position: 2 },
    ]);
    await db.insert(taskActivity).values([
      { taskId: task1.id, userId, action: 'created', metadata: { title: task1.title } },
      { taskId: task1.id, userId, action: 'status_changed', metadata: { from: 'todo', to: 'in_progress' } },
    ]);
  }
  if (task2) {
    await db.insert(taskActivity).values({ taskId: task2.id, userId, action: 'created', metadata: { title: task2.title } });
  }
  if (task3) {
    await db.insert(taskActivity).values({ taskId: task3.id, userId, action: 'created', metadata: { title: task3.title } });
  }

  // Calendar events, birthdays & reminders
  await db.insert(calendarEvents).values([
    {
      userId,
      title: 'Product Design Sync',
      description: 'Weekly walkthrough of upcoming interface updates.',
      eventType: 'work',
      startAt: dateAt(0, 11, 0),
      endAt: dateAt(0, 12, 0),
      allDay: false,
      color: '#0ea5e9',
      recurrenceRule: 'weekly',
      location: 'Video Call',
    },
    {
      userId,
      title: 'Strength Training Session',
      description: 'Upper body focus at neighborhood gym.',
      eventType: 'health',
      startAt: dateAt(1, 7, 30),
      endAt: dateAt(1, 8, 45),
      allDay: false,
      color: '#10b981',
      recurrenceRule: 'weekly',
      location: 'Fitness Studio',
    },
    {
      userId,
      title: 'Family Dinner',
      description: 'Dinner catch-up with everyone.',
      eventType: 'personal',
      startAt: dateAt(2, 20, 0),
      endAt: dateAt(2, 22, 0),
      allDay: false,
      color: '#8b5cf6',
      recurrenceRule: 'none',
      location: 'Home',
    },
    {
      userId,
      title: 'PostgreSQL Study Group',
      description: 'Practice transactions and window functions.',
      eventType: 'study',
      startAt: dateAt(3, 18, 30),
      endAt: dateAt(3, 20, 0),
      allDay: false,
      color: '#f59e0b',
      recurrenceRule: 'weekly',
      location: 'Library Room B',
    },
  ]);

  await db.insert(birthdays).values([
    { userId, name: 'Aarav Sharma', date: isoDaysOffset(5), reminderEnabled: true, notes: 'Plan coffee gift card' },
    { userId, name: 'Priya Nair', date: isoDaysOffset(14), reminderEnabled: true, notes: 'Order bouquet' },
  ]);

  await db.insert(reminders).values([
    {
      userId,
      title: 'Submit tax investment proofs',
      description: 'Upload ELSS and health insurance receipts.',
      scheduledAt: dateAt(2, 10, 0),
      relatedType: 'finance',
      status: 'pending',
    },
    {
      userId,
      title: 'Refill water bottle & stretch',
      description: 'Take a 5-minute ergonomic break.',
      scheduledAt: dateAt(0, 15, 30),
      relatedType: 'health',
      status: 'pending',
    },
  ]);

  // Finance Accounts (INR)
  const [bankAcct, savingsAcct, walletAcct] = await db
    .insert(financeAccounts)
    .values([
      { userId, name: 'HDFC Primary Account', accountType: 'bank', currency: 'INR', openingBalance: '42000.00', currentBalance: '96850.00', color: '#0ea5e9' },
      { userId, name: 'SBI High-Yield Savings', accountType: 'savings', currency: 'INR', openingBalance: '125000.00', currentBalance: '140000.00', color: '#10b981' },
      { userId, name: 'UPI Digital Wallet', accountType: 'wallet', currency: 'INR', openingBalance: '3500.00', currentBalance: '2450.00', color: '#8b5cf6' },
    ])
    .returning();

  if (bankAcct && savingsAcct && walletAcct) {
    const transferGroup = crypto.randomUUID();
    await db.insert(financeTransactions).values([
      {
        userId,
        accountId: bankAcct.id,
        categoryId: fCatId('Salary'),
        title: 'Monthly Salary Credit',
        type: 'income',
        amount: '82000.00',
        description: 'Sample demo salary record',
        transactionDate: isoDaysOffset(-12),
      },
      {
        userId,
        accountId: bankAcct.id,
        categoryId: fCatId('Freelance'),
        title: 'UI Audit Consulting',
        type: 'income',
        amount: '15000.00',
        description: 'Sample freelance invoice',
        transactionDate: isoDaysOffset(-5),
      },
      {
        userId,
        accountId: bankAcct.id,
        categoryId: fCatId('Rent & Bills'),
        title: 'Apartment Rent & Utilities',
        type: 'expense',
        amount: '18500.00',
        description: 'Monthly rent transfer',
        transactionDate: isoDaysOffset(-10),
      },
      {
        userId,
        accountId: bankAcct.id,
        categoryId: fCatId('Groceries'),
        title: 'Weekly Fresh Produce & Pantry',
        type: 'expense',
        amount: '4250.00',
        description: 'Supermarket groceries',
        transactionDate: isoDaysOffset(-6),
      },
      {
        userId,
        accountId: bankAcct.id,
        categoryId: fCatId('Education'),
        title: 'System Design Course',
        type: 'expense',
        amount: '2999.00',
        description: 'Online video course',
        transactionDate: isoDaysOffset(-4),
      },
      {
        userId,
        accountId: walletAcct.id,
        categoryId: fCatId('Dining'),
        title: 'Weekend Cafe & Lunch',
        type: 'expense',
        amount: '1050.00',
        description: 'Coffee and brunch',
        transactionDate: isoDaysOffset(-2),
      },
      {
        userId,
        accountId: bankAcct.id,
        categoryId: fCatId('Transport'),
        title: 'Metro Pass Recharge',
        type: 'expense',
        amount: '1401.00',
        description: 'Monthly transit recharge',
        transactionDate: isoDaysOffset(-1),
      },
      {
        userId,
        accountId: bankAcct.id,
        categoryId: null,
        title: 'Transfer to Savings',
        type: 'transfer',
        amount: '15000.00',
        description: 'Internal savings transfer',
        transactionDate: isoDaysOffset(-3),
        transferGroupId: transferGroup,
        transferDirection: 'out',
      },
      {
        userId,
        accountId: savingsAcct.id,
        categoryId: null,
        title: 'Transfer from Primary',
        type: 'transfer',
        amount: '15000.00',
        description: 'Internal savings transfer',
        transactionDate: isoDaysOffset(-3),
        transferGroupId: transferGroup,
        transferDirection: 'in',
      },
    ]);

    // Budgets
    const monthStart = `${isoDaysOffset(0).slice(0, 7)}-01`;
    const nextMonth = new Date();
    nextMonth.setMonth(nextMonth.getMonth() + 1, 0);
    const monthEnd = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, '0')}-${String(nextMonth.getDate()).padStart(2, '0')}`;

    await db.insert(budgets).values([
      { userId, categoryId: fCatId('Groceries'), title: 'Monthly Groceries', budgetType: 'monthly', amount: '10000.00', startDate: monthStart, endDate: monthEnd },
      { userId, categoryId: fCatId('Dining'), title: 'Dining Out', budgetType: 'monthly', amount: '4500.00', startDate: monthStart, endDate: monthEnd },
      { userId, categoryId: fCatId('Transport'), title: 'Commute & Fuel', budgetType: 'monthly', amount: '3500.00', startDate: monthStart, endDate: monthEnd },
    ]);

    // Savings goals
    const [goal1] = await db
      .insert(savingsGoals)
      .values([
        { userId, title: 'Emergency Reserve (6 Months)', targetAmount: '300000.00', currentAmount: '140000.00', targetDate: isoDaysOffset(240), status: 'active', color: '#10b981' },
        { userId, title: 'New Laptop Upgrade', targetAmount: '120000.00', currentAmount: '45000.00', targetDate: isoDaysOffset(120), status: 'active', color: '#8b5cf6' },
      ])
      .returning();

    if (goal1) {
      await db.insert(savingsContributions).values({
        userId,
        goalId: goal1.id,
        accountId: savingsAcct.id,
        amount: '15000.00',
        contributionDate: isoDaysOffset(-3),
        note: 'Monthly automated deposit',
      });
    }
  }

  // Health daily logs (last 7 days)
  const stepSeries = [6840, 8120, 7450, 9210, 6100, 8590, 6420];
  const waterSeries = [2100, 2400, 2250, 2700, 1900, 2500, 1750];
  const weightSeries = ['72.40', '72.30', '72.20', '72.00', '72.10', '71.90', '71.80'];
  for (let i = 0; i < 7; i++) {
    const offset = i - 6;
    await db
      .insert(healthDailyLogs)
      .values({
        userId,
        logDate: isoDaysOffset(offset),
        steps: stepSeries[i] ?? 0,
        waterMl: waterSeries[i] ?? 0,
        weightKg: weightSeries[i] ?? null,
      })
      .onConflictDoNothing();
  }

  await db.insert(nutritionLogs).values([
    { userId, logDate: isoDaysOffset(0), mealType: 'breakfast', foodName: 'Masala Oats & Boiled Eggs', calories: 420, proteinG: '22.00', carbsG: '48.00', fatsG: '14.00' },
    { userId, logDate: isoDaysOffset(0), mealType: 'lunch', foodName: 'Dal Tadka, Paneer & Brown Rice', calories: 640, proteinG: '28.00', carbsG: '72.00', fatsG: '22.00' },
    { userId, logDate: isoDaysOffset(0), mealType: 'snack', foodName: 'Greek Yogurt & Almonds', calories: 210, proteinG: '14.00', carbsG: '12.00', fatsG: '11.00' },
  ]);

  const [ws] = await db
    .insert(workoutSessions)
    .values([
      { userId, workoutName: 'Push & Core Circuit', workoutDate: isoDaysOffset(-1), durationMinutes: 48, caloriesBurned: 340, notes: 'Focused on controlled tempo.' },
      { userId, workoutName: 'Morning Mobility Run', workoutDate: isoDaysOffset(-3), durationMinutes: 32, caloriesBurned: 290, notes: 'Easy Zone 2 pace.' },
    ])
    .returning();

  if (ws) {
    await db.insert(workoutExercises).values([
      { userId, workoutSessionId: ws.id, exerciseName: 'Dumbbell Bench Press', sets: 4, reps: 10, weightKg: '22.50' },
      { userId, workoutSessionId: ws.id, exerciseName: 'Overhead Press', sets: 3, reps: 10, weightKg: '15.00' },
      { userId, workoutSessionId: ws.id, exerciseName: 'Plank Hold', sets: 3, reps: 1, weightKg: '0.00' },
    ]);
  }

  for (let i = 0; i < 5; i++) {
    const off = i - 4;
    const sleepStart = dateAt(off - 1, 23, 15 + (i % 3) * 10);
    const wakeTime = dateAt(off, 6, 45 + (i % 2) * 15);
    const dur = Math.round((wakeTime.getTime() - sleepStart.getTime()) / 60000);
    await db.insert(sleepLogs).values({
      userId,
      logDate: isoDaysOffset(off),
      sleepStart,
      wakeTime,
      durationMinutes: dur,
      quality: i % 2 === 0 ? 'good' : 'excellent',
    });
  }

  await db.insert(healthGoals).values([
    { userId, title: 'Hit 8,000 daily steps', goalType: 'steps', targetValue: '8000', unit: 'steps', period: 'daily', startDate: isoDaysOffset(-7) },
    { userId, title: 'Drink 2.5L water daily', goalType: 'water', targetValue: '2500', unit: 'ml', period: 'daily', startDate: isoDaysOffset(-7) },
    { userId, title: 'Complete 4 workouts weekly', goalType: 'workout', targetValue: '4', unit: 'sessions', period: 'weekly', startDate: isoDaysOffset(-7) },
  ]);

  // Study
  const [c1, c2] = await db
    .insert(courses)
    .values([
      { userId, name: 'PostgreSQL & Database Architecture', subject: 'Computer Science', description: 'Normalization, indexing, transactions, and query optimization.', startDate: isoDaysOffset(-20), targetDate: isoDaysOffset(25), progress: 68, status: 'active', color: '#0ea5e9' },
      { userId, name: 'Applied Product Design Systems', subject: 'Design', description: 'Typography scales, accessible contrast, and component tokens.', startDate: isoDaysOffset(-14), targetDate: isoDaysOffset(30), progress: 42, status: 'active', color: '#8b5cf6' },
      { userId, name: 'Personal Investing Fundamentals', subject: 'Finance', description: 'Index funds, asset allocation, and risk management.', startDate: isoDaysOffset(-40), targetDate: isoDaysOffset(-2), progress: 100, status: 'completed', color: '#10b981' },
    ])
    .returning();

  if (c1 && c2) {
    await db.insert(studySessions).values([
      { userId, courseId: c1.id, title: 'B-Tree & Composite Indexes Deep Dive', startAt: dateAt(0, 19, 0), endAt: dateAt(0, 20, 30), description: 'Benchmark SELECT queries with EXPLAIN ANALYZE.', status: 'scheduled' },
      { userId, courseId: c2.id, title: 'Color Token Contrast Audit', startAt: dateAt(2, 17, 30), endAt: dateAt(2, 18, 30), description: 'Test light and dark palettes for WCAG AA.', status: 'scheduled' },
    ]);
    await db.insert(pomodoroSessions).values([
      { userId, courseId: c1.id, sessionType: 'focus', durationSeconds: 1500, completed: true, startedAt: dateAt(-1, 19, 0), completedAt: dateAt(-1, 19, 25) },
      { userId, courseId: c1.id, sessionType: 'focus', durationSeconds: 1500, completed: true, startedAt: dateAt(-1, 19, 30), completedAt: dateAt(-1, 19, 55) },
      { userId, courseId: c2.id, sessionType: 'focus', durationSeconds: 1500, completed: true, startedAt: dateAt(0, 9, 0), completedAt: dateAt(0, 9, 25) },
    ]);
    await db.insert(studyMaterials).values([
      { userId, courseId: c1.id, title: 'Index Selection Cheat Sheet', materialType: 'text', textContent: 'Use composite indexes with equality columns first, followed by range columns. Avoid indexing low-cardinality booleans in isolation.' },
      { userId, courseId: c2.id, title: 'WCAG AA Contrast Reference', materialType: 'text', textContent: 'Normal body text requires at least 4.5:1 contrast ratio; large headings and UI icons require 3:1 contrast against their surface.' },
    ]);
  }

  // Personal goals
  await db.insert(personalGoals).values([
    { userId, title: 'Finish 4 Pomodoro sessions today', category: 'study', period: 'weekly', targetValue: '20', currentValue: '12', unit: 'sessions', dueDate: isoDaysOffset(4), status: 'active' },
    { userId, title: 'Read 120 pages this week', category: 'personal', period: 'weekly', targetValue: '120', currentValue: '75', unit: 'pages', dueDate: isoDaysOffset(5), status: 'active' },
    { userId, title: 'Save ₹15,000 this month', category: 'finance', period: 'monthly', targetValue: '15000', currentValue: '15000', unit: '₹', dueDate: isoDaysOffset(15), status: 'completed' },
  ]);

  // Welcome notification
  await db.insert(notifications).values([
    {
      userId,
      title: 'Demo Workspace Ready',
      message: 'This account contains clearly labeled sample records so you can explore every Life Hub module safely.',
      notificationType: 'general',
      isRead: false,
      deliveredAt: new Date(),
    },
    {
      userId,
      title: 'Upcoming Sync: Product Design Sync',
      message: 'Scheduled for today at 11:00 AM.',
      notificationType: 'calendar',
      isRead: false,
      deliveredAt: new Date(),
    },
  ]);
}
