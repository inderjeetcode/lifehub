import { Router } from 'express';
import { and, asc, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  courses,
  healthDailyLogs,
  healthGoals,
  healthIntegrations,
  nutritionLogs,
  pomodoroSessions,
  sleepLogs,
  stepRecords,
  stepSyncLogs,
  studyMaterials,
  studySessions,
  uploadedFiles,
  userSettings,
  workoutExercises,
  workoutSessions,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { ensureUserDefaults } from '../../lib/bootstrap-user.ts';
import { isValidUuid } from '../../lib/security.ts';
import {
  ALLOWED_READ_STEP_PERMISSIONS,
  estimateStepMetrics,
  STEP_SOURCE_PRIORITY,
} from '../../lib/health-providers/index.ts';
import type { StepSource } from '../../shared/types.ts';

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

function sourceRank(source: string): number {
  const idx = STEP_SOURCE_PRIORITY.indexOf(source as StepSource);
  return idx === -1 ? 99 : idx;
}

function pickAuthoritativeStepRecord<T extends { source: string; steps: number }>(
  recordsForDate: T[],
): T | null {
  if (recordsForDate.length === 0) return null;
  return [...recordsForDate].sort((a, b) => sourceRank(a.source) - sourceRank(b.source))[0] ?? null;
}

function formatDayLabel(dateStr: string, range: 'week' | 'month'): string {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr.slice(5);
  if (range === 'week') {
    return d.toLocaleDateString('en-IN', { weekday: 'short' });
  }
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

async function buildStepSummary(userId: string, range: 'week' | 'month') {
  const days = range === 'month' ? 30 : 7;
  const today = todayStr();
  const startDate = offsetDateStr(-(days - 1));

  const [settingsRows, records, dailyFallbackRows, integrations, syncLogRows] = await Promise.all([
    db.select().from(userSettings).where(eq(userSettings.userId, userId)).limit(1),
    db
      .select()
      .from(stepRecords)
      .where(
        and(
          eq(stepRecords.userId, userId),
          gte(stepRecords.recordDate, startDate),
          lte(stepRecords.recordDate, today),
        ),
      )
      .orderBy(desc(stepRecords.recordDate), asc(stepRecords.source)),
    db
      .select()
      .from(healthDailyLogs)
      .where(
        and(
          eq(healthDailyLogs.userId, userId),
          gte(healthDailyLogs.logDate, startDate),
          lte(healthDailyLogs.logDate, today),
        ),
      ),
    db.select().from(healthIntegrations).where(eq(healthIntegrations.userId, userId)),
    db
      .select()
      .from(stepSyncLogs)
      .where(eq(stepSyncLogs.userId, userId))
      .orderBy(desc(stepSyncLogs.startedAt))
      .limit(15),
  ]);

  const stepGoal = settingsRows[0]?.stepGoal ?? 8000;
  const recordsByDate = new Map<string, typeof records>();
  for (const rec of records) {
    const bucket = recordsByDate.get(rec.recordDate) ?? [];
    bucket.push(rec);
    recordsByDate.set(rec.recordDate, bucket);
  }
  const fallbackByDate = new Map(dailyFallbackRows.map((d) => [d.logDate, d]));

  const points = [];
  let totalSteps = 0;
  let totalDistanceMeters = 0;
  let totalCalories = 0;
  let daysGoalMet = 0;
  let daysWithData = 0;

  for (let i = days - 1; i >= 0; i--) {
    const dateKey = offsetDateStr(-i);
    const dayRecs = recordsByDate.get(dateKey) ?? [];
    const primary = pickAuthoritativeStepRecord(dayRecs);
    const fallback = fallbackByDate.get(dateKey);

    let steps = 0;
    let distanceMeters = 0;
    let estimatedCalories = 0;
    let source: StepSource | null = null;
    let sourceAppPackage: string | null = null;

    if (primary) {
      steps = primary.steps;
      distanceMeters = primary.distanceMeters;
      estimatedCalories = primary.estimatedCalories;
      source = primary.source as StepSource;
      sourceAppPackage = primary.sourceAppPackage ?? null;
    } else if (fallback && fallback.steps > 0) {
      const est = estimateStepMetrics(fallback.steps);
      steps = fallback.steps;
      distanceMeters = est.distanceMeters;
      estimatedCalories = est.estimatedCalories;
      source = 'manual';
    }

    if (steps > 0 || source !== null) {
      daysWithData += 1;
    }
    const goalMet = stepGoal > 0 && steps >= stepGoal;
    if (goalMet) daysGoalMet += 1;

    totalSteps += steps;
    totalDistanceMeters += distanceMeters;
    totalCalories += estimatedCalories;

    points.push({
      date: dateKey,
      label: formatDayLabel(dateKey, range),
      steps,
      distanceKm: Number((distanceMeters / 1000).toFixed(2)),
      estimatedCalories,
      source,
      sourceAppPackage,
      goalMet,
    });
  }

  const todayPoint = points[points.length - 1] ?? {
    date: today,
    label: formatDayLabel(today, range),
    steps: 0,
    distanceKm: 0,
    estimatedCalories: 0,
    source: null,
    sourceAppPackage: null,
    goalMet: false,
  };
  const todayPrimary = pickAuthoritativeStepRecord(recordsByDate.get(today) ?? []);

  const primaryIntegration =
    integrations.find((i) => i.provider === 'health_connect') ?? null;

  return {
    range,
    stepGoal,
    today: {
      date: today,
      steps: todayPoint.steps,
      distanceKm: todayPoint.distanceKm,
      estimatedCalories: todayPoint.estimatedCalories,
      progressPct: stepGoal > 0 ? Math.min(100, Math.round((todayPoint.steps / stepGoal) * 100)) : 0,
      source: todayPoint.source,
      sourceAppPackage: todayPoint.sourceAppPackage,
      isEstimatedMetrics: todayPrimary?.isEstimatedMetrics ?? true,
    },
    totals: {
      totalSteps,
      avgSteps: days > 0 ? Math.round(totalSteps / days) : 0,
      totalDistanceKm: Number((totalDistanceMeters / 1000).toFixed(2)),
      totalEstimatedCalories: totalCalories,
      daysGoalMet,
      daysWithData,
    },
    points,
    records,
    primaryIntegration,
    syncLogs: syncLogRows,
  };
}

// ==========================================
// HEALTH & FITNESS
// ==========================================
router.get('/health/overview', async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    await ensureUserDefaults(userId);
    const today = todayStr();
    const start30 = offsetDateStr(-29);

    const [dailyLogs, nutrition, workouts, exercises, sleep, goals, integrations, settingsRows, stepSummary] =
      await Promise.all([
        db.select().from(healthDailyLogs).where(and(eq(healthDailyLogs.userId, userId), gte(healthDailyLogs.logDate, start30))).orderBy(asc(healthDailyLogs.logDate)),
        db.select().from(nutritionLogs).where(eq(nutritionLogs.userId, userId)).orderBy(desc(nutritionLogs.logDate), desc(nutritionLogs.createdAt)).limit(100),
        db.select().from(workoutSessions).where(eq(workoutSessions.userId, userId)).orderBy(desc(workoutSessions.workoutDate), desc(workoutSessions.createdAt)).limit(50),
        db.select().from(workoutExercises).where(eq(workoutExercises.userId, userId)),
        db.select().from(sleepLogs).where(eq(sleepLogs.userId, userId)).orderBy(desc(sleepLogs.logDate)).limit(30),
        db.select().from(healthGoals).where(eq(healthGoals.userId, userId)).orderBy(desc(healthGoals.createdAt)),
        db.select().from(healthIntegrations).where(eq(healthIntegrations.userId, userId)),
        db.select().from(userSettings).where(eq(userSettings.userId, userId)).limit(1),
        buildStepSummary(userId, 'week'),
      ]);

    const todayLog = dailyLogs.find((d) => d.logDate === today) ?? {
      logDate: today,
      steps: 0,
      waterMl: 0,
      weightKg: null,
    };

    const todayNutrition = nutrition.filter((n) => n.logDate === today);
    const todayMacros = {
      calories: todayNutrition.reduce((s, n) => s + n.calories, 0),
      proteinG: Number(todayNutrition.reduce((s, n) => s + Number(n.proteinG), 0).toFixed(1)),
      carbsG: Number(todayNutrition.reduce((s, n) => s + Number(n.carbsG), 0).toFixed(1)),
      fatsG: Number(todayNutrition.reduce((s, n) => s + Number(n.fatsG), 0).toFixed(1)),
    };

    const enrichedWorkouts = workouts.map((w) => ({
      ...w,
      exercises: exercises.filter((ex) => ex.workoutSessionId === w.id),
    }));

    const latestWeight = [...dailyLogs].reverse().find((d) => d.weightKg !== null)?.weightKg ?? null;

    res.json({
      success: true,
      data: {
        today: {
          ...todayLog,
          steps: stepSummary.today.steps,
          stepSource: stepSummary.today.source,
          distanceKm: stepSummary.today.distanceKm,
          estimatedCalories: stepSummary.today.estimatedCalories,
          macros: todayMacros,
          latestWeightKg: latestWeight ? Number(latestWeight) : null,
        },
        goalsConfig: {
          stepGoal: settingsRows[0]?.stepGoal ?? 8000,
          waterGoalMl: settingsRows[0]?.waterGoalMl ?? 2500,
          sleepGoalMinutes: settingsRows[0]?.sleepGoalMinutes ?? 480,
          calorieGoal: settingsRows[0]?.calorieGoal ?? 2000,
          targetWeightKg: settingsRows[0]?.targetWeightKg ? Number(settingsRows[0].targetWeightKg) : null,
        },
        dailyHistory: dailyLogs,
        nutritionLogs: nutrition,
        workouts: enrichedWorkouts,
        sleepLogs: sleep,
        healthGoals: goals,
        integrations,
        stepSummary,
      },
    });
  } catch (error) {
    console.error('Health overview error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to load health overview.' } });
  }
});

router.get('/health/steps/summary', async (req: AuthRequest, res) => {
  try {
    await ensureUserDefaults(req.authUser!.id);
    const rangeParam = req.query.range === 'month' ? 'month' : 'week';
    const summary = await buildStepSummary(req.authUser!.id, rangeParam);
    res.json({ success: true, data: summary });
  } catch (error) {
    console.error('Step summary error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to load step summary.' } });
  }
});

router.patch('/health/steps/goal', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        stepGoal: z.coerce.number().int().min(500).max(100000),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Daily step goal must be between 500 and 100,000.' },
      });
      return;
    }
    const userId = req.authUser!.id;
    await ensureUserDefaults(userId);
    const [updated] = await db
      .update(userSettings)
      .set({ stepGoal: parsed.data.stepGoal, updatedAt: new Date() })
      .where(eq(userSettings.userId, userId))
      .returning({ stepGoal: userSettings.stepGoal });

    res.json({ success: true, data: { stepGoal: updated?.stepGoal ?? parsed.data.stepGoal } });
  } catch (error) {
    console.error('Update step goal error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to update step goal.' } });
  }
});

router.post('/health/steps/sync', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        provider: z.enum(['health_connect', 'apple_health']),
        triggerType: z.enum(['manual', 'auto', 'background']).default('manual'),
        requestedPermissions: z.array(z.string()).default([]),
        historyDaysAllowed: z.coerce.number().int().min(1).max(365).default(30),
        dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        records: z
          .array(
            z.object({
              recordDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
              steps: z.coerce.number().int().min(0).max(200000),
              distanceMeters: z.coerce.number().int().min(0).max(200000).optional(),
              estimatedCalories: z.coerce.number().int().min(0).max(20000).optional(),
              sourceAppPackage: z.string().max(160).nullable().optional(),
              externalRecordId: z.string().max(200).nullable().optional(),
            }),
          )
          .max(366),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(422).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Invalid step sync payload.' },
      });
      return;
    }

    const userId = req.authUser!.id;
    const { provider, triggerType, requestedPermissions, historyDaysAllowed, records } = parsed.data;
    await ensureUserDefaults(userId);

    // Strictly reject any permission scope beyond read-only steps
    const allowedScopes = new Set(ALLOWED_READ_STEP_PERMISSIONS[provider]);
    const disallowed = requestedPermissions.filter((scope) => !allowedScopes.has(scope));
    if (disallowed.length > 0) {
      res.status(422).json({
        success: false,
        error: {
          code: 'DISALLOWED_PERMISSION_SCOPE',
          message: 'Only read-step permissions are permitted for step synchronization.',
        },
      });
      return;
    }

    const tomorrow = offsetDateStr(1);
    const dedupedByDate = new Map<string, (typeof records)[number]>();
    let skippedInvalid = 0;
    for (const rec of records) {
      if (rec.recordDate > tomorrow) {
        skippedInvalid += 1;
        continue;
      }
      // If payload contains duplicate dates, keep the highest step bucket (idempotent merge)
      const prev = dedupedByDate.get(rec.recordDate);
      if (!prev || rec.steps >= prev.steps) {
        dedupedByDate.set(rec.recordDate, rec);
      } else {
        skippedInvalid += 1;
      }
    }

    const uniqueDates = Array.from(dedupedByDate.keys()).sort();
    const dateFrom = parsed.data.dateFrom ?? uniqueDates[0] ?? todayStr();
    const dateTo = parsed.data.dateTo ?? uniqueDates[uniqueDates.length - 1] ?? todayStr();
    const now = new Date();

    const result = await db.transaction(async (tx) => {
      const [syncLog] = await tx
        .insert(stepSyncLogs)
        .values({
          userId,
          provider,
          status: 'success',
          triggerType,
          dateFrom,
          dateTo,
          recordsReceived: records.length,
          recordsInserted: 0,
          recordsUpdated: 0,
          recordsSkipped: skippedInvalid,
          startedAt: now,
          completedAt: now,
        })
        .returning();

      let inserted = 0;
      let updated = 0;
      let skipped = skippedInvalid;

      if (uniqueDates.length > 0) {
        const existingRows = await tx
          .select()
          .from(stepRecords)
          .where(
            and(
              eq(stepRecords.userId, userId),
              eq(stepRecords.source, provider),
              inArray(stepRecords.recordDate, uniqueDates),
            ),
          );
        const existingMap = new Map(existingRows.map((r) => [r.recordDate, r]));

        for (const dateKey of uniqueDates) {
          const item = dedupedByDate.get(dateKey)!;
          const est = estimateStepMetrics(item.steps);
          const distanceMeters = item.distanceMeters ?? est.distanceMeters;
          const estimatedCalories = item.estimatedCalories ?? est.estimatedCalories;
          const isEstimatedMetrics =
            item.distanceMeters === undefined || item.estimatedCalories === undefined;
          const externalRecordId = item.externalRecordId ?? `${provider}:${dateKey}`;
          const prev = existingMap.get(dateKey);

          if (
            prev &&
            prev.steps === item.steps &&
            prev.distanceMeters === distanceMeters &&
            prev.estimatedCalories === estimatedCalories &&
            (prev.sourceAppPackage ?? null) === (item.sourceAppPackage ?? null)
          ) {
            skipped += 1;
            continue;
          }

          await tx
            .insert(stepRecords)
            .values({
              userId,
              recordDate: dateKey,
              steps: item.steps,
              distanceMeters,
              estimatedCalories,
              source: provider,
              sourceAppPackage: item.sourceAppPackage ?? null,
              externalRecordId,
              isEstimatedMetrics,
              syncBatchId: syncLog?.id ?? null,
              recordedAt: now,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: [stepRecords.userId, stepRecords.recordDate, stepRecords.source],
              set: {
                steps: item.steps,
                distanceMeters,
                estimatedCalories,
                sourceAppPackage: item.sourceAppPackage ?? null,
                externalRecordId,
                isEstimatedMetrics,
                syncBatchId: syncLog?.id ?? null,
                updatedAt: now,
              },
            });

          if (prev) updated += 1;
          else inserted += 1;
        }

        // Update authoritative health_daily_logs.steps per synced date based on provider priority
        const allForDates = await tx
          .select()
          .from(stepRecords)
          .where(and(eq(stepRecords.userId, userId), inArray(stepRecords.recordDate, uniqueDates)));

        for (const dateKey of uniqueDates) {
          const candidates = allForDates.filter((r) => r.recordDate === dateKey);
          const primary = pickAuthoritativeStepRecord(candidates);
          if (!primary) continue;
          await tx
            .insert(healthDailyLogs)
            .values({
              userId,
              logDate: dateKey,
              steps: primary.steps,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: [healthDailyLogs.userId, healthDailyLogs.logDate],
              set: { steps: primary.steps, updatedAt: now },
            });
        }
      }

      const finalScopes = ALLOWED_READ_STEP_PERMISSIONS[provider];
      const permissionState = historyDaysAllowed < 90 ? 'history_restricted' : 'granted';

      await tx
        .insert(healthIntegrations)
        .values({
          userId,
          provider,
          status: 'connected',
          permissionState,
          grantedScopes: finalScopes,
          historyDaysAllowed,
          lastSyncedAt: now,
          lastAttemptAt: now,
          lastErrorCode: null,
          lastErrorMessage: null,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [healthIntegrations.userId, healthIntegrations.provider],
          set: {
            status: 'connected',
            permissionState,
            grantedScopes: finalScopes,
            historyDaysAllowed,
            lastSyncedAt: now,
            lastAttemptAt: now,
            lastErrorCode: null,
            lastErrorMessage: null,
            updatedAt: now,
          },
        });

      const [updatedLog] = await tx
        .update(stepSyncLogs)
        .set({
          recordsInserted: inserted,
          recordsUpdated: updated,
          recordsSkipped: skipped,
          status: skippedInvalid > 0 ? 'partial' : 'success',
          completedAt: new Date(),
        })
        .where(eq(stepSyncLogs.id, syncLog!.id))
        .returning();

      return { inserted, updated, skipped, syncLog: updatedLog, lastSyncedAt: now.toISOString() };
    });

    res.json({ success: true, data: result });
  } catch (error) {
    console.error('Step sync error:', error);
    res.status(500).json({
      success: false,
      error: { code: 'SYNC_FAILED', message: 'Unable to synchronize step records.' },
    });
  }
});

router.post('/health/integrations/:provider/status', async (req: AuthRequest, res) => {
  try {
    const providerParam = z.enum(['health_connect', 'apple_health']).safeParse(req.params.provider);
    if (!providerParam.success) {
      res.status(400).json({ success: false, error: { code: 'INVALID_PROVIDER', message: 'Unsupported provider.' } });
      return;
    }
    const parsed = z
      .object({
        status: z.enum(['disconnected', 'connected', 'permission_revoked', 'unavailable', 'error']),
        permissionState: z
          .enum(['unknown', 'granted', 'denied', 'revoked', 'history_restricted'])
          .default('unknown'),
        errorCode: z.string().max(80).nullable().optional(),
        errorMessage: z.string().max(500).nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid status payload.' } });
      return;
    }

    const userId = req.authUser!.id;
    const provider = providerParam.data;
    const now = new Date();
    const isFailure =
      parsed.data.status === 'permission_revoked' || parsed.data.status === 'error';

    // Never overwrite lastSyncedAt on errors or revoked permissions
    const [integration] = await db
      .insert(healthIntegrations)
      .values({
        userId,
        provider,
        status: parsed.data.status,
        permissionState: parsed.data.permissionState,
        grantedScopes:
          parsed.data.permissionState === 'granted' ||
          parsed.data.permissionState === 'history_restricted'
            ? ALLOWED_READ_STEP_PERMISSIONS[provider]
            : [],
        lastAttemptAt: now,
        lastErrorCode: parsed.data.errorCode ?? null,
        lastErrorMessage: parsed.data.errorMessage ?? null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [healthIntegrations.userId, healthIntegrations.provider],
        set: {
          status: parsed.data.status,
          permissionState: parsed.data.permissionState,
          grantedScopes:
            parsed.data.permissionState === 'granted' ||
            parsed.data.permissionState === 'history_restricted'
              ? ALLOWED_READ_STEP_PERMISSIONS[provider]
              : [],
          lastAttemptAt: now,
          lastErrorCode: parsed.data.errorCode ?? null,
          lastErrorMessage: parsed.data.errorMessage ?? null,
          updatedAt: now,
        },
      })
      .returning();

    if (isFailure) {
      await db.insert(stepSyncLogs).values({
        userId,
        provider,
        status: parsed.data.status === 'permission_revoked' ? 'permission_revoked' : 'error',
        triggerType: 'manual',
        errorCode: parsed.data.errorCode ?? parsed.data.status.toUpperCase(),
        errorMessage: parsed.data.errorMessage ?? 'Step sync could not complete.',
        startedAt: now,
        completedAt: now,
      });
    }

    res.json({ success: true, data: { integration } });
  } catch (error) {
    console.error('Update integration status error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to update integration status.' } });
  }
});

router.post('/health/integrations/:provider/disconnect', async (req: AuthRequest, res) => {
  try {
    const providerParam = z.enum(['health_connect', 'apple_health']).safeParse(req.params.provider);
    if (!providerParam.success) {
      res.status(400).json({ success: false, error: { code: 'INVALID_PROVIDER', message: 'Unsupported provider.' } });
      return;
    }
    const purgeSyncedRecords = Boolean(req.body?.purgeSyncedRecords);
    const userId = req.authUser!.id;
    const provider = providerParam.data;
    const now = new Date();

    const integration = await db.transaction(async (tx) => {
      if (purgeSyncedRecords) {
        const deleted = await tx
          .delete(stepRecords)
          .where(and(eq(stepRecords.userId, userId), eq(stepRecords.source, provider)))
          .returning({ recordDate: stepRecords.recordDate });

        const affectedDates = Array.from(new Set(deleted.map((d) => d.recordDate)));
        if (affectedDates.length > 0) {
          const remaining = await tx
            .select()
            .from(stepRecords)
            .where(and(eq(stepRecords.userId, userId), inArray(stepRecords.recordDate, affectedDates)));
          for (const dateKey of affectedDates) {
            const fallback = pickAuthoritativeStepRecord(remaining.filter((r) => r.recordDate === dateKey));
            await tx
              .update(healthDailyLogs)
              .set({ steps: fallback?.steps ?? 0, updatedAt: now })
              .where(and(eq(healthDailyLogs.userId, userId), eq(healthDailyLogs.logDate, dateKey)));
          }
        }
      }

      const [updated] = await tx
        .insert(healthIntegrations)
        .values({
          userId,
          provider,
          status: 'disconnected',
          permissionState: 'unknown',
          grantedScopes: [],
          externalReference: null,
          lastErrorCode: null,
          lastErrorMessage: null,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [healthIntegrations.userId, healthIntegrations.provider],
          set: {
            status: 'disconnected',
            permissionState: 'unknown',
            grantedScopes: [],
            externalReference: null,
            lastErrorCode: null,
            lastErrorMessage: null,
            updatedAt: now,
          },
        })
        .returning();

      return updated;
    });

    res.json({ success: true, data: { integration, purgedRecords: purgeSyncedRecords } });
  } catch (error) {
    console.error('Disconnect integration error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to disconnect integration.' } });
  }
});

router.post('/health/activity', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        logDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(todayStr()),
        steps: z.coerce.number().int().min(0).max(200000).optional(),
        waterMl: z.coerce.number().int().min(0).max(20000).optional(),
        addWaterMl: z.coerce.number().int().min(1).max(5000).optional(),
        addSteps: z.coerce.number().int().min(1).max(100000).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid activity values.' } });
      return;
    }
    const userId = req.authUser!.id;
    const { logDate } = parsed.data;
    const now = new Date();

    const [existing, dayStepRecords] = await Promise.all([
      db
        .select()
        .from(healthDailyLogs)
        .where(and(eq(healthDailyLogs.userId, userId), eq(healthDailyLogs.logDate, logDate)))
        .limit(1),
      db
        .select()
        .from(stepRecords)
        .where(and(eq(stepRecords.userId, userId), eq(stepRecords.recordDate, logDate))),
    ]);

    const manualExisting = dayStepRecords.find((r) => r.source === 'manual');
    const primaryExisting = pickAuthoritativeStepRecord(dayStepRecords);
    const hasNativePrimary =
      primaryExisting !== null && primaryExisting.source !== 'manual';

    const stepsProvided = parsed.data.steps !== undefined || parsed.data.addSteps !== undefined;
    const nextManualSteps =
      parsed.data.steps !== undefined
        ? parsed.data.steps
        : (manualExisting?.steps ?? existing[0]?.steps ?? 0) + (parsed.data.addSteps ?? 0);

    const nextWater =
      parsed.data.waterMl !== undefined
        ? parsed.data.waterMl
        : (existing[0]?.waterMl ?? 0) + (parsed.data.addWaterMl ?? 0);

    // If a native provider (Health Connect / Apple Health) owns this date, preserve its total in health_daily_logs
    const authoritativeSteps = hasNativePrimary
      ? primaryExisting.steps
      : stepsProvided
        ? nextManualSteps
        : (existing[0]?.steps ?? 0);

    const row = await db.transaction(async (tx) => {
      if (stepsProvided) {
        const est = estimateStepMetrics(nextManualSteps);
        await tx
          .insert(stepRecords)
          .values({
            userId,
            recordDate: logDate,
            steps: nextManualSteps,
            distanceMeters: est.distanceMeters,
            estimatedCalories: est.estimatedCalories,
            source: 'manual',
            externalRecordId: `manual:${logDate}`,
            isEstimatedMetrics: true,
            recordedAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [stepRecords.userId, stepRecords.recordDate, stepRecords.source],
            set: {
              steps: nextManualSteps,
              distanceMeters: est.distanceMeters,
              estimatedCalories: est.estimatedCalories,
              updatedAt: now,
            },
          });
      }

      const [daily] = await tx
        .insert(healthDailyLogs)
        .values({ userId, logDate, steps: authoritativeSteps, waterMl: nextWater, updatedAt: now })
        .onConflictDoUpdate({
          target: [healthDailyLogs.userId, healthDailyLogs.logDate],
          set: { steps: authoritativeSteps, waterMl: nextWater, updatedAt: now },
        })
        .returning();

      return daily;
    });

    res.json({
      success: true,
      data: {
        log: row,
        primarySource: hasNativePrimary ? primaryExisting.source : stepsProvided ? 'manual' : primaryExisting?.source ?? null,
        preservedNativeSource: hasNativePrimary && stepsProvided,
      },
    });
  } catch (error) {
    console.error('Log activity error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to log activity.' } });
  }
});

router.post('/health/weight', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        logDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(todayStr()),
        weightKg: z.coerce.number().min(20).max(400),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Enter a valid weight in kg.' } });
      return;
    }
    const userId = req.authUser!.id;
    const weightStr = parsed.data.weightKg.toFixed(2);
    const [row] = await db
      .insert(healthDailyLogs)
      .values({ userId, logDate: parsed.data.logDate, weightKg: weightStr, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [healthDailyLogs.userId, healthDailyLogs.logDate],
        set: { weightKg: weightStr, updatedAt: new Date() },
      })
      .returning();
    res.json({ success: true, data: { log: row } });
  } catch (error) {
    console.error('Log weight error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to log weight.' } });
  }
});

router.post('/health/nutrition', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        logDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(todayStr()),
        mealType: z.enum(['breakfast', 'lunch', 'dinner', 'snack']).default('lunch'),
        foodName: z.string().trim().min(1).max(160),
        calories: z.coerce.number().int().min(0).max(10000),
        proteinG: z.coerce.number().min(0).max(500).default(0),
        carbsG: z.coerce.number().min(0).max(1000).default(0),
        fatsG: z.coerce.number().min(0).max(500).default(0),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid nutrition entry.' } });
      return;
    }
    const [created] = await db
      .insert(nutritionLogs)
      .values({
        userId: req.authUser!.id,
        logDate: parsed.data.logDate,
        mealType: parsed.data.mealType,
        foodName: parsed.data.foodName,
        calories: parsed.data.calories,
        proteinG: parsed.data.proteinG.toFixed(2),
        carbsG: parsed.data.carbsG.toFixed(2),
        fatsG: parsed.data.fatsG.toFixed(2),
      })
      .returning();
    res.status(201).json({ success: true, data: { entry: created } });
  } catch (error) {
    console.error('Log nutrition error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to save meal.' } });
  }
});

router.delete('/health/nutrition/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid ID.' } });
      return;
    }
    const [deleted] = await db
      .delete(nutritionLogs)
      .where(and(eq(nutritionLogs.id, id), eq(nutritionLogs.userId, req.authUser!.id)))
      .returning({ id: nutritionLogs.id });
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Nutrition entry not found.' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete nutrition error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete nutrition entry.' } });
  }
});

router.post('/health/workouts', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        workoutName: z.string().trim().min(1).max(160),
        workoutDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(todayStr()),
        durationMinutes: z.coerce.number().int().min(1).max(600),
        caloriesBurned: z.coerce.number().int().min(0).max(5000).default(0),
        notes: z.string().max(1000).default(''),
        exercises: z
          .array(
            z.object({
              exerciseName: z.string().trim().min(1).max(120),
              sets: z.coerce.number().int().min(1).max(50).default(3),
              reps: z.coerce.number().int().min(1).max(500).default(10),
              weightKg: z.coerce.number().min(0).max(1000).default(0),
            }),
          )
          .default([]),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid workout entry.' } });
      return;
    }
    const userId = req.authUser!.id;
    const [session] = await db
      .insert(workoutSessions)
      .values({
        userId,
        workoutName: parsed.data.workoutName,
        workoutDate: parsed.data.workoutDate,
        durationMinutes: parsed.data.durationMinutes,
        caloriesBurned: parsed.data.caloriesBurned,
        notes: parsed.data.notes,
      })
      .returning();

    if (session && parsed.data.exercises.length > 0) {
      await db.insert(workoutExercises).values(
        parsed.data.exercises.map((ex) => ({
          userId,
          workoutSessionId: session.id,
          exerciseName: ex.exerciseName,
          sets: ex.sets,
          reps: ex.reps,
          weightKg: ex.weightKg.toFixed(2),
        })),
      );
    }
    res.status(201).json({ success: true, data: { workout: session } });
  } catch (error) {
    console.error('Log workout error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to save workout.' } });
  }
});

router.delete('/health/workouts/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid ID.' } });
      return;
    }
    const [deleted] = await db
      .delete(workoutSessions)
      .where(and(eq(workoutSessions.id, id), eq(workoutSessions.userId, req.authUser!.id)))
      .returning({ id: workoutSessions.id });
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Workout not found.' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete workout error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete workout.' } });
  }
});

router.post('/health/sleep', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        logDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(todayStr()),
        sleepStart: z.string().min(1),
        wakeTime: z.string().min(1),
        quality: z.enum(['poor', 'fair', 'good', 'excellent']).default('good'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid sleep log.' } });
      return;
    }
    const start = new Date(parsed.data.sleepStart);
    const end = new Date(parsed.data.wakeTime);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid sleep timestamps.' } });
      return;
    }
    let durationMinutes = Math.round((end.getTime() - start.getTime()) / 60000);
    if (durationMinutes < 0) durationMinutes += 24 * 60;
    durationMinutes = Math.max(15, Math.min(1200, durationMinutes));

    const [created] = await db
      .insert(sleepLogs)
      .values({
        userId: req.authUser!.id,
        logDate: parsed.data.logDate,
        sleepStart: start,
        wakeTime: end,
        durationMinutes,
        quality: parsed.data.quality,
      })
      .returning();
    res.status(201).json({ success: true, data: { sleep: created } });
  } catch (error) {
    console.error('Log sleep error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to save sleep log.' } });
  }
});

router.get('/health/goals', async (req: AuthRequest, res) => {
  const rows = await db.select().from(healthGoals).where(eq(healthGoals.userId, req.authUser!.id));
  res.json({ success: true, data: { goals: rows } });
});

router.post('/health/goals', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        title: z.string().trim().min(1).max(120),
        goalType: z.enum(['steps', 'water', 'sleep', 'calories', 'workout', 'weight']),
        targetValue: z.coerce.number().positive(),
        unit: z.string().min(1).max(20),
        period: z.enum(['daily', 'weekly', 'monthly']).default('daily'),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(todayStr()),
        endDate: z.string().nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid health goal.' } });
      return;
    }
    const [created] = await db
      .insert(healthGoals)
      .values({
        userId: req.authUser!.id,
        title: parsed.data.title,
        goalType: parsed.data.goalType,
        targetValue: String(parsed.data.targetValue),
        unit: parsed.data.unit,
        period: parsed.data.period,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate || null,
      })
      .returning();
    res.status(201).json({ success: true, data: { goal: created } });
  } catch (error) {
    console.error('Create health goal error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to save health goal.' } });
  }
});

router.delete('/health/goals/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid ID.' } });
      return;
    }
    const [deleted] = await db
      .delete(healthGoals)
      .where(and(eq(healthGoals.id, id), eq(healthGoals.userId, req.authUser!.id)))
      .returning({ id: healthGoals.id });
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Health goal not found.' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete health goal error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete health goal.' } });
  }
});

// ==========================================
// STUDY MANAGEMENT
// ==========================================
router.get('/study/overview', async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const [courseRows, sessionRows, pomodoroRows, materialRows, fileRows] = await Promise.all([
      db.select().from(courses).where(eq(courses.userId, userId)).orderBy(desc(courses.updatedAt)),
      db.select().from(studySessions).where(eq(studySessions.userId, userId)).orderBy(asc(studySessions.startAt)),
      db.select().from(pomodoroSessions).where(eq(pomodoroSessions.userId, userId)).orderBy(desc(pomodoroSessions.startedAt)).limit(50),
      db.select().from(studyMaterials).where(eq(studyMaterials.userId, userId)).orderBy(desc(studyMaterials.updatedAt)),
      db.select({ id: uploadedFiles.id, originalName: uploadedFiles.originalName, mimeType: uploadedFiles.mimeType, sizeBytes: uploadedFiles.sizeBytes }).from(uploadedFiles).where(eq(uploadedFiles.userId, userId)),
    ]);

    const cMap = new Map(courseRows.map((c) => [c.id, c.name]));
    const fMap = new Map(fileRows.map((f) => [f.id, f]));

    res.json({
      success: true,
      data: {
        courses: courseRows,
        sessions: sessionRows.map((s) => ({ ...s, courseName: s.courseId ? (cMap.get(s.courseId) ?? null) : null })),
        pomodoros: pomodoroRows.map((p) => ({ ...p, courseName: p.courseId ? (cMap.get(p.courseId) ?? null) : null })),
        materials: materialRows.map((m) => {
          const f = m.fileId ? fMap.get(m.fileId) : undefined;
          return {
            ...m,
            courseName: m.courseId ? (cMap.get(m.courseId) ?? null) : null,
            fileName: f?.originalName ?? null,
            mimeType: f?.mimeType ?? null,
            sizeBytes: f?.sizeBytes ?? null,
          };
        }),
      },
    });
  } catch (error) {
    console.error('Study overview error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to load study overview.' } });
  }
});

router.get('/study/courses', async (req: AuthRequest, res) => {
  const rows = await db.select().from(courses).where(eq(courses.userId, req.authUser!.id));
  res.json({ success: true, data: { courses: rows } });
});

const courseSchema = z.object({
  name: z.string().trim().min(1).max(160),
  subject: z.string().trim().min(1).max(80).default('General'),
  description: z.string().max(1500).default(''),
  startDate: z.string().nullable().optional(),
  targetDate: z.string().nullable().optional(),
  progress: z.coerce.number().int().min(0).max(100).default(0),
  status: z.enum(['active', 'completed', 'paused']).default('active'),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#0ea5e9'),
});

router.post('/study/courses', async (req: AuthRequest, res) => {
  try {
    const parsed = courseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid course data.' } });
      return;
    }
    const [created] = await db
      .insert(courses)
      .values({
        userId: req.authUser!.id,
        ...parsed.data,
        startDate: parsed.data.startDate || null,
        targetDate: parsed.data.targetDate || null,
        status: parsed.data.progress >= 100 ? 'completed' : parsed.data.status,
      })
      .returning();
    res.status(201).json({ success: true, data: { course: created } });
  } catch (error) {
    console.error('Create course error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to create course.' } });
  }
});

router.patch('/study/courses/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid course ID.' } });
      return;
    }
    const parsed = courseSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid update.' } });
      return;
    }
    const [updated] = await db
      .update(courses)
      .set({
        ...parsed.data,
        status: parsed.data.progress !== undefined && parsed.data.progress >= 100 ? 'completed' : parsed.data.status,
        updatedAt: new Date(),
      })
      .where(and(eq(courses.id, id), eq(courses.userId, req.authUser!.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Course not found.' } });
      return;
    }
    res.json({ success: true, data: { course: updated } });
  } catch (error) {
    console.error('Update course error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to update course.' } });
  }
});

router.delete('/study/courses/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid ID.' } });
      return;
    }
    const [deleted] = await db
      .delete(courses)
      .where(and(eq(courses.id, id), eq(courses.userId, req.authUser!.id)))
      .returning({ id: courses.id });
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Course not found.' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete course error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete course.' } });
  }
});

router.get('/study/sessions', async (req: AuthRequest, res) => {
  const rows = await db.select().from(studySessions).where(eq(studySessions.userId, req.authUser!.id)).orderBy(asc(studySessions.startAt));
  res.json({ success: true, data: { sessions: rows } });
});

router.post('/study/sessions', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        courseId: z.string().nullable().optional(),
        title: z.string().trim().min(1).max(160),
        startAt: z.string().min(1),
        endAt: z.string().min(1),
        description: z.string().max(1000).default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid study session.' } });
      return;
    }
    const startAt = new Date(parsed.data.startAt);
    const endAt = new Date(parsed.data.endAt);
    const [created] = await db
      .insert(studySessions)
      .values({
        userId: req.authUser!.id,
        courseId: parsed.data.courseId && isValidUuid(parsed.data.courseId) ? parsed.data.courseId : null,
        title: parsed.data.title,
        startAt,
        endAt: endAt < startAt ? startAt : endAt,
        description: parsed.data.description,
        status: 'scheduled',
      })
      .returning();
    res.status(201).json({ success: true, data: { session: created } });
  } catch (error) {
    console.error('Create study session error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to schedule session.' } });
  }
});

router.patch('/study/sessions/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid ID.' } });
      return;
    }
    const status = z.enum(['scheduled', 'completed', 'missed']).safeParse(req.body?.status);
    if (!status.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid status.' } });
      return;
    }
    const [updated] = await db
      .update(studySessions)
      .set({ status: status.data })
      .where(and(eq(studySessions.id, id), eq(studySessions.userId, req.authUser!.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Study session not found.' } });
      return;
    }
    res.json({ success: true, data: { session: updated } });
  } catch (error) {
    console.error('Update study session error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to update study session.' } });
  }
});

router.delete('/study/sessions/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid ID.' } });
      return;
    }
    const [deleted] = await db
      .delete(studySessions)
      .where(and(eq(studySessions.id, id), eq(studySessions.userId, req.authUser!.id)))
      .returning({ id: studySessions.id });
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Study session not found.' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete study session error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete study session.' } });
  }
});

router.post('/study/pomodoro', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        courseId: z.string().nullable().optional(),
        sessionType: z.enum(['focus', 'short_break', 'long_break']).default('focus'),
        durationSeconds: z.coerce.number().int().min(30).max(7200),
        completed: z.boolean().default(true),
        startedAt: z.string().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid Pomodoro session.' } });
      return;
    }
    const start = parsed.data.startedAt ? new Date(parsed.data.startedAt) : new Date(Date.now() - parsed.data.durationSeconds * 1000);
    const [created] = await db
      .insert(pomodoroSessions)
      .values({
        userId: req.authUser!.id,
        courseId: parsed.data.courseId && isValidUuid(parsed.data.courseId) ? parsed.data.courseId : null,
        sessionType: parsed.data.sessionType,
        durationSeconds: parsed.data.durationSeconds,
        completed: parsed.data.completed,
        startedAt: Number.isNaN(start.getTime()) ? new Date() : start,
        completedAt: parsed.data.completed ? new Date() : null,
      })
      .returning();
    res.status(201).json({ success: true, data: { session: created } });
  } catch (error) {
    console.error('Save pomodoro error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to save Pomodoro session.' } });
  }
});

router.get('/study/materials', async (req: AuthRequest, res) => {
  const rows = await db.select().from(studyMaterials).where(eq(studyMaterials.userId, req.authUser!.id));
  res.json({ success: true, data: { materials: rows } });
});

router.post('/study/materials', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        courseId: z.string().nullable().optional(),
        title: z.string().trim().min(1).max(200),
        materialType: z.enum(['text', 'pdf', 'document']).default('text'),
        textContent: z.string().max(50000).default(''),
        fileId: z.string().nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid study material.' } });
      return;
    }
    const [created] = await db
      .insert(studyMaterials)
      .values({
        userId: req.authUser!.id,
        courseId: parsed.data.courseId && isValidUuid(parsed.data.courseId) ? parsed.data.courseId : null,
        title: parsed.data.title,
        materialType: parsed.data.materialType,
        textContent: parsed.data.textContent,
        fileId: parsed.data.fileId && isValidUuid(parsed.data.fileId) ? parsed.data.fileId : null,
      })
      .returning();
    res.status(201).json({ success: true, data: { material: created } });
  } catch (error) {
    console.error('Create study material error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to save study material.' } });
  }
});

router.delete('/study/materials/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid ID.' } });
      return;
    }
    const [deleted] = await db
      .delete(studyMaterials)
      .where(and(eq(studyMaterials.id, id), eq(studyMaterials.userId, req.authUser!.id)))
      .returning({ id: studyMaterials.id });
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Study material not found.' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete study material error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete study material.' } });
  }
});

export default router;
