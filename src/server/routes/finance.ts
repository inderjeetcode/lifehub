import crypto from 'node:crypto';
import { Router } from 'express';
import { and, asc, desc, eq, gte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  budgets,
  financeAccounts,
  financeCategories,
  financeTransactions,
  notifications,
  savingsContributions,
  savingsGoals,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { ensureUserDefaults } from '../../lib/bootstrap-user.ts';
import { isValidUuid, sanitizeCsvCell } from '../../lib/security.ts';

const router = Router();
router.use(requireAuth);

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function toMoney(value: number): string {
  return (Math.round(value * 100) / 100).toFixed(2);
}

// ==========================================
// OVERVIEW & ANALYTICS
// ==========================================
router.get('/overview', async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    await ensureUserDefaults(userId);
    const today = todayStr();
    const monthPrefix = today.slice(0, 7);

    const [accounts, categories, transactions, budgetRows, goals, contribs] = await Promise.all([
      db.select().from(financeAccounts).where(eq(financeAccounts.userId, userId)).orderBy(asc(financeAccounts.createdAt)),
      db.select().from(financeCategories).where(eq(financeCategories.userId, userId)).orderBy(asc(financeCategories.name)),
      db.select().from(financeTransactions).where(eq(financeTransactions.userId, userId)).orderBy(desc(financeTransactions.transactionDate), desc(financeTransactions.createdAt)),
      db.select().from(budgets).where(eq(budgets.userId, userId)).orderBy(desc(budgets.createdAt)),
      db.select().from(savingsGoals).where(eq(savingsGoals.userId, userId)).orderBy(desc(savingsGoals.createdAt)),
      db.select().from(savingsContributions).where(eq(savingsContributions.userId, userId)).orderBy(desc(savingsContributions.contributionDate)),
    ]);

    const totalBalance = accounts.filter((a) => a.isActive).reduce((s, a) => s + Number(a.currentBalance), 0);

    // Strictly exclude transfers from income & expense!
    const monthTx = transactions.filter((t) => t.transactionDate.startsWith(monthPrefix));
    const totalIncome = monthTx.filter((t) => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0);
    const totalExpenses = monthTx.filter((t) => t.type === 'expense').reduce((s, t) => s + Number(t.amount), 0);

    // Last 6 months trend
    const monthlyTrend: Array<{ month: string; income: number; expense: number; savings: number }> = [];
    for (let i = 5; i >= 0; i--) {
      const dt = new Date();
      dt.setDate(1);
      dt.setMonth(dt.getMonth() - i);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const label = dt.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
      const rows = transactions.filter((t) => t.transactionDate.startsWith(key));
      const inc = rows.filter((t) => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0);
      const exp = rows.filter((t) => t.type === 'expense').reduce((s, t) => s + Number(t.amount), 0);
      monthlyTrend.push({ month: label, income: inc, expense: exp, savings: inc - exp });
    }

    // Category-wise expenses for current month
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const acctMap = new Map(accounts.map((a) => [a.id, a]));
    const categorySpendingMap = new Map<string, { name: string; color: string; value: number }>();
    for (const tx of monthTx) {
      if (tx.type !== 'expense') continue;
      const cat = tx.categoryId ? catMap.get(tx.categoryId) : undefined;
      const name = cat?.name ?? 'Uncategorized';
      const curr = categorySpendingMap.get(name) ?? { name, color: cat?.color ?? '#64748b', value: 0 };
      curr.value += Number(tx.amount);
      categorySpendingMap.set(name, curr);
    }

    // Enriched budgets with spent calculated from real transactions inside date range
    const enrichedBudgets = budgetRows.map((b) => {
      const cat = b.categoryId ? catMap.get(b.categoryId) : undefined;
      const spent = transactions
        .filter(
          (t) =>
            t.type === 'expense' &&
            t.transactionDate >= b.startDate &&
            t.transactionDate <= b.endDate &&
            (b.categoryId ? t.categoryId === b.categoryId : true),
        )
        .reduce((s, t) => s + Number(t.amount), 0);
      const limit = Number(b.amount);
      return {
        ...b,
        categoryName: cat?.name ?? 'All Categories',
        categoryColor: cat?.color ?? '#0ea5e9',
        spent,
        remaining: limit - spent,
      };
    });

    const enrichedTransactions = transactions.map((t) => ({
      ...t,
      accountName: acctMap.get(t.accountId)?.name ?? 'Account',
      categoryName: t.categoryId ? (catMap.get(t.categoryId)?.name ?? null) : null,
      categoryColor: t.categoryId ? (catMap.get(t.categoryId)?.color ?? null) : null,
    }));

    const enrichedGoals = goals.map((g) => ({
      ...g,
      contributions: contribs.filter((c) => c.goalId === g.id),
    }));

    res.json({
      success: true,
      data: {
        summary: {
          totalBalance,
          totalIncome,
          totalExpenses,
          savings: totalIncome - totalExpenses,
        },
        accounts,
        categories,
        transactions: enrichedTransactions,
        budgets: enrichedBudgets,
        savingsGoals: enrichedGoals,
        analytics: {
          monthlyTrend,
          categorySpending: Array.from(categorySpendingMap.values()).sort((a, b) => b.value - a.value),
        },
      },
    });
  } catch (error) {
    console.error('Finance overview error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to load finance overview.' } });
  }
});

// ==========================================
// ACCOUNTS
// ==========================================
router.get('/accounts', async (req: AuthRequest, res) => {
  const rows = await db
    .select()
    .from(financeAccounts)
    .where(eq(financeAccounts.userId, req.authUser!.id))
    .orderBy(asc(financeAccounts.createdAt));
  res.json({ success: true, data: { accounts: rows } });
});

const accountSchema = z.object({
  name: z.string().trim().min(1).max(100),
  accountType: z.enum(['cash', 'bank', 'savings', 'wallet', 'custom']).default('bank'),
  openingBalance: z.coerce.number().min(-999999999).max(999999999).default(0),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#0ea5e9'),
});

router.post('/accounts', async (req: AuthRequest, res) => {
  try {
    const parsed = accountSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid account details.' } });
      return;
    }
    const bal = toMoney(parsed.data.openingBalance);
    const [created] = await db
      .insert(financeAccounts)
      .values({
        userId: req.authUser!.id,
        name: parsed.data.name,
        accountType: parsed.data.accountType,
        currency: 'INR',
        openingBalance: bal,
        currentBalance: bal,
        color: parsed.data.color,
        isActive: true,
      })
      .returning();
    res.status(201).json({ success: true, data: { account: created } });
  } catch (error) {
    console.error('Create account error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to create account.' } });
  }
});

router.patch('/accounts/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid account ID.' } });
      return;
    }
    const parsed = z
      .object({
        name: z.string().trim().min(1).max(100).optional(),
        accountType: z.enum(['cash', 'bank', 'savings', 'wallet', 'custom']).optional(),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
        isActive: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid update.' } });
      return;
    }
    const [updated] = await db
      .update(financeAccounts)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(financeAccounts.id, id), eq(financeAccounts.userId, req.authUser!.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Account not found.' } });
      return;
    }
    res.json({ success: true, data: { account: updated } });
  } catch (error) {
    console.error('Update account error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to update account.' } });
  }
});

router.delete('/accounts/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid account ID.' } });
      return;
    }
    const [deleted] = await db
      .delete(financeAccounts)
      .where(and(eq(financeAccounts.id, id), eq(financeAccounts.userId, req.authUser!.id)))
      .returning({ id: financeAccounts.id });
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Account not found.' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete account error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete account.' } });
  }
});

// Categories
router.post('/categories', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        name: z.string().trim().min(1).max(60),
        categoryType: z.enum(['income', 'expense']).default('expense'),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#10b981'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid category.' } });
      return;
    }
    const [created] = await db
      .insert(financeCategories)
      .values({ userId: req.authUser!.id, ...parsed.data })
      .returning();
    res.status(201).json({ success: true, data: { category: created } });
  } catch (error) {
    console.error('Create category error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to create category.' } });
  }
});

// ==========================================
// TRANSACTIONS (ATOMIC BALANCE UPDATES)
// ==========================================
router.get('/transactions', async (req: AuthRequest, res) => {
  const rows = await db
    .select()
    .from(financeTransactions)
    .where(eq(financeTransactions.userId, req.authUser!.id))
    .orderBy(desc(financeTransactions.transactionDate), desc(financeTransactions.createdAt));
  res.json({ success: true, data: { transactions: rows } });
});

router.get('/transactions/export', async (req: AuthRequest, res) => {
  try {
    const userId = req.authUser!.id;
    const [txs, accounts, cats] = await Promise.all([
      db.select().from(financeTransactions).where(eq(financeTransactions.userId, userId)).orderBy(desc(financeTransactions.transactionDate)),
      db.select().from(financeAccounts).where(eq(financeAccounts.userId, userId)),
      db.select().from(financeCategories).where(eq(financeCategories.userId, userId)),
    ]);
    const aMap = new Map(accounts.map((a) => [a.id, a.name]));
    const cMap = new Map(cats.map((c) => [c.id, c.name]));

    const lines = ['Date,Title,Type,Amount (INR),Account,Category,Description'];
    for (const t of txs) {
      lines.push(
        [
          sanitizeCsvCell(t.transactionDate),
          `"${sanitizeCsvCell(t.title)}"`,
          sanitizeCsvCell(t.type),
          sanitizeCsvCell(t.amount),
          `"${sanitizeCsvCell(aMap.get(t.accountId) || '')}"`,
          `"${sanitizeCsvCell(t.categoryId ? cMap.get(t.categoryId) || '' : '')}"`,
          `"${sanitizeCsvCell(t.description)}"`,
        ].join(','),
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="life-hub-transactions.csv"');
    res.send(lines.join('\n'));
  } catch (error) {
    console.error('Export CSV error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to export CSV.' } });
  }
});

const txSchema = z.object({
  accountId: z.string().uuid('Please select an account.'),
  categoryId: z.string().nullable().optional(),
  title: z.string().trim().min(1, 'Title is required.').max(160),
  type: z.enum(['income', 'expense']),
  amount: z.coerce.number().positive('Amount must be greater than zero.').max(999999999),
  description: z.string().max(1000).default(''),
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

router.post('/transactions', async (req: AuthRequest, res) => {
  try {
    const parsed = txSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Invalid transaction.' } });
      return;
    }
    const userId = req.authUser!.id;
    const catId = parsed.data.categoryId && isValidUuid(parsed.data.categoryId) ? parsed.data.categoryId : null;
    const amountStr = toMoney(parsed.data.amount);
    const delta = parsed.data.type === 'income' ? parsed.data.amount : -parsed.data.amount;

    const created = await db.transaction(async (tx) => {
      const [acct] = await tx
        .select()
        .from(financeAccounts)
        .where(and(eq(financeAccounts.id, parsed.data.accountId), eq(financeAccounts.userId, userId)))
        .limit(1);

      if (!acct) {
        return null;
      }

      const [row] = await tx
        .insert(financeTransactions)
        .values({
          userId,
          accountId: parsed.data.accountId,
          categoryId: catId,
          title: parsed.data.title,
          type: parsed.data.type,
          amount: amountStr,
          description: parsed.data.description,
          transactionDate: parsed.data.transactionDate,
        })
        .returning();

      await tx
        .update(financeAccounts)
        .set({
          currentBalance: sql`${financeAccounts.currentBalance} + ${toMoney(delta)}::numeric`,
          updatedAt: new Date(),
        })
        .where(and(eq(financeAccounts.id, acct.id), eq(financeAccounts.userId, userId)));

      return row;
    });

    if (!created) {
      res.status(404).json({ success: false, error: { code: 'ACCOUNT_NOT_FOUND', message: 'Selected account not found.' } });
      return;
    }

    // Check budget alerts for expenses
    if (parsed.data.type === 'expense') {
      const activeBudgets = await db
        .select()
        .from(budgets)
        .where(and(eq(budgets.userId, userId), gte(budgets.endDate, parsed.data.transactionDate)));
      for (const b of activeBudgets) {
        if (parsed.data.transactionDate < b.startDate) continue;
        if (b.categoryId && b.categoryId !== catId) continue;
        const spentRows = await db
          .select({ amount: financeTransactions.amount })
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.userId, userId),
              eq(financeTransactions.type, 'expense'),
              b.categoryId ? eq(financeTransactions.categoryId, b.categoryId) : sql`true`,
              gte(financeTransactions.transactionDate, b.startDate),
              sql`${financeTransactions.transactionDate} <= ${b.endDate}`,
            ),
          );
        const spent = spentRows.reduce((s, r) => s + Number(r.amount), 0);
        const limit = Number(b.amount);
        if (limit > 0 && spent >= limit * 0.9) {
          await db.insert(notifications).values({
            userId,
            title: spent >= limit ? `Budget Exceeded: ${b.title}` : `Budget Alert: ${b.title}`,
            message: `You have spent ₹${spent.toLocaleString('en-IN')} of your ₹${limit.toLocaleString('en-IN')} limit.`,
            notificationType: 'finance',
            relatedType: 'budget',
            relatedId: b.id,
            deliveredAt: new Date(),
          });
        }
      }
    }

    res.status(201).json({ success: true, data: { transaction: created } });
  } catch (error) {
    console.error('Create transaction error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to record transaction.' } });
  }
});

router.patch('/transactions/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid transaction ID.' } });
      return;
    }
    const parsed = txSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid transaction update.' } });
      return;
    }
    const userId = req.authUser!.id;
    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(financeTransactions)
        .where(and(eq(financeTransactions.id, id), eq(financeTransactions.userId, userId)))
        .limit(1);
      if (!existing || existing.type === 'transfer') return null;

      // Revert old balance effect
      const oldDelta = existing.type === 'income' ? -Number(existing.amount) : Number(existing.amount);
      await tx
        .update(financeAccounts)
        .set({ currentBalance: sql`${financeAccounts.currentBalance} + ${toMoney(oldDelta)}::numeric`, updatedAt: new Date() })
        .where(and(eq(financeAccounts.id, existing.accountId), eq(financeAccounts.userId, userId)));

      const newAccountId = parsed.data.accountId ?? existing.accountId;
      const newType = parsed.data.type ?? existing.type;
      const newAmount = parsed.data.amount ?? Number(existing.amount);

      const [row] = await tx
        .update(financeTransactions)
        .set({
          accountId: newAccountId,
          categoryId: parsed.data.categoryId !== undefined
            ? (parsed.data.categoryId && isValidUuid(parsed.data.categoryId) ? parsed.data.categoryId : null)
            : existing.categoryId,
          title: parsed.data.title ?? existing.title,
          type: newType,
          amount: toMoney(newAmount),
          description: parsed.data.description ?? existing.description,
          transactionDate: parsed.data.transactionDate ?? existing.transactionDate,
          updatedAt: new Date(),
        })
        .where(and(eq(financeTransactions.id, id), eq(financeTransactions.userId, userId)))
        .returning();

      const newDelta = newType === 'income' ? newAmount : -newAmount;
      await tx
        .update(financeAccounts)
        .set({ currentBalance: sql`${financeAccounts.currentBalance} + ${toMoney(newDelta)}::numeric`, updatedAt: new Date() })
        .where(and(eq(financeAccounts.id, newAccountId), eq(financeAccounts.userId, userId)));

      return row;
    });

    if (!updated) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Editable transaction not found.' } });
      return;
    }
    res.json({ success: true, data: { transaction: updated } });
  } catch (error) {
    console.error('Update transaction error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to update transaction.' } });
  }
});

router.delete('/transactions/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid transaction ID.' } });
      return;
    }
    const userId = req.authUser!.id;
    const deleted = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(financeTransactions)
        .where(and(eq(financeTransactions.id, id), eq(financeTransactions.userId, userId)))
        .limit(1);
      if (!existing) return false;

      if (existing.type === 'transfer' && existing.transferGroupId) {
        const pair = await tx
          .select()
          .from(financeTransactions)
          .where(and(eq(financeTransactions.transferGroupId, existing.transferGroupId), eq(financeTransactions.userId, userId)));
        for (const p of pair) {
          const rev = p.transferDirection === 'out' ? Number(p.amount) : -Number(p.amount);
          await tx
            .update(financeAccounts)
            .set({ currentBalance: sql`${financeAccounts.currentBalance} + ${toMoney(rev)}::numeric`, updatedAt: new Date() })
            .where(and(eq(financeAccounts.id, p.accountId), eq(financeAccounts.userId, userId)));
        }
        await tx
          .delete(financeTransactions)
          .where(and(eq(financeTransactions.transferGroupId, existing.transferGroupId), eq(financeTransactions.userId, userId)));
      } else {
        const rev = existing.type === 'income' ? -Number(existing.amount) : Number(existing.amount);
        await tx
          .update(financeAccounts)
          .set({ currentBalance: sql`${financeAccounts.currentBalance} + ${toMoney(rev)}::numeric`, updatedAt: new Date() })
          .where(and(eq(financeAccounts.id, existing.accountId), eq(financeAccounts.userId, userId)));
        await tx
          .delete(financeTransactions)
          .where(and(eq(financeTransactions.id, id), eq(financeTransactions.userId, userId)));
      }
      return true;
    });

    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Transaction not found.' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete transaction error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete transaction.' } });
  }
});

// ==========================================
// ATOMIC TRANSFERS (Excluded from income/expense)
// ==========================================
router.post('/transfers', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        fromAccountId: z.string().uuid(),
        toAccountId: z.string().uuid(),
        amount: z.coerce.number().positive(),
        transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        description: z.string().max(500).default(''),
      })
      .safeParse(req.body);
    if (!parsed.success || parsed.data.fromAccountId === parsed.data.toAccountId) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Choose two distinct accounts and a positive amount.' } });
      return;
    }

    const userId = req.authUser!.id;
    const amountStr = toMoney(parsed.data.amount);
    const groupId = crypto.randomUUID();

    const result = await db.transaction(async (tx) => {
      const [fromAcct] = await tx
        .select()
        .from(financeAccounts)
        .where(and(eq(financeAccounts.id, parsed.data.fromAccountId), eq(financeAccounts.userId, userId)));
      const [toAcct] = await tx
        .select()
        .from(financeAccounts)
        .where(and(eq(financeAccounts.id, parsed.data.toAccountId), eq(financeAccounts.userId, userId)));

      if (!fromAcct || !toAcct) return null;

      await tx.insert(financeTransactions).values([
        {
          userId,
          accountId: fromAcct.id,
          title: `Transfer to ${toAcct.name}`,
          type: 'transfer',
          amount: amountStr,
          description: parsed.data.description,
          transactionDate: parsed.data.transactionDate,
          transferGroupId: groupId,
          transferDirection: 'out',
        },
        {
          userId,
          accountId: toAcct.id,
          title: `Transfer from ${fromAcct.name}`,
          type: 'transfer',
          amount: amountStr,
          description: parsed.data.description,
          transactionDate: parsed.data.transactionDate,
          transferGroupId: groupId,
          transferDirection: 'in',
        },
      ]);

      await tx
        .update(financeAccounts)
        .set({ currentBalance: sql`${financeAccounts.currentBalance} - ${amountStr}::numeric`, updatedAt: new Date() })
        .where(and(eq(financeAccounts.id, fromAcct.id), eq(financeAccounts.userId, userId)));
      await tx
        .update(financeAccounts)
        .set({ currentBalance: sql`${financeAccounts.currentBalance} + ${amountStr}::numeric`, updatedAt: new Date() })
        .where(and(eq(financeAccounts.id, toAcct.id), eq(financeAccounts.userId, userId)));

      return { groupId };
    });

    if (!result) {
      res.status(404).json({ success: false, error: { code: 'ACCOUNT_NOT_FOUND', message: 'One or both accounts not found.' } });
      return;
    }
    res.status(201).json({ success: true, data: result });
  } catch (error) {
    console.error('Transfer error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to complete transfer.' } });
  }
});

// ==========================================
// BUDGETS
// ==========================================
router.get('/budgets', async (req: AuthRequest, res) => {
  const rows = await db.select().from(budgets).where(eq(budgets.userId, req.authUser!.id));
  res.json({ success: true, data: { budgets: rows } });
});

router.post('/budgets', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        title: z.string().trim().min(1).max(120),
        categoryId: z.string().nullable().optional(),
        budgetType: z.enum(['weekly', 'monthly']).default('monthly'),
        amount: z.coerce.number().positive(),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid budget details.' } });
      return;
    }
    const catId = parsed.data.categoryId && isValidUuid(parsed.data.categoryId) ? parsed.data.categoryId : null;
    const [created] = await db
      .insert(budgets)
      .values({
        userId: req.authUser!.id,
        categoryId: catId,
        title: parsed.data.title,
        budgetType: parsed.data.budgetType,
        amount: toMoney(parsed.data.amount),
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
      })
      .returning();
    res.status(201).json({ success: true, data: { budget: created } });
  } catch (error) {
    console.error('Create budget error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to create budget.' } });
  }
});

router.delete('/budgets/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid ID.' } });
      return;
    }
    const [deleted] = await db
      .delete(budgets)
      .where(and(eq(budgets.id, id), eq(budgets.userId, req.authUser!.id)))
      .returning({ id: budgets.id });
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Budget not found.' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete budget error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete budget.' } });
  }
});

// ==========================================
// SAVINGS GOALS & CONTRIBUTIONS
// ==========================================
router.get('/savings', async (req: AuthRequest, res) => {
  const rows = await db.select().from(savingsGoals).where(eq(savingsGoals.userId, req.authUser!.id));
  res.json({ success: true, data: { savingsGoals: rows } });
});

router.post('/savings', async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        title: z.string().trim().min(1).max(120),
        targetAmount: z.coerce.number().positive(),
        currentAmount: z.coerce.number().min(0).default(0),
        targetDate: z.string().nullable().optional(),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#8b5cf6'),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid savings goal.' } });
      return;
    }
    const status = parsed.data.currentAmount >= parsed.data.targetAmount ? 'completed' : 'active';
    const [created] = await db
      .insert(savingsGoals)
      .values({
        userId: req.authUser!.id,
        title: parsed.data.title,
        targetAmount: toMoney(parsed.data.targetAmount),
        currentAmount: toMoney(parsed.data.currentAmount),
        targetDate: parsed.data.targetDate || null,
        color: parsed.data.color,
        status,
      })
      .returning();
    res.status(201).json({ success: true, data: { goal: created } });
  } catch (error) {
    console.error('Create savings goal error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to create savings goal.' } });
  }
});

router.post('/savings/:id/contribute', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid ID.' } });
      return;
    }
    const parsed = z
      .object({
        amount: z.coerce.number().positive(),
        contributionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(todayStr()),
        accountId: z.string().nullable().optional(),
        note: z.string().max(300).default(''),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid contribution.' } });
      return;
    }
    const userId = req.authUser!.id;
    const amtStr = toMoney(parsed.data.amount);

    const updatedGoal = await db.transaction(async (tx) => {
      const [goal] = await tx
        .select()
        .from(savingsGoals)
        .where(and(eq(savingsGoals.id, id), eq(savingsGoals.userId, userId)))
        .limit(1);
      if (!goal) return null;

      await tx.insert(savingsContributions).values({
        userId,
        goalId: id,
        accountId: parsed.data.accountId && isValidUuid(parsed.data.accountId) ? parsed.data.accountId : null,
        amount: amtStr,
        contributionDate: parsed.data.contributionDate,
        note: parsed.data.note,
      });

      const nextAmount = Number(goal.currentAmount) + parsed.data.amount;
      const [updated] = await tx
        .update(savingsGoals)
        .set({
          currentAmount: toMoney(nextAmount),
          status: nextAmount >= Number(goal.targetAmount) ? 'completed' : 'active',
          updatedAt: new Date(),
        })
        .where(and(eq(savingsGoals.id, id), eq(savingsGoals.userId, userId)))
        .returning();

      return updated;
    });

    if (!updatedGoal) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Savings goal not found.' } });
      return;
    }
    res.status(201).json({ success: true, data: { goal: updatedGoal } });
  } catch (error) {
    console.error('Contribute savings error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to record contribution.' } });
  }
});

router.delete('/savings/:id', async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!isValidUuid(id)) {
      res.status(400).json({ success: false, error: { code: 'BAD_ID', message: 'Invalid ID.' } });
      return;
    }
    const [deleted] = await db
      .delete(savingsGoals)
      .where(and(eq(savingsGoals.id, id), eq(savingsGoals.userId, req.authUser!.id)))
      .returning({ id: savingsGoals.id });
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Savings goal not found.' } });
      return;
    }
    res.json({ success: true, data: { deleted: true } });
  } catch (error) {
    console.error('Delete savings error:', error);
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'Unable to delete savings goal.' } });
  }
});

export default router;
