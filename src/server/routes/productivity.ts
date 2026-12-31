import { Router } from 'express';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  birthdays,
  calendarEvents,
  notificationPreferences,
  notifications,
  pushSubscriptions,
  reminders,
  taskActivity,
  taskCategories,
  taskSubtasks,
  tasks,
  uploadedFiles,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { encryptSensitivePayload, isValidUuid } from '../../lib/security.ts';

const router = Router();
router.use(requireAuth);

// ==========================================
// TASK CATEGORIES
// ==========================================
router.get('/tasks/categories', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(taskCategories)
      .where(eq(taskCategories.userId, req.authUser!.id))
      .orderBy(asc(taskCategories.name));
    res.json({ success: true, data: { categories: rows } });
  } catch (error) {
    console.error('Get task categories error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to load categories.' } });
  }
});

router.post('/tasks/categories', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        name: z.string().trim().min(1).max(50),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#0ea5e9'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid category.' } });
      return;
    }
    const [created] = await db
      .insert(taskCategories)
      .values({ userId: req.authUser!.id, name: parsed.data.name, color: parsed.data.color })
      .returning();
    res.status(201).json({ success: true, data: { category: created } });
  } catch (error) {
    console.error('Create task category error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to create category.' } });
  }
});

// ==========================================
// TASKS CRUD + SUBTASKS + ACTIVITY
// ==========================================
router.get('/tasks', async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const rows = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.userId, userId), isNull(tasks.deletedAt)))
      .orderBy(asc(tasks.position), desc(tasks.createdAt));

    const [cats, subs] = await Promise.all([
      db.select().from(taskCategories).where(eq(taskCategories.userId, userId)),
      db.select().from(taskSubtasks).where(eq(taskSubtasks.userId, userId)),
    ]);

    const catMap = new Map(cats.map((c) => [c.id, c]));
    const enriched = rows.map((t) => {
      const cat = t.categoryId ? catMap.get(t.categoryId) : undefined;
      const taskSubs = subs.filter((s) => s.taskId === t.id);
      return {
        ...t,
        categoryName: cat?.name ?? null,
        categoryColor: cat?.color ?? null,
        subtaskCount: taskSubs.length,
        subtaskCompletedCount: taskSubs.filter((s) => s.isCompleted).length,
      };
    });

    res.json({ success: true, data: { tasks: enriched, categories: cats } });
  } catch (error) {
    console.error('Get tasks error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to load tasks.' } });
  }
});

const taskCreateSchema = z.object({
  title: z.string().trim().min(1, 'Task title is required.').max(200),
  description: z.string().max(4000).default(''),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  status: z.enum(['todo', 'in_progress', 'completed']).default('todo'),
  categoryId: z.string().nullable().optional(),
  startDate: z.string().nullable().optional(),
  dueDate: z.string().nullable().optional(),
  repeatRule: z.enum(['none', 'daily', 'weekly', 'monthly', 'custom']).default('none'),
  reminderAt: z.string().nullable().optional(),
  subtasks: z.array(z.string().trim().min(1).max(200)).optional(),
});

router.post('/tasks', async (req: AuthRequest, res) => {
  try {
    const parsed = taskCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Invalid task.' } });
      return;
    }
    const userId = req.authUser!.id;
    const catId = parsed.data.categoryId && isValidUuid(parsed.data.categoryId) ? parsed.data.categoryId : null;
    const reminderDate = parsed.data.reminderAt ? new Date(parsed.data.reminderAt) : null;

    const [created] = await db
      .insert(tasks)
      .values({
        userId,
        categoryId: catId,
        title: parsed.data.title,
        description: parsed.data.description,
        priority: parsed.data.priority,
        status: parsed.data.status,
        startDate: parsed.data.startDate || null,
        dueDate: parsed.data.dueDate || null,
        repeatRule: parsed.data.repeatRule,
        reminderAt: reminderDate && !Number.isNaN(reminderDate.getTime()) ? reminderDate : null,
        completedAt: parsed.data.status === 'completed' ? new Date() : null,
      })
      .returning();

    if (created) {
      await db.insert(taskActivity).values({
        taskId: created.id,
        userId,
        action: 'created',
        metadata: { title: created.title },
      });
      if (parsed.data.subtasks && parsed.data.subtasks.length > 0) {
        await db.insert(taskSubtasks).values(
          parsed.data.subtasks.map((title, idx) => ({
            taskId: created.id,
            userId,
            title,
            position: idx,
          })),
        );
      }
      if (created.reminderAt) {
        await db.insert(reminders).values({
          userId,
          title: `Task: ${created.title}`,
          description: created.description.slice(0, 240),
          scheduledAt: created.reminderAt,
          relatedType: 'task',
          relatedId: created.id,
          status: 'pending',
        });
      }
    }

    res.status(201).json({ success: true, data: { task: created } });
  } catch (error) {
    console.error('Create task error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to create task.' } });
  }
});

router.get('/tasks/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid task ID.' } });
      return;
    }
    const userId = req.authUser!.id;
    const [task] = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, id), eq(tasks.userId, userId), isNull(tasks.deletedAt)))
      .limit(1);

    if (!task) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Task not found.' } });
      return;
    }

    const [subs, activity, attachments, catRows] = await Promise.all([
      db.select().from(taskSubtasks).where(and(eq(taskSubtasks.taskId, id), eq(taskSubtasks.userId, userId))).orderBy(asc(taskSubtasks.position)),
      db.select().from(taskActivity).where(and(eq(taskActivity.taskId, id), eq(taskActivity.userId, userId))).orderBy(desc(taskActivity.createdAt)),
      db.select({
        id: uploadedFiles.id,
        originalName: uploadedFiles.originalName,
        mimeType: uploadedFiles.mimeType,
        sizeBytes: uploadedFiles.sizeBytes,
        relatedType: uploadedFiles.relatedType,
        relatedId: uploadedFiles.relatedId,
        createdAt: uploadedFiles.createdAt,
      }).from(uploadedFiles).where(and(eq(uploadedFiles.userId, userId), eq(uploadedFiles.relatedType, 'task'), eq(uploadedFiles.relatedId, id))),
      task.categoryId
        ? db.select().from(taskCategories).where(and(eq(taskCategories.id, task.categoryId), eq(taskCategories.userId, userId))).limit(1)
        : Promise.resolve([]),
    ]);

    res.json({
      success: true,
      data: {
        task: {
          ...task,
          categoryName: catRows[0]?.name ?? null,
          categoryColor: catRows[0]?.color ?? null,
          subtasks: subs,
          activity,
          attachments,
        },
      },
    });
  } catch (error) {
    console.error('Get task detail error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to load task details.' } });
  }
});

router.patch('/tasks/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid task ID.' } });
      return;
    }
    const userId = req.authUser!.id;
    const [existing] = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, id), eq(tasks.userId, userId), isNull(tasks.deletedAt)))
      .limit(1);
    if (!existing) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Task not found.' } });
      return;
    }

    const parsed = z
      .object({
        title: z.string().trim().min(1).max(200).optional(),
        description: z.string().max(4000).optional(),
        priority: z.enum(['low', 'medium', 'high']).optional(),
        status: z.enum(['todo', 'in_progress', 'completed']).optional(),
        categoryId: z.string().nullable().optional(),
        startDate: z.string().nullable().optional(),
        dueDate: z.string().nullable().optional(),
        repeatRule: z.enum(['none', 'daily', 'weekly', 'monthly', 'custom']).optional(),
        reminderAt: z.string().nullable().optional(),
        position: z.number().int().min(0).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid task update.' } });
      return;
    }

    const nextStatus = parsed.data.status ?? existing.status;
    const updateData: Partial<typeof tasks.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (parsed.data.title !== undefined) updateData.title = parsed.data.title;
    if (parsed.data.description !== undefined) updateData.description = parsed.data.description;
    if (parsed.data.priority !== undefined) updateData.priority = parsed.data.priority;
    if (parsed.data.status !== undefined) {
      updateData.status = parsed.data.status;
      updateData.completedAt = parsed.data.status === 'completed' ? (existing.completedAt ?? new Date()) : null;
    }
    if (parsed.data.categoryId !== undefined) {
      updateData.categoryId = parsed.data.categoryId && isValidUuid(parsed.data.categoryId) ? parsed.data.categoryId : null;
    }
    if (parsed.data.startDate !== undefined) updateData.startDate = parsed.data.startDate || null;
    if (parsed.data.dueDate !== undefined) updateData.dueDate = parsed.data.dueDate || null;
    if (parsed.data.repeatRule !== undefined) updateData.repeatRule = parsed.data.repeatRule;
    if (parsed.data.position !== undefined) updateData.position = parsed.data.position;
    if (parsed.data.reminderAt !== undefined) {
      const dt = parsed.data.reminderAt ? new Date(parsed.data.reminderAt) : null;
      updateData.reminderAt = dt && !Number.isNaN(dt.getTime()) ? dt : null;
    }

    const [updated] = await db
      .update(tasks)
      .set(updateData)
      .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
      .returning();

    if (parsed.data.status && parsed.data.status !== existing.status) {
      await db.insert(taskActivity).values({
        taskId: id,
        userId,
        action: 'status_changed',
        metadata: { from: existing.status, to: nextStatus },
      });
    } else {
      await db.insert(taskActivity).values({
        taskId: id,
        userId,
        action: 'updated',
        metadata: { fields: Object.keys(parsed.data) },
      });
    }

    res.json({ success: true, data: { task: updated } });
  } catch (error) {
    console.error('Update task error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to update task.' } });
  }
});

router.post('/tasks/:id/complete', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid task ID.' } });
      return;
    }
    const userId = req.authUser!.id;
    const [existing] = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, id), eq(tasks.userId, userId), isNull(tasks.deletedAt)))
      .limit(1);
    if (!existing) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Task not found.' } });
      return;
    }
    const newStatus = existing.status === 'completed' ? 'todo' : 'completed';
    const [updated] = await db
      .update(tasks)
      .set({
        status: newStatus,
        completedAt: newStatus === 'completed' ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
      .returning();

    await db.insert(taskActivity).values({
      taskId: id,
      userId,
      action: newStatus === 'completed' ? 'completed' : 'reopened',
      metadata: {},
    });

    res.json({ success: true, data: { task: updated } });
  } catch (error) {
    console.error('Complete task error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to toggle task.' } });
  }
});

router.post('/tasks/:id/subtasks', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid task ID.' } });
      return;
    }
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    if (!title) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Subtask title is required.' } });
      return;
    }
    const [task] = await db
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(eq(tasks.id, id), eq(tasks.userId, req.authUser!.id), isNull(tasks.deletedAt)))
      .limit(1);
    if (!task) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Task not found.' } });
      return;
    }
    const [sub] = await db
      .insert(taskSubtasks)
      .values({ taskId: id, userId: req.authUser!.id, title: title.slice(0, 200) })
      .returning();
    res.status(201).json({ success: true, data: { subtask: sub } });
  } catch (error) {
    console.error('Add subtask error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to add subtask.' } });
  }
});

router.patch('/tasks/:taskId/subtasks/:subId', async (req: AuthRequest, res) => {
  try {
    const { taskId, subId } = req.params;
    if (!isValidUuid(taskId) || !isValidUuid(subId)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid ID.' } });
      return;
    }
    const [updated] = await db
      .update(taskSubtasks)
      .set({ isCompleted: Boolean(req.body?.isCompleted) })
      .where(and(eq(taskSubtasks.id, subId), eq(taskSubtasks.taskId, taskId), eq(taskSubtasks.userId, req.authUser!.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Subtask not found.' } });
      return;
    }
    res.json({ success: true, data: { subtask: updated } });
  } catch (error) {
    console.error('Toggle subtask error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to update subtask.' } });
  }
});

router.delete('/tasks/:taskId/subtasks/:subId', async (req: AuthRequest, res) => {
  try {
    const { taskId, subId } = req.params;
    if (!isValidUuid(taskId) || !isValidUuid(subId)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid ID.' } });
      return;
    }
    const [deleted] = await db
      .delete(taskSubtasks)
      .where(and(eq(taskSubtasks.id, subId), eq(taskSubtasks.taskId, taskId), eq(taskSubtasks.userId, req.authUser!.id)))
      .returning({ id: taskSubtasks.id });
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Subtask not found.' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete subtask error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete subtask.' } });
  }
});

router.delete('/tasks/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid task ID.' } });
      return;
    }
    const [deleted] = await db
      .update(tasks)
      .set({ deletedAt: new Date() })
      .where(and(eq(tasks.id, id), eq(tasks.userId, req.authUser!.id), isNull(tasks.deletedAt)))
      .returning({ id: tasks.id });
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Task not found.' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete task error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete task.' } });
  }
});

// ==========================================
// CALENDAR (EVENTS, BIRTHDAYS, REMINDERS)
// ==========================================
router.get('/calendar/events', async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const [events, bdays, rems, userTasks] = await Promise.all([
      db.select().from(calendarEvents).where(eq(calendarEvents.userId, userId)).orderBy(asc(calendarEvents.startAt)),
      db.select().from(birthdays).where(eq(birthdays.userId, userId)).orderBy(asc(birthdays.date)),
      db.select().from(reminders).where(eq(reminders.userId, userId)).orderBy(asc(reminders.scheduledAt)),
      db.select().from(tasks).where(and(eq(tasks.userId, userId), isNull(tasks.deletedAt))),
    ]);
    res.json({ success: true, data: { events, birthdays: bdays, reminders: rems, tasks: userTasks.filter((t) => Boolean(t.dueDate)) } });
  } catch (error) {
    console.error('Calendar fetch error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to load calendar.' } });
  }
});

const eventSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).default(''),
  eventType: z.string().default('event'),
  startAt: z.string().min(1),
  endAt: z.string().min(1),
  allDay: z.boolean().default(false),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#0ea5e9'),
  recurrenceRule: z.enum(['none', 'daily', 'weekly', 'monthly', 'yearly']).default('none'),
  location: z.string().max(200).default(''),
});

router.post('/calendar/events', async (req: AuthRequest, res) => {
  try {
    const parsed = eventSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid event details.' } });
      return;
    }
    const startAt = new Date(parsed.data.startAt);
    const endAt = new Date(parsed.data.endAt);
    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid event date/time.' } });
      return;
    }
    const [created] = await db
      .insert(calendarEvents)
      .values({
        userId: req.authUser!.id,
        title: parsed.data.title,
        description: parsed.data.description,
        eventType: parsed.data.eventType,
        startAt,
        endAt: endAt < startAt ? startAt : endAt,
        allDay: parsed.data.allDay,
        color: parsed.data.color,
        recurrenceRule: parsed.data.recurrenceRule,
        location: parsed.data.location,
      })
      .returning();
    res.status(201).json({ success: true, data: { event: created } });
  } catch (error) {
    console.error('Create event error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to create event.' } });
  }
});

router.patch('/calendar/events/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid event ID.' } });
      return;
    }
    const parsed = eventSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid update.' } });
      return;
    }
    const updateData: Partial<typeof calendarEvents.$inferInsert> = { updatedAt: new Date() };
    if (parsed.data.title !== undefined) updateData.title = parsed.data.title;
    if (parsed.data.description !== undefined) updateData.description = parsed.data.description;
    if (parsed.data.eventType !== undefined) updateData.eventType = parsed.data.eventType;
    if (parsed.data.allDay !== undefined) updateData.allDay = parsed.data.allDay;
    if (parsed.data.color !== undefined) updateData.color = parsed.data.color;
    if (parsed.data.recurrenceRule !== undefined) updateData.recurrenceRule = parsed.data.recurrenceRule;
    if (parsed.data.location !== undefined) updateData.location = parsed.data.location;
    if (parsed.data.startAt !== undefined) updateData.startAt = new Date(parsed.data.startAt);
    if (parsed.data.endAt !== undefined) updateData.endAt = new Date(parsed.data.endAt);

    const [updated] = await db
      .update(calendarEvents)
      .set(updateData)
      .where(and(eq(calendarEvents.id, id), eq(calendarEvents.userId, req.authUser!.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Event not found.' } });
      return;
    }
    res.json({ success: true, data: { event: updated } });
  } catch (error) {
    console.error('Update event error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to update event.' } });
  }
});

router.delete('/calendar/events/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid event ID.' } });
      return;
    }
    const [deleted] = await db
      .delete(calendarEvents)
      .where(and(eq(calendarEvents.id, id), eq(calendarEvents.userId, req.authUser!.id)))
      .returning({ id: calendarEvents.id });
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Event not found.' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete event error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete event.' } });
  }
});

router.get('/calendar/birthdays', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(birthdays)
      .where(eq(birthdays.userId, req.authUser!.id))
      .orderBy(asc(birthdays.date));
    res.json({ success: true, data: { birthdays: rows } });
  } catch (error) {
    console.error('Get birthdays error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to load birthdays.' } });
  }
});

router.post('/calendar/birthdays', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        name: z.string().trim().min(1).max(120),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        reminderEnabled: z.boolean().default(true),
        notes: z.string().max(400).default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid birthday.' } });
      return;
    }
    const [created] = await db
      .insert(birthdays)
      .values({ userId: req.authUser!.id, ...parsed.data })
      .returning();
    res.status(201).json({ success: true, data: { birthday: created } });
  } catch (error) {
    console.error('Create birthday error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to save birthday.' } });
  }
});

router.delete('/calendar/birthdays/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid ID.' } });
      return;
    }
    const [deleted] = await db
      .delete(birthdays)
      .where(and(eq(birthdays.id, id), eq(birthdays.userId, req.authUser!.id)))
      .returning({ id: birthdays.id });
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Birthday not found.' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete birthday error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete birthday.' } });
  }
});

router.post('/calendar/reminders', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        title: z.string().trim().min(1).max(160),
        description: z.string().max(600).default(''),
        scheduledAt: z.string().min(1),
        relatedType: z.string().default('general'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid reminder.' } });
      return;
    }
    const dt = new Date(parsed.data.scheduledAt);
    if (Number.isNaN(dt.getTime())) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid reminder time.' } });
      return;
    }
    const [created] = await db
      .insert(reminders)
      .values({
        userId: req.authUser!.id,
        title: parsed.data.title,
        description: parsed.data.description,
        scheduledAt: dt,
        relatedType: parsed.data.relatedType,
        status: 'pending',
      })
      .returning();
    await db.insert(notifications).values({
      userId: req.authUser!.id,
      title: `Reminder Scheduled: ${parsed.data.title}`,
      message: `Due on ${dt.toLocaleString('en-IN')}.`,
      notificationType: 'calendar',
      relatedType: 'reminder',
      relatedId: created!.id,
      scheduledAt: dt,
      isRead: false,
    });
    res.status(201).json({ success: true, data: { reminder: created } });
  } catch (error) {
    console.error('Create reminder error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to create reminder.' } });
  }
});

router.patch('/calendar/reminders/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid ID.' } });
      return;
    }
    const parsed = z
      .object({
        title: z.string().trim().min(1).max(160).optional(),
        description: z.string().max(600).optional(),
        scheduledAt: z.string().min(1).optional(),
        relatedType: z.string().max(60).optional(),
        status: z.enum(['pending', 'completed', 'dismissed']).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid reminder update.' } });
      return;
    }
    const updateData: Partial<typeof reminders.$inferInsert> = {};
    if (parsed.data.title !== undefined) updateData.title = parsed.data.title;
    if (parsed.data.description !== undefined) updateData.description = parsed.data.description;
    if (parsed.data.relatedType !== undefined) updateData.relatedType = parsed.data.relatedType;
    if (parsed.data.status !== undefined) updateData.status = parsed.data.status;
    if (parsed.data.scheduledAt !== undefined) {
      const dt = new Date(parsed.data.scheduledAt);
      if (Number.isNaN(dt.getTime())) {
        res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid reminder time.' } });
        return;
      }
      updateData.scheduledAt = dt;
    }
    if (Object.keys(updateData).length === 0) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'No fields provided to update.' } });
      return;
    }
    const [updated] = await db
      .update(reminders)
      .set(updateData)
      .where(and(eq(reminders.id, id), eq(reminders.userId, req.authUser!.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Reminder not found.' } });
      return;
    }
    res.json({ success: true, data: { reminder: updated } });
  } catch (error) {
    console.error('Update reminder error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to update reminder.' } });
  }
});

router.delete('/calendar/reminders/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid ID.' } });
      return;
    }
    const [deleted] = await db
      .delete(reminders)
      .where(and(eq(reminders.id, id), eq(reminders.userId, req.authUser!.id)))
      .returning({ id: reminders.id });
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Reminder not found.' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete reminder error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete reminder.' } });
  }
});

// ==========================================
// NOTIFICATIONS & PREFERENCES
// ==========================================
router.get('/notifications', async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const [items, prefsRows] = await Promise.all([
      db.select().from(notifications).where(eq(notifications.userId, userId)).orderBy(desc(notifications.createdAt)).limit(100),
      db.select().from(notificationPreferences).where(eq(notificationPreferences.userId, userId)).limit(1),
    ]);
    res.json({
      success: true,
      data: {
        notifications: items,
        preferences: prefsRows[0] ?? {
          browserEnabled: false,
          taskEnabled: true,
          calendarEnabled: true,
          financeEnabled: true,
          healthEnabled: true,
          studyEnabled: true,
          goalEnabled: true,
        },
        webPushConfigured: Boolean(process.env['WEB_PUSH_PUBLIC_KEY'] && process.env['WEB_PUSH_PRIVATE_KEY']),
      },
    });
  } catch (error) {
    console.error('Get notifications error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to load notifications.' } });
  }
});

router.patch('/notifications/:id/read', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid ID.' } });
      return;
    }
    const [updated] = await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, id), eq(notifications.userId, req.authUser!.id)))
      .returning({ id: notifications.id });
    if (!updated) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Notification not found.' } });
      return;
    }
    res.json({ success: true, data: { read: true } });
  } catch (error) {
    console.error('Mark read error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to update notification.' } });
  }
});

router.post('/notifications/read-all', async (req: AuthRequest, res) => {
  try {
    await db.update(notifications).set({ isRead: true }).where(eq(notifications.userId, req.authUser!.id));
    res.json({ success: true, data: { updated: true } });
  } catch (error) {
    console.error('Mark all read error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to mark all read.' } });
  }
});

router.delete('/notifications/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid ID.' } });
      return;
    }
    const [deleted] = await db
      .delete(notifications)
      .where(and(eq(notifications.id, id), eq(notifications.userId, req.authUser!.id)))
      .returning({ id: notifications.id });
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Notification not found.' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete notification error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete notification.' } });
  }
});

router.patch('/notifications/preferences', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        browserEnabled: z.boolean().optional(),
        taskEnabled: z.boolean().optional(),
        calendarEnabled: z.boolean().optional(),
        financeEnabled: z.boolean().optional(),
        healthEnabled: z.boolean().optional(),
        studyEnabled: z.boolean().optional(),
        goalEnabled: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid preferences.' } });
      return;
    }
    await db
      .insert(notificationPreferences)
      .values({ userId: req.authUser!.id, ...parsed.data })
      .onConflictDoUpdate({
        target: notificationPreferences.userId,
        set: { ...parsed.data, updatedAt: new Date() },
      });
    const [row] = await db
      .select()
      .from(notificationPreferences)
      .where(eq(notificationPreferences.userId, req.authUser!.id))
      .limit(1);
    res.json({ success: true, data: { preferences: row } });
  } catch (error) {
    console.error('Update notif prefs error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to save preferences.' } });
  }
});

router.post('/notifications/subscribe', async (req: AuthRequest, res) => {
  try {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : '';
    if (!endpoint) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Subscription endpoint required.' } });
      return;
    }
    const encrypted = encryptSensitivePayload(JSON.stringify(req.body));
    await db.insert(pushSubscriptions).values({
      userId: req.authUser!.id,
      endpoint: endpoint.slice(0, 500),
      encryptedSubscriptionData: encrypted,
    });
    res.status(201).json({ success: true, data: { subscribed: true } });
  } catch (error) {
    console.error('Push subscribe error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to save push subscription.' } });
  }
});

router.delete('/notifications/subscribe', async (req: AuthRequest, res) => {
  try {
    await db.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, req.authUser!.id));
    res.json({ success: true, data: { unsubscribed: true } });
  } catch (error) {
    console.error('Push unsubscribe error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to unsubscribe.' } });
  }
});

export default router;
