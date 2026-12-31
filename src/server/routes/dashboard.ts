import { Router } from 'express';
import { and, asc, desc, eq, gte, isNull, lte } from 'drizzle-orm';
import { z } from 'zod';
import fs from 'node:fs';
import { db } from '../../db/index.ts';
import {
  birthdays,
  calendarEvents,
  courses,
  dashboardWidgets,
  financeAccounts,
  financeCategories,
  financeTransactions,
  healthDailyLogs,
  notifications,
  nutritionLogs,
  personalGoals,
  pomodoroSessions,
  reminders,
  savingsGoals,
  sleepLogs,
  studySessions,
  tasks,
  uploadedFiles,
  users,
  userSettings,
  workoutSessions,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { ensureUserDefaults, seedDemoDataForUser } from '../../lib/bootstrap-user.ts';
import { isValidUuid, SESSION_COOKIE_NAME } from '../../lib/security.ts';
import { deleteStoredFile, safeResolveStorageKey, uploadMiddleware } from '../storage.ts';

const router = Router();
router.use(requireAuth);

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function offsetDateStr(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ==========================================
// DASHBOARD AGGREGATION & WIDGETS
// ==========================================
router.get('/dashboard', async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    await ensureUserDefaults(userId);
    const today = todayStr();
    const monthStart = `${today.slice(0, 7)}-01`;
    const weekStart = offsetDateStr(-6);
    const now = new Date();
    const weekAhead = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const [
      userTasks,
      upcomingEventsList,
      upcomingRemindersList,
      accountsList,
      monthTxList,
      todayHealthRows,
      todayNutritionRows,
      recentSleepRows,
      weeklyHealthRows,
      userCourses,
      recentPomodoros,
      goalsList,
      unreadNotifs,
      settingsRows,
      widgetsRows,
    ] = await Promise.all([
      db.select().from(tasks).where(and(eq(tasks.userId, userId), isNull(tasks.deletedAt))).orderBy(asc(tasks.dueDate)),
      db.select().from(calendarEvents).where(and(eq(calendarEvents.userId, userId), gte(calendarEvents.endAt, now), lte(calendarEvents.startAt, weekAhead))).orderBy(asc(calendarEvents.startAt)).limit(6),
      db.select().from(reminders).where(and(eq(reminders.userId, userId), eq(reminders.status, 'pending'))).orderBy(asc(reminders.scheduledAt)).limit(5),
      db.select().from(financeAccounts).where(and(eq(financeAccounts.userId, userId), eq(financeAccounts.isActive, true))),
      db.select().from(financeTransactions).where(and(eq(financeTransactions.userId, userId), gte(financeTransactions.transactionDate, monthStart))),
      db.select().from(healthDailyLogs).where(and(eq(healthDailyLogs.userId, userId), eq(healthDailyLogs.logDate, today))).limit(1),
      db.select().from(nutritionLogs).where(and(eq(nutritionLogs.userId, userId), eq(nutritionLogs.logDate, today))),
      db.select().from(sleepLogs).where(eq(sleepLogs.userId, userId)).orderBy(desc(sleepLogs.logDate)).limit(1),
      db.select().from(healthDailyLogs).where(and(eq(healthDailyLogs.userId, userId), gte(healthDailyLogs.logDate, weekStart))).orderBy(asc(healthDailyLogs.logDate)),
      db.select().from(courses).where(eq(courses.userId, userId)),
      db.select().from(pomodoroSessions).where(and(eq(pomodoroSessions.userId, userId), eq(pomodoroSessions.completed, true))).orderBy(desc(pomodoroSessions.startedAt)).limit(50),
      db.select().from(personalGoals).where(eq(personalGoals.userId, userId)).orderBy(desc(personalGoals.updatedAt)).limit(6),
      db.select({ id: notifications.id }).from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.isRead, false))),
      db.select().from(userSettings).where(eq(userSettings.userId, userId)).limit(1),
      db.select().from(dashboardWidgets).where(eq(dashboardWidgets.userId, userId)).orderBy(asc(dashboardWidgets.position)),
    ]);

    const todaysTasks = userTasks.filter((t) => t.dueDate === today && t.status !== 'completed');
    const overdueTasks = userTasks.filter((t) => t.dueDate && t.dueDate < today && t.status !== 'completed');
    const completedTasks = userTasks.filter((t) => t.status === 'completed');
    const completionRate = userTasks.length > 0 ? Math.round((completedTasks.length / userTasks.length) * 100) : 0;

    // Productivity last 7 days
    const productivityTrend = Array.from({ length: 7 }, (_, i) => {
      const dateKey = offsetDateStr(i - 6);
      const label = new Date(`${dateKey}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' });
      const completedOnDay = completedTasks.filter((t) => t.completedAt && t.completedAt.toISOString().slice(0, 10) === dateKey).length;
      const dueOnDay = userTasks.filter((t) => t.dueDate === dateKey).length;
      return { date: dateKey, day: label, completed: completedOnDay, due: dueOnDay };
    });

    // Finance overview (transfers excluded from income/expense!)
    const totalBalance = accountsList.reduce((acc, a) => acc + Number(a.currentBalance), 0);
    const monthlyIncome = monthTxList.filter((t) => t.type === 'income').reduce((acc, t) => acc + Number(t.amount), 0);
    const monthlyExpense = monthTxList.filter((t) => t.type === 'expense').reduce((acc, t) => acc + Number(t.amount), 0);

    // Health today
    const todayHealth = todayHealthRows[0];
    const todayCalories = todayNutritionRows.reduce((acc, n) => acc + n.calories, 0);
    const lastSleepMinutes = recentSleepRows[0]?.durationMinutes ?? 0;

    // Study progress
    const focusMinutesWeek = Math.round(
      recentPomodoros
        .filter((p) => p.sessionType === 'focus' && p.startedAt.toISOString().slice(0, 10) >= weekStart)
        .reduce((acc, p) => acc + p.durationSeconds, 0) / 60,
    );
    const avgCourseProgress = userCourses.length > 0
      ? Math.round(userCourses.reduce((acc, c) => acc + c.progress, 0) / userCourses.length)
      : 0;

    // Combined daily activity series
    const dailyActivity = Array.from({ length: 7 }, (_, i) => {
      const dateKey = offsetDateStr(i - 6);
      const label = new Date(`${dateKey}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' });
      const hl = weeklyHealthRows.find((h) => h.logDate === dateKey);
      const pCount = recentPomodoros.filter((p) => p.startedAt.toISOString().slice(0, 10) === dateKey && p.sessionType === 'focus').length;
      const tDone = completedTasks.filter((t) => t.completedAt && t.completedAt.toISOString().slice(0, 10) === dateKey).length;
      return {
        date: dateKey,
        day: label,
        steps: hl?.steps ?? 0,
        focusSessions: pCount,
        tasksDone: tDone,
      };
    });

    res.json({
      success: true,
      data: {
        widgets: widgetsRows,
        unreadNotificationCount: unreadNotifs.length,
        settings: settingsRows[0] ?? null,
        tasks: {
          total: userTasks.length,
          completedCount: completedTasks.length,
          pendingCount: userTasks.length - completedTasks.length,
          overdueCount: overdueTasks.length,
          completionRate,
          todaysTasks: [...overdueTasks, ...todaysTasks].slice(0, 6),
          recentCompleted: completedTasks.slice(0, 5),
          productivityTrend,
        },
        events: {
          upcoming: upcomingEventsList,
          reminders: upcomingRemindersList,
        },
        finance: {
          totalBalance,
          monthlyIncome,
          monthlyExpense,
          monthlySavings: monthlyIncome - monthlyExpense,
          accountCount: accountsList.length,
        },
        health: {
          steps: todayHealth?.steps ?? 0,
          waterMl: todayHealth?.waterMl ?? 0,
          weightKg: todayHealth?.weightKg ? Number(todayHealth.weightKg) : null,
          calories: todayCalories,
          sleepMinutes: lastSleepMinutes,
          stepGoal: settingsRows[0]?.stepGoal ?? 8000,
          waterGoalMl: settingsRows[0]?.waterGoalMl ?? 2500,
          sleepGoalMinutes: settingsRows[0]?.sleepGoalMinutes ?? 480,
          calorieGoal: settingsRows[0]?.calorieGoal ?? 2000,
        },
        study: {
          activeCoursesCount: userCourses.filter((c) => c.status === 'active').length,
          completedCoursesCount: userCourses.filter((c) => c.status === 'completed').length,
          avgCourseProgress,
          focusMinutesWeek,
          pomodoroCompletedCount: recentPomodoros.filter((p) => p.sessionType === 'focus').length,
          courses: userCourses.slice(0, 4),
        },
        goals: goalsList,
        dailyActivity,
      },
    });
  } catch (error) {
    console.error('Dashboard fetch error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to load dashboard data.' } });
  }
});

router.get('/dashboard/widgets', async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    await ensureUserDefaults(userId);
    const rows = await db
      .select()
      .from(dashboardWidgets)
      .where(eq(dashboardWidgets.userId, userId))
      .orderBy(asc(dashboardWidgets.position));
    res.json({ success: true, data: { widgets: rows } });
  } catch (error) {
    console.error('Get widgets error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to load dashboard widgets.' } });
  }
});

const widgetLayoutSchema = z.object({
  widgets: z.array(
    z.object({
      widgetType: z.string().min(1).max(60),
      position: z.number().int().min(0).max(50),
      size: z.enum(['small', 'medium', 'large']),
      isVisible: z.boolean(),
      configuration: z.record(z.string(), z.unknown()).optional(),
    }),
  ),
});

router.put('/dashboard/widgets', async (req: AuthRequest, res) => {
  try {
    const parsed = widgetLayoutSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid widget layout.' } });
      return;
    }

    const userId = req.authUser!.id;
    await db.transaction(async (tx) => {
      await tx.delete(dashboardWidgets).where(eq(dashboardWidgets.userId, userId));
      if (parsed.data.widgets.length > 0) {
        await tx.insert(dashboardWidgets).values(
          parsed.data.widgets.map((w, idx) => ({
            userId,
            widgetType: w.widgetType,
            position: idx,
            size: w.size,
            isVisible: w.isVisible,
            configuration: w.configuration ?? {},
            updatedAt: new Date(),
          })),
        );
      }
    });

    const updated = await db
      .select()
      .from(dashboardWidgets)
      .where(eq(dashboardWidgets.userId, userId))
      .orderBy(asc(dashboardWidgets.position));
    res.json({ success: true, data: { widgets: updated } });
  } catch (error) {
    console.error('Save widgets error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to save widget layout.' } });
  }
});

// ==========================================
// PROFILE
// ==========================================
router.get('/profile', async (req: AuthRequest, res) => {
  const user = req.authUser!;
  res.json({
    success: true,
    data: {
      profile: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        avatarUrl: user.avatarUrl,
        emailVerifiedAt: user.emailVerifiedAt ? user.emailVerifiedAt.toISOString() : null,
        isDemo: user.isDemo,
        createdAt: user.createdAt.toISOString(),
        hasPassword: user.hasPassword,
      },
    },
  });
});

router.patch('/profile', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        fullName: z.string().trim().min(2).max(120).optional(),
        avatarUrl: z.string().trim().max(500).nullable().optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid profile update.' } });
      return;
    }

    const updateValues: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (parsed.data.fullName !== undefined) updateValues.fullName = parsed.data.fullName;
    if (parsed.data.avatarUrl !== undefined) {
      const url = parsed.data.avatarUrl;
      if (url && !url.startsWith('/api/v1/files/') && !url.startsWith('https://') && !url.startsWith('http://')) {
        res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid avatar URL.' } });
        return;
      }
      updateValues.avatarUrl = url;
    }

    const [updated] = await db
      .update(users)
      .set(updateValues)
      .where(eq(users.id, req.authUser!.id))
      .returning();

    res.json({
      success: true,
      data: {
        profile: updated
          ? {
              id: updated.id,
              email: updated.email,
              fullName: updated.fullName,
              avatarUrl: updated.avatarUrl,
              emailVerifiedAt: updated.emailVerifiedAt?.toISOString() ?? null,
              isDemo: updated.isDemo,
              createdAt: updated.createdAt.toISOString(),
              hasPassword: Boolean(updated.passwordHash),
            }
          : null,
      },
    });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to update profile.' } });
  }
});

router.post('/profile/avatar', uploadMiddleware.single('avatar'), async (req: AuthRequest, res) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ success: false, error: { code: 'FILE_REQUIRED', message: 'Please select an image file.' } });
      return;
    }
    if (!file.mimetype.startsWith('image/')) {
      deleteStoredFile(file.filename);
      res.status(422).json({ success: false, error: { code: 'INVALID_TYPE', message: 'Avatar must be an image.' } });
      return;
    }

    const [savedFile] = await db
      .insert(uploadedFiles)
      .values({
        userId: req.authUser!.id,
        originalName: file.originalname,
        storageKey: file.filename,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        relatedType: 'avatar',
        relatedId: req.authUser!.id,
      })
      .returning();

    const avatarUrl = `/api/v1/files/${savedFile!.id}/download`;
    await db
      .update(users)
      .set({ avatarUrl, updatedAt: new Date() })
      .where(eq(users.id, req.authUser!.id));

    res.status(201).json({ success: true, data: { avatarUrl, file: savedFile } });
  } catch (error) {
    console.error('Avatar upload error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to upload avatar.' } });
  }
});

router.delete('/profile', async (req: AuthRequest, res) => {
  try {
    if (req.authUser!.isDemo) {
      res.status(403).json({
        success: false,
        error: { code: 'DEMO_RESTRICTED', message: 'The shared demo account cannot be deleted.' },
      });
      return;
    }
    const files = await db
      .select({ storageKey: uploadedFiles.storageKey })
      .from(uploadedFiles)
      .where(eq(uploadedFiles.userId, req.authUser!.id));
    for (const f of files) {
      deleteStoredFile(f.storageKey);
    }
    await db.delete(users).where(eq(users.id, req.authUser!.id));
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
      path: '/',
    });
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete profile error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete account.' } });
  }
});

// ==========================================
// SETTINGS (Theme, Timezone, Goals, Privacy)
// ==========================================
router.get('/settings', async (req: AuthRequest, res) => {
  try {
    await ensureUserDefaults(req.authUser!.id);
    const [row] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, req.authUser!.id))
      .limit(1);
    res.json({ success: true, data: { settings: row } });
  } catch (error) {
    console.error('Get settings error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to load settings.' } });
  }
});

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const settingsPatchSchema = z.object({
  themeMode: z.enum(['light', 'dark', 'system', 'custom']).optional(),
  themePreset: z.string().min(1).max(40).optional(),
  primaryColor: hexColor.optional(),
  secondaryColor: hexColor.optional(),
  accentColor: hexColor.optional(),
  backgroundColor: hexColor.optional(),
  cardColor: hexColor.optional(),
  textColor: hexColor.optional(),
  sidebarColor: hexColor.optional(),
  buttonColor: hexColor.optional(),
  borderColor: hexColor.optional(),
  glassmorphismEnabled: z.boolean().optional(),
  timezone: z.string().min(2).max(80).optional(),
  currency: z.string().min(3).max(5).optional(),
  pomodoroFocusMin: z.number().int().min(5).max(120).optional(),
  pomodoroShortBreakMin: z.number().int().min(1).max(30).optional(),
  pomodoroLongBreakMin: z.number().int().min(5).max(60).optional(),
  stepGoal: z.number().int().min(500).max(100000).optional(),
  waterGoalMl: z.number().int().min(250).max(10000).optional(),
  sleepGoalMinutes: z.number().int().min(180).max(900).optional(),
  calorieGoal: z.number().int().min(800).max(10000).optional(),
  targetWeightKg: z.union([z.number().min(20).max(400), z.string(), z.null()]).optional(),
  privacyMode: z.boolean().optional(),
});

router.patch('/settings', async (req: AuthRequest, res) => {
  try {
    const parsed = settingsPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Invalid settings.' } });
      return;
    }

    await ensureUserDefaults(req.authUser!.id);
    const { targetWeightKg, ...rest } = parsed.data;
    const updateData: Partial<typeof userSettings.$inferInsert> = {
      ...rest,
      updatedAt: new Date(),
    };
    if (targetWeightKg !== undefined) {
      updateData.targetWeightKg = targetWeightKg === null || targetWeightKg === '' ? null : String(targetWeightKg);
    }

    const [updated] = await db
      .update(userSettings)
      .set(updateData)
      .where(eq(userSettings.userId, req.authUser!.id))
      .returning();

    res.json({ success: true, data: { settings: updated } });
  } catch (error) {
    console.error('Update settings error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to save settings.' } });
  }
});

// Load optional sample data for current user (explicit action from Settings)
router.post('/settings/load-sample-data', async (req: AuthRequest, res) => {
  try {
    await seedDemoDataForUser(req.authUser!.id);
    res.json({ success: true, data: { loaded: true } });
  } catch (error) {
    console.error('Load sample data error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to load sample data.' } });
  }
});

// Export all user data as JSON backup
router.get('/settings/export', async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const [uTasks, uEvents, uBirthdays, uAccounts, uTx, uSavings, uCourses, uGoals] = await Promise.all([
      db.select().from(tasks).where(and(eq(tasks.userId, userId), isNull(tasks.deletedAt))),
      db.select().from(calendarEvents).where(eq(calendarEvents.userId, userId)),
      db.select().from(birthdays).where(eq(birthdays.userId, userId)),
      db.select().from(financeAccounts).where(eq(financeAccounts.userId, userId)),
      db.select().from(financeTransactions).where(eq(financeTransactions.userId, userId)),
      db.select().from(savingsGoals).where(eq(savingsGoals.userId, userId)),
      db.select().from(courses).where(eq(courses.userId, userId)),
      db.select().from(personalGoals).where(eq(personalGoals.userId, userId)),
    ]);
    res.setHeader('Content-Disposition', 'attachment; filename="life-hub-export.json"');
    res.json({
      exportedAt: new Date().toISOString(),
      tasks: uTasks,
      calendarEvents: uEvents,
      birthdays: uBirthdays,
      financeAccounts: uAccounts,
      financeTransactions: uTx,
      savingsGoals: uSavings,
      courses: uCourses,
      personalGoals: uGoals,
    });
  } catch (error) {
    console.error('Export data error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to export data.' } });
  }
});

// ==========================================
// PERSONAL GOALS
// ==========================================
router.get('/goals', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(personalGoals)
      .where(eq(personalGoals.userId, req.authUser!.id))
      .orderBy(desc(personalGoals.updatedAt));
    res.json({ success: true, data: { goals: rows } });
  } catch (error) {
    console.error('Get goals error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to load goals.' } });
  }
});

router.post('/goals', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        title: z.string().trim().min(1).max(160),
        category: z.string().min(1).max(40).default('personal'),
        period: z.enum(['weekly', 'monthly', 'quarterly', 'yearly']).default('weekly'),
        targetValue: z.coerce.number().positive(),
        currentValue: z.coerce.number().min(0).default(0),
        unit: z.string().min(1).max(20).default('%'),
        dueDate: z.string().nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid goal data.' } });
      return;
    }
    const status = parsed.data.currentValue >= parsed.data.targetValue ? 'completed' : 'active';
    const [created] = await db
      .insert(personalGoals)
      .values({
        userId: req.authUser!.id,
        title: parsed.data.title,
        category: parsed.data.category,
        period: parsed.data.period,
        targetValue: String(parsed.data.targetValue),
        currentValue: String(parsed.data.currentValue),
        unit: parsed.data.unit,
        dueDate: parsed.data.dueDate || null,
        status,
      })
      .returning();
    res.status(201).json({ success: true, data: { goal: created } });
  } catch (error) {
    console.error('Create goal error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to create goal.' } });
  }
});

router.patch('/goals/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid goal ID.' } });
      return;
    }
    const parsed = z
      .object({
        title: z.string().trim().min(1).max(160).optional(),
        currentValue: z.coerce.number().min(0).optional(),
        targetValue: z.coerce.number().positive().optional(),
        status: z.enum(['active', 'completed']).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid update.' } });
      return;
    }
    const [existing] = await db
      .select()
      .from(personalGoals)
      .where(and(eq(personalGoals.id, id), eq(personalGoals.userId, req.authUser!.id)));
    if (!existing) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Goal not found.' } });
      return;
    }
    const nextCurrent = parsed.data.currentValue ?? Number(existing.currentValue);
    const nextTarget = parsed.data.targetValue ?? Number(existing.targetValue);
    const nextStatus = parsed.data.status ?? (nextCurrent >= nextTarget ? 'completed' : 'active');
    const [updated] = await db
      .update(personalGoals)
      .set({
        title: parsed.data.title ?? existing.title,
        currentValue: String(nextCurrent),
        targetValue: String(nextTarget),
        status: nextStatus,
        updatedAt: new Date(),
      })
      .where(and(eq(personalGoals.id, id), eq(personalGoals.userId, req.authUser!.id)))
      .returning();
    res.json({ success: true, data: { goal: updated } });
  } catch (error) {
    console.error('Update goal error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to update goal.' } });
  }
});

router.delete('/goals/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid goal ID.' } });
      return;
    }
    const [deleted] = await db
      .delete(personalGoals)
      .where(and(eq(personalGoals.id, id), eq(personalGoals.userId, req.authUser!.id)))
      .returning({ id: personalGoals.id });
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Goal not found.' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete goal error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete goal.' } });
  }
});

// ==========================================
// FILES (Private per-user file storage)
// ==========================================
router.get('/files', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select({
        id: uploadedFiles.id,
        originalName: uploadedFiles.originalName,
        mimeType: uploadedFiles.mimeType,
        sizeBytes: uploadedFiles.sizeBytes,
        relatedType: uploadedFiles.relatedType,
        relatedId: uploadedFiles.relatedId,
        createdAt: uploadedFiles.createdAt,
      })
      .from(uploadedFiles)
      .where(eq(uploadedFiles.userId, req.authUser!.id))
      .orderBy(desc(uploadedFiles.createdAt));
    res.json({ success: true, data: { files: rows } });
  } catch (error) {
    console.error('List files error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to load files.' } });
  }
});

router.post('/files/upload', uploadMiddleware.single('file'), async (req: AuthRequest, res) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ success: false, error: { code: 'FILE_REQUIRED', message: 'Please choose a file to upload.' } });
      return;
    }
    const relatedType = typeof req.body?.relatedType === 'string' ? req.body.relatedType.slice(0, 30) : 'general';
    const relatedId = typeof req.body?.relatedId === 'string' && isValidUuid(req.body.relatedId) ? req.body.relatedId : null;

    const [created] = await db
      .insert(uploadedFiles)
      .values({
        userId: req.authUser!.id,
        originalName: file.originalname.slice(0, 200),
        storageKey: file.filename,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        relatedType,
        relatedId,
      })
      .returning();

    res.status(201).json({
      success: true,
      data: {
        file: {
          id: created!.id,
          originalName: created!.originalName,
          mimeType: created!.mimeType,
          sizeBytes: created!.sizeBytes,
          relatedType: created!.relatedType,
          relatedId: created!.relatedId,
          createdAt: created!.createdAt,
        },
      },
    });
  } catch (error) {
    console.error('File upload error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to upload file.' } });
  }
});

router.get('/files/:id/download', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid file ID.' } });
      return;
    }
    const [file] = await db
      .select()
      .from(uploadedFiles)
      .where(and(eq(uploadedFiles.id, id), eq(uploadedFiles.userId, req.authUser!.id)))
      .limit(1);

    if (!file) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'File not found.' } });
      return;
    }
    const filePath = safeResolveStorageKey(file.storageKey);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'File binary unavailable.' } });
      return;
    }
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `${file.mimeType.startsWith('image/') || file.mimeType === 'application/pdf' ? 'inline' : 'attachment'}; filename="${encodeURIComponent(file.originalName)}"`,
    );
    res.sendFile(filePath);
  } catch (error) {
    console.error('Download file error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to serve file.' } });
  }
});

router.delete('/files/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid file ID.' } });
      return;
    }
    const [file] = await db
      .select()
      .from(uploadedFiles)
      .where(and(eq(uploadedFiles.id, id), eq(uploadedFiles.userId, req.authUser!.id)))
      .limit(1);
    if (!file) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'File not found.' } });
      return;
    }
    deleteStoredFile(file.storageKey);
    await db
      .delete(uploadedFiles)
      .where(and(eq(uploadedFiles.id, id), eq(uploadedFiles.userId, req.authUser!.id)));
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete file error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete file.' } });
  }
});

// ==========================================
// CENTRAL ANALYTICS
// ==========================================
router.get('/analytics', async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const days = Math.min(90, Math.max(7, Number(req.query.days) || 30));
    const startDate = offsetDateStr(-(days - 1));

    const [
      allTasks,
      allTx,
      finCats,
      healthRows,
      sleepRows,
      workoutRows,
      allCourses,
      pomodoroRows,
      studyRows,
    ] = await Promise.all([
      db.select().from(tasks).where(and(eq(tasks.userId, userId), isNull(tasks.deletedAt))),
      db.select().from(financeTransactions).where(and(eq(financeTransactions.userId, userId), gte(financeTransactions.transactionDate, startDate))),
      db.select().from(financeCategories).where(eq(financeCategories.userId, userId)),
      db.select().from(healthDailyLogs).where(and(eq(healthDailyLogs.userId, userId), gte(healthDailyLogs.logDate, startDate))).orderBy(asc(healthDailyLogs.logDate)),
      db.select().from(sleepLogs).where(and(eq(sleepLogs.userId, userId), gte(sleepLogs.logDate, startDate))).orderBy(asc(sleepLogs.logDate)),
      db.select().from(workoutSessions).where(and(eq(workoutSessions.userId, userId), gte(workoutSessions.workoutDate, startDate))).orderBy(asc(workoutSessions.workoutDate)),
      db.select().from(courses).where(eq(courses.userId, userId)),
      db.select().from(pomodoroSessions).where(and(eq(pomodoroSessions.userId, userId), eq(pomodoroSessions.completed, true))),
      db.select().from(studySessions).where(eq(studySessions.userId, userId)),
    ]);

    const completedTasks = allTasks.filter((t) => t.status === 'completed');
    const pendingTasks = allTasks.filter((t) => t.status !== 'completed');
    const completionRate = allTasks.length > 0 ? Math.round((completedTasks.length / allTasks.length) * 100) : 0;

    // Last N buckets for productivity & finance trend
    const dailyProductivity = Array.from({ length: Math.min(days, 14) }, (_, idx) => {
      const len = Math.min(days, 14);
      const dateKey = offsetDateStr(idx - (len - 1));
      const label = new Date(`${dateKey}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      const created = allTasks.filter((t) => t.createdAt.toISOString().slice(0, 10) === dateKey).length;
      const done = completedTasks.filter((t) => t.completedAt && t.completedAt.toISOString().slice(0, 10) === dateKey).length;
      return { date: dateKey, label, created, completed: done };
    });

    const totalIncome = allTx.filter((t) => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0);
    const totalExpense = allTx.filter((t) => t.type === 'expense').reduce((s, t) => s + Number(t.amount), 0);

    const catSpendMap = new Map<string, { name: string; color: string; value: number }>();
    for (const tx of allTx) {
      if (tx.type !== 'expense') continue;
      const cat = finCats.find((c) => c.id === tx.categoryId);
      const key = cat?.name ?? 'Uncategorized';
      const existing = catSpendMap.get(key) ?? { name: key, color: cat?.color ?? '#64748b', value: 0 };
      existing.value += Number(tx.amount);
      catSpendMap.set(key, existing);
    }

    const totalStudyMinutes = Math.round(
      pomodoroRows
        .filter((p) => p.sessionType === 'focus' && p.startedAt.toISOString().slice(0, 10) >= startDate)
        .reduce((s, p) => s + p.durationSeconds, 0) / 60,
    );

    const avgSteps = healthRows.length > 0 ? Math.round(healthRows.reduce((s, h) => s + h.steps, 0) / healthRows.length) : 0;
    const avgWater = healthRows.length > 0 ? Math.round(healthRows.reduce((s, h) => s + h.waterMl, 0) / healthRows.length) : 0;
    const avgSleepHours = sleepRows.length > 0
      ? Number(((sleepRows.reduce((s, sl) => s + sl.durationMinutes, 0) / sleepRows.length) / 60).toFixed(1))
      : 0;

    res.json({
      success: true,
      data: {
        rangeDays: days,
        productivity: {
          totalTasks: allTasks.length,
          completedCount: completedTasks.length,
          pendingCount: pendingTasks.length,
          completionRate,
          daily: dailyProductivity,
        },
        finance: {
          totalIncome,
          totalExpense,
          netSavings: totalIncome - totalExpense,
          categoryBreakdown: Array.from(catSpendMap.values()).sort((a, b) => b.value - a.value),
        },
        health: {
          avgSteps,
          avgWaterMl: avgWater,
          avgSleepHours,
          totalWorkouts: workoutRows.length,
          totalWorkoutMinutes: workoutRows.reduce((s, w) => s + w.durationMinutes, 0),
          dailySteps: healthRows.map((h) => ({ date: h.logDate.slice(5), steps: h.steps, waterMl: h.waterMl, weightKg: h.weightKg ? Number(h.weightKg) : null })),
          sleepTrend: sleepRows.map((sl) => ({ date: sl.logDate.slice(5), hours: Number((sl.durationMinutes / 60).toFixed(1)) })),
        },
        study: {
          totalStudyHours: Number((totalStudyMinutes / 60).toFixed(1)),
          pomodoroCount: pomodoroRows.filter((p) => p.sessionType === 'focus' && p.startedAt.toISOString().slice(0, 10) >= startDate).length,
          scheduledSessions: studyRows.length,
          courses: allCourses.map((c) => ({ name: c.name, progress: c.progress, status: c.status, color: c.color })),
        },
      },
    });
  } catch (error) {
    console.error('Analytics error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to load analytics.' } });
  }
});

export default router;
