import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeftRight,
  Download,
  PiggyBank,
  Plus,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiDownloadBlob, apiRequest } from '../lib/api.ts';
import { formatINR, formatShortDate, getTodayIsoDate } from '../shared/constants.ts';
import type {
  BudgetRecord,
  FinanceAccountRecord,
  FinanceCategoryRecord,
  FinanceTransactionRecord,
  SavingsGoalRecord,
} from '../shared/types.ts';
import { EmptyState, ErrorState, GlassCard, LoadingState, Modal, useToast } from '../components/ui/Primitives.tsx';

interface FinanceOverviewData {
  summary: { totalBalance: number; totalIncome: number; totalExpenses: number; savings: number };
  accounts: FinanceAccountRecord[];
  categories: FinanceCategoryRecord[];
  transactions: FinanceTransactionRecord[];
  budgets: BudgetRecord[];
  savingsGoals: SavingsGoalRecord[];
  analytics: {
    monthlyTrend: Array<{ month: string; income: number; expense: number; savings: number }>;
    categorySpending: Array<{ name: string; color: string; value: number }>;
  };
}

type FinanceTab = 'overview' | 'transactions' | 'accounts' | 'budgets' | 'savings' | 'analytics';

export function FinancePage({ refreshKey }: { refreshKey: number }) {
  const { pushToast } = useToast();
  const [data, setData] = useState<FinanceOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<FinanceTab>('overview');

  const [txModal, setTxModal] = useState(false);
  const [transferModal, setTransferModal] = useState(false);
  const [accountModal, setAccountModal] = useState(false);
  const [budgetModal, setBudgetModal] = useState(false);
  const [goalModal, setGoalModal] = useState(false);
  const [contribGoal, setContribGoal] = useState<SavingsGoalRecord | null>(null);

  // Forms
  const [txType, setTxType] = useState<'income' | 'expense'>('expense');
  const [txTitle, setTxTitle] = useState('');
  const [txAmount, setTxAmount] = useState('');
  const [txAccount, setTxAccount] = useState('');
  const [txCategory, setTxCategory] = useState('');
  const [txDate, setTxDate] = useState(getTodayIsoDate());
  const [txDesc, setTxDesc] = useState('');

  const [trFrom, setTrFrom] = useState('');
  const [trTo, setTrTo] = useState('');
  const [trAmount, setTrAmount] = useState('');
  const [trDate, setTrDate] = useState(getTodayIsoDate());
  const [trDesc, setTrDesc] = useState('');

  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<'cash' | 'bank' | 'savings' | 'wallet' | 'custom'>('bank');
  const [accBal, setAccBal] = useState('0');
  const [accColor, setAccColor] = useState('#0ea5e9');

  const [bTitle, setBTitle] = useState('');
  const [bCat, setBCat] = useState('');
  const [bType, setBType] = useState<'weekly' | 'monthly'>('monthly');
  const [bAmount, setBAmount] = useState('');
  const [bStart, setBStart] = useState(`${getTodayIsoDate().slice(0, 7)}-01`);
  const [bEnd, setBEnd] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 1, 0);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });

  const [gTitle, setGTitle] = useState('');
  const [gTarget, setGTarget] = useState('');
  const [gCurrent, setGCurrent] = useState('0');
  const [gDate, setGDate] = useState('');

  const [cAmount, setCAmount] = useState('');
  const [cNote, setCNote] = useState('');

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await apiRequest<FinanceOverviewData>('/finance/overview');
      setData(res);
      if (res.accounts[0] && !txAccount) setTxAccount(res.accounts[0].id);
      if (res.accounts[0] && !trFrom) setTrFrom(res.accounts[0].id);
      if (res.accounts[1] && !trTo) setTrTo(res.accounts[1].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load finance data.');
    } finally {
      setLoading(false);
    }
  }, [txAccount, trFrom, trTo]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const handleAddTx = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/finance/transactions', {
        method: 'POST',
        body: JSON.stringify({
          title: txTitle,
          type: txType,
          amount: Number(txAmount),
          accountId: txAccount,
          categoryId: txCategory || null,
          transactionDate: txDate,
          description: txDesc,
        }),
      });
      pushToast(`${txType === 'income' ? 'Income' : 'Expense'} recorded.`);
      setTxModal(false);
      setTxTitle('');
      setTxAmount('');
      setTxDesc('');
      load();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to record transaction.', 'error');
    }
  };

  const handleTransfer = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/finance/transfers', {
        method: 'POST',
        body: JSON.stringify({
          fromAccountId: trFrom,
          toAccountId: trTo,
          amount: Number(trAmount),
          transactionDate: trDate,
          description: trDesc,
        }),
      });
      pushToast('Transfer completed atomically.');
      setTransferModal(false);
      setTrAmount('');
      setTrDesc('');
      load();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Transfer failed.', 'error');
    }
  };

  const handleAddAccount = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/finance/accounts', {
        method: 'POST',
        body: JSON.stringify({ name: accName, accountType: accType, openingBalance: Number(accBal), color: accColor }),
      });
      pushToast('Account added.');
      setAccountModal(false);
      setAccName('');
      setAccBal('0');
      load();
    } catch {
      pushToast('Unable to add account.', 'error');
    }
  };

  const handleAddBudget = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/finance/budgets', {
        method: 'POST',
        body: JSON.stringify({
          title: bTitle,
          categoryId: bCat || null,
          budgetType: bType,
          amount: Number(bAmount),
          startDate: bStart,
          endDate: bEnd,
        }),
      });
      pushToast('Budget created.');
      setBudgetModal(false);
      setBTitle('');
      setBAmount('');
      load();
    } catch {
      pushToast('Unable to create budget.', 'error');
    }
  };

  const handleAddGoal = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/finance/savings', {
        method: 'POST',
        body: JSON.stringify({
          title: gTitle,
          targetAmount: Number(gTarget),
          currentAmount: Number(gCurrent),
          targetDate: gDate || null,
        }),
      });
      pushToast('Savings goal created.');
      setGoalModal(false);
      setGTitle('');
      setGTarget('');
      setGCurrent('0');
      load();
    } catch {
      pushToast('Unable to create savings goal.', 'error');
    }
  };

  const handleContribute = async (e: FormEvent) => {
    e.preventDefault();
    if (!contribGoal) return;
    try {
      await apiRequest(`/finance/savings/${contribGoal.id}/contribute`, {
        method: 'POST',
        body: JSON.stringify({ amount: Number(cAmount), note: cNote, contributionDate: getTodayIsoDate() }),
      });
      pushToast('Contribution recorded.');
      setContribGoal(null);
      setCAmount('');
      setCNote('');
      load();
    } catch {
      pushToast('Unable to record contribution.', 'error');
    }
  };

  if (loading) return <LoadingState label="Loading finance overview..." />;
  if (error || !data) return <ErrorState message={error || 'Unable to load'} onRetry={load} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Finance Management</h2>
          <p className="text-sm lh-text-muted">All balances and reports in INR (₹) · transfers excluded from income & expense.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => apiDownloadBlob('/finance/transactions/export', 'life-hub-transactions.csv')}
            className="px-3 py-2 rounded-xl lh-glass-control text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => setTransferModal(true)}
            className="px-3 py-2 rounded-xl lh-glass-control text-xs font-medium inline-flex items-center gap-1.5"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" /> Transfer
          </button>
          <button
            type="button"
            onClick={() => setTxModal(true)}
            className="px-4 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> Transaction
          </button>
        </div>
      </div>

      {/* Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <GlassCard>
          <p className="text-xs lh-text-muted">Total Balance</p>
          <div className="text-2xl font-bold font-display tabular-nums mt-1">{formatINR(data.summary.totalBalance)}</div>
        </GlassCard>
        <GlassCard>
          <p className="text-xs lh-text-muted">Monthly Income</p>
          <div className="text-2xl font-bold font-display tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">
            {formatINR(data.summary.totalIncome)}
          </div>
        </GlassCard>
        <GlassCard>
          <p className="text-xs lh-text-muted">Monthly Expenses</p>
          <div className="text-2xl font-bold font-display tabular-nums mt-1 text-rose-600 dark:text-rose-400">
            {formatINR(data.summary.totalExpenses)}
          </div>
        </GlassCard>
        <GlassCard>
          <p className="text-xs lh-text-muted">Net Savings</p>
          <div className="text-2xl font-bold font-display tabular-nums mt-1">
            {formatINR(data.summary.savings)}
          </div>
        </GlassCard>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl lh-glass-tile overflow-x-auto w-fit max-w-full">
        {([
          { id: 'overview', label: 'Overview' },
          { id: 'transactions', label: 'Transactions' },
          { id: 'accounts', label: 'Accounts' },
          { id: 'budgets', label: 'Budgets' },
          { id: 'savings', label: 'Savings Goals' },
          { id: 'analytics', label: 'Analytics' },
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

      {(tab === 'overview' || tab === 'analytics') && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <GlassCard className="lg:col-span-2">
            <h3 className="text-base font-semibold mb-1">Income vs Expenses</h3>
            <p className="text-xs lh-text-muted mb-4">6-month cashflow history (INR)</p>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.analytics.monthlyTrend} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--lh-text-muted)' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: 'var(--lh-text-muted)' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(v) => formatINR(Number(v))}
                    contentStyle={{
                      backgroundColor: 'var(--lh-surface-tooltip)',
                      backdropFilter: 'blur(18px) saturate(1.4)',
                      borderColor: 'var(--lh-border)',
                      borderRadius: '14px',
                      boxShadow: 'var(--lh-shadow-elevated)',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="income" name="Income" fill="#10b981" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="expense" name="Expenses" fill="#f43f5e" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </GlassCard>

          <GlassCard>
            <h3 className="text-base font-semibold mb-1">Category Spending</h3>
            <p className="text-xs lh-text-muted mb-4">Current month breakdown</p>
            {data.analytics.categorySpending.length === 0 ? (
              <p className="text-xs lh-text-muted py-12 text-center">Record expenses to view breakdown.</p>
            ) : (
              <>
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={data.analytics.categorySpending} dataKey="value" nameKey="name" innerRadius={42} outerRadius={68} paddingAngle={2}>
                        {data.analytics.categorySpending.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(v) => formatINR(Number(v))}
                        contentStyle={{
                          backgroundColor: 'var(--lh-surface-tooltip)',
                          backdropFilter: 'blur(18px) saturate(1.4)',
                          borderColor: 'var(--lh-border)',
                          borderRadius: '14px',
                          boxShadow: 'var(--lh-shadow-elevated)',
                          fontSize: '12px',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-1.5 mt-2">
                  {data.analytics.categorySpending.slice(0, 5).map((c) => (
                    <div key={c.name} className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 truncate">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                        <span className="truncate">{c.name}</span>
                      </span>
                      <span className="font-semibold tabular-nums">{formatINR(c.value)}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </GlassCard>

          {tab === 'analytics' && (
            <GlassCard className="lg:col-span-3">
              <h3 className="text-base font-semibold mb-1">Savings Trend</h3>
              <p className="text-xs lh-text-muted mb-4">Net savings per month (Income minus Expenses)</p>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.analytics.monthlyTrend} margin={{ top: 8, right: 16, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--lh-text-muted)' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--lh-text-muted)' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      formatter={(v) => formatINR(Number(v))}
                      contentStyle={{
                        backgroundColor: 'var(--lh-surface-tooltip)',
                        backdropFilter: 'blur(18px) saturate(1.4)',
                        borderColor: 'var(--lh-border)',
                        borderRadius: '14px',
                        boxShadow: 'var(--lh-shadow-elevated)',
                        fontSize: '12px',
                      }}
                    />
                    <Line type="monotone" dataKey="savings" name="Net Savings" stroke="#8b5cf6" strokeWidth={2.5} dot={{ r: 4 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </GlassCard>
          )}
        </div>
      )}

      {(tab === 'overview' || tab === 'transactions') && (
        <GlassCard className="!p-0 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b lh-border">
            <h3 className="text-base font-semibold">{tab === 'overview' ? 'Recent Transactions' : 'All Transactions'}</h3>
            <span className="text-xs lh-text-muted tabular-nums">{data.transactions.length} records</span>
          </div>
          {data.transactions.length === 0 ? (
            <EmptyState
              icon={<Wallet className="w-6 h-6" />}
              title="No transactions yet"
              description="Add an account first, then record your income, expenses, or transfers."
              actionLabel="Add Transaction"
              onAction={() => setTxModal(true)}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b lh-border text-left text-xs lh-text-muted">
                    <th className="py-3 px-5 font-medium">Transaction</th>
                    <th className="py-3 px-4 font-medium">Account</th>
                    <th className="py-3 px-4 font-medium">Category</th>
                    <th className="py-3 px-4 font-medium">Date</th>
                    <th className="py-3 px-4 font-medium text-right">Amount</th>
                    <th className="py-3 px-4 font-medium w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y lh-border">
                  {(tab === 'overview' ? data.transactions.slice(0, 8) : data.transactions).map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-500/5 transition-colors">
                      <td className="py-3 px-5">
                        <div className="flex items-center gap-2.5">
                          {tx.type === 'income' && <TrendingUp className="w-4 h-4 text-emerald-500 shrink-0" />}
                          {tx.type === 'expense' && <TrendingDown className="w-4 h-4 text-rose-500 shrink-0" />}
                          {tx.type === 'transfer' && <ArrowLeftRight className="w-4 h-4 text-sky-500 shrink-0" />}
                          <span className="font-medium">{tx.title}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs lh-text-muted">{tx.accountName}</td>
                      <td className="py-3 px-4 text-xs lh-text-muted">{tx.type === 'transfer' ? 'Transfer' : (tx.categoryName ?? 'Uncategorized')}</td>
                      <td className="py-3 px-4 text-xs lh-text-muted tabular-nums whitespace-nowrap">{formatShortDate(tx.transactionDate)}</td>
                      <td
                        className={`py-3 px-4 text-right font-semibold tabular-nums whitespace-nowrap ${
                          tx.type === 'income'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : tx.type === 'expense'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'lh-text-muted'
                        }`}
                      >
                        {tx.type === 'income' ? '+' : tx.type === 'expense' ? '−' : tx.transferDirection === 'out' ? '→ ' : '← '}
                        {formatINR(tx.amount)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/finance/transactions/${tx.id}`, { method: 'DELETE' });
                            pushToast('Transaction deleted and balance updated.');
                            load();
                          }}
                          className="p-1.5 lh-text-muted hover:text-rose-500"
                          aria-label="Delete transaction"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      )}

      {tab === 'accounts' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button type="button" onClick={() => setAccountModal(true)} className="px-4 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> New Account
            </button>
          </div>
          {data.accounts.length === 0 ? (
            <GlassCard>
              <EmptyState icon={<Wallet className="w-6 h-6" />} title="No accounts yet" description="Add your Cash, Bank, Savings, or Digital Wallet accounts." actionLabel="Add Account" onAction={() => setAccountModal(true)} />
            </GlassCard>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {data.accounts.map((a) => (
                <GlassCard key={a.id} className="flex flex-col justify-between gap-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs lh-text-muted capitalize">{a.accountType} · {a.currency}</div>
                      <h3 className="text-base font-semibold mt-0.5">{a.name}</h3>
                    </div>
                    <span className="w-3 h-3 rounded-full shrink-0 mt-1" style={{ backgroundColor: a.color }} />
                  </div>
                  <div className="flex items-end justify-between">
                    <div className="text-2xl font-bold font-display tabular-nums">{formatINR(a.currentBalance)}</div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/finance/accounts/${a.id}`, { method: 'DELETE' });
                        load();
                      }}
                      className="p-1.5 lh-text-muted hover:text-rose-500"
                      aria-label="Delete account"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </GlassCard>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'budgets' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button type="button" onClick={() => setBudgetModal(true)} className="px-4 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> New Budget
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.budgets.map((b) => {
              const limit = Number(b.amount);
              const pct = limit > 0 ? Math.min(100, Math.round((b.spent / limit) * 100)) : 0;
              const over = b.spent > limit;
              return (
                <GlassCard key={b.id}>
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div>
                      <h3 className="text-base font-semibold">{b.title}</h3>
                      <p className="text-xs lh-text-muted capitalize">
                        {b.budgetType} · {b.categoryName} · {formatShortDate(b.startDate)} – {formatShortDate(b.endDate)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/finance/budgets/${b.id}`, { method: 'DELETE' });
                        load();
                      }}
                      className="p-1.5 lh-text-muted hover:text-rose-500"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex items-baseline justify-between text-sm tabular-nums mb-2">
                    <span className="font-semibold">{formatINR(b.spent)} spent</span>
                    <span className={over ? 'text-rose-500 font-medium' : 'lh-text-muted'}>
                      {over ? `${formatINR(b.spent - limit)} over` : `${formatINR(b.remaining)} left`}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-500/15 overflow-hidden">
                    <div className={`h-full rounded-full ${over ? 'bg-rose-500' : pct >= 85 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} />
                  </div>
                </GlassCard>
              );
            })}
            {data.budgets.length === 0 && (
              <GlassCard className="md:col-span-2">
                <EmptyState icon={<Wallet className="w-6 h-6" />} title="No budgets created" description="Set weekly or monthly spending limits by category." actionLabel="Create Budget" onAction={() => setBudgetModal(true)} />
              </GlassCard>
            )}
          </div>
        </div>
      )}

      {tab === 'savings' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button type="button" onClick={() => setGoalModal(true)} className="px-4 py-2 rounded-xl lh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5">
              <Plus className="w-4 h-4" /> New Savings Goal
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.savingsGoals.map((g) => {
              const cur = Number(g.currentAmount);
              const tgt = Number(g.targetAmount);
              const pct = tgt > 0 ? Math.min(100, Math.round((cur / tgt) * 100)) : 0;
              return (
                <GlassCard key={g.id}>
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div>
                      <h3 className="text-base font-semibold">{g.title}</h3>
                      <p className="text-xs lh-text-muted">
                        Target {formatINR(tgt)} {g.targetDate ? `· by ${formatShortDate(g.targetDate)}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/finance/savings/${g.id}`, { method: 'DELETE' });
                        load();
                      }}
                      className="p-1.5 lh-text-muted hover:text-rose-500"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex items-baseline justify-between text-sm tabular-nums mb-2">
                    <span className="font-bold">{formatINR(cur)}</span>
                    <span className="lh-text-muted">{pct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-500/15 overflow-hidden mb-4">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: g.color }} />
                  </div>
                  <button
                    type="button"
                    onClick={() => setContribGoal(g)}
                    className="w-full py-2 rounded-xl lh-glass-control text-xs font-semibold"
                  >
                    Add Contribution
                  </button>
                </GlassCard>
              );
            })}
            {data.savingsGoals.length === 0 && (
              <GlassCard className="md:col-span-2">
                <EmptyState icon={<PiggyBank className="w-6 h-6" />} title="No savings goals yet" description="Create a savings target and log contributions over time." actionLabel="Create Goal" onAction={() => setGoalModal(true)} />
              </GlassCard>
            )}
          </div>
        </div>
      )}

      {/* Modals */}
      <Modal open={txModal} onClose={() => setTxModal(false)} title="Record Transaction">
        <form onSubmit={handleAddTx} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl lh-glass-tile">
            <button type="button" onClick={() => setTxType('expense')} className={`py-2 rounded-lg text-xs font-semibold ${txType === 'expense' ? 'bg-rose-500 text-white' : 'lh-text-muted'}`}>
              Expense
            </button>
            <button type="button" onClick={() => setTxType('income')} className={`py-2 rounded-lg text-xs font-semibold ${txType === 'income' ? 'bg-emerald-500 text-white' : 'lh-text-muted'}`}>
              Income
            </button>
          </div>
          <input type="text" required value={txTitle} onChange={(e) => setTxTitle(e.target.value)} placeholder="Title" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input type="number" step="0.01" min="0.01" required value={txAmount} onChange={(e) => setTxAmount(e.target.value)} placeholder="Amount (₹)" className="lh-input rounded-xl px-3.5 py-2.5 text-sm font-mono-num" />
            <input type="date" required value={txDate} onChange={(e) => setTxDate(e.target.value)} className="lh-input rounded-xl px-3.5 py-2.5 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <select required value={txAccount} onChange={(e) => setTxAccount(e.target.value)} className="lh-input rounded-xl px-3 py-2.5 text-sm">
              <option value="">Select account</option>
              {data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <select value={txCategory} onChange={(e) => setTxCategory(e.target.value)} className="lh-input rounded-xl px-3 py-2.5 text-sm">
              <option value="">Uncategorized</option>
              {data.categories.filter((c) => c.categoryType === txType).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <textarea rows={2} value={txDesc} onChange={(e) => setTxDesc(e.target.value)} placeholder="Description (optional)" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="flex justify-end gap-2 pt-2">
            <button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Save Transaction</button>
          </div>
        </form>
      </Modal>

      <Modal open={transferModal} onClose={() => setTransferModal(false)} title="Transfer Between Accounts">
        <form onSubmit={handleTransfer} className="space-y-3.5">
          <p className="text-xs lh-text-muted">Transfers move money between your accounts without inflating income or expenses.</p>
          <div className="grid grid-cols-2 gap-3">
            <select required value={trFrom} onChange={(e) => setTrFrom(e.target.value)} className="lh-input rounded-xl px-3 py-2.5 text-sm">
              <option value="">From account</option>
              {data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <select required value={trTo} onChange={(e) => setTrTo(e.target.value)} className="lh-input rounded-xl px-3 py-2.5 text-sm">
              <option value="">To account</option>
              {data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input type="number" step="0.01" min="0.01" required value={trAmount} onChange={(e) => setTrAmount(e.target.value)} placeholder="Amount (₹)" className="lh-input rounded-xl px-3.5 py-2.5 text-sm font-mono-num" />
            <input type="date" required value={trDate} onChange={(e) => setTrDate(e.target.value)} className="lh-input rounded-xl px-3.5 py-2.5 text-sm" />
          </div>
          <input type="text" value={trDesc} onChange={(e) => setTrDesc(e.target.value)} placeholder="Description (optional)" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="flex justify-end gap-2 pt-2">
            <button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Transfer Money</button>
          </div>
        </form>
      </Modal>

      <Modal open={accountModal} onClose={() => setAccountModal(false)} title="Add Finance Account">
        <form onSubmit={handleAddAccount} className="space-y-3.5">
          <input type="text" required value={accName} onChange={(e) => setAccName(e.target.value)} placeholder="Account name (e.g., HDFC Savings)" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <select value={accType} onChange={(e) => setAccType(e.target.value as typeof accType)} className="lh-input rounded-xl px-3 py-2.5 text-sm">
              <option value="bank">Bank Account</option>
              <option value="savings">Savings Account</option>
              <option value="cash">Cash</option>
              <option value="wallet">Digital Wallet</option>
              <option value="custom">Custom</option>
            </select>
            <input type="number" step="0.01" value={accBal} onChange={(e) => setAccBal(e.target.value)} placeholder="Opening Balance (₹)" className="lh-input rounded-xl px-3.5 py-2.5 text-sm font-mono-num" />
          </div>
          <div className="flex items-center gap-2">
            {['#0ea5e9', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899'].map((col) => (
              <button key={col} type="button" onClick={() => setAccColor(col)} className={`w-7 h-7 rounded-full ${accColor === col ? 'ring-2 ring-offset-2 ring-slate-500' : ''}`} style={{ backgroundColor: col }} />
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Create Account</button>
          </div>
        </form>
      </Modal>

      <Modal open={budgetModal} onClose={() => setBudgetModal(false)} title="Create Budget">
        <form onSubmit={handleAddBudget} className="space-y-3.5">
          <input type="text" required value={bTitle} onChange={(e) => setBTitle(e.target.value)} placeholder="Budget title" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <select value={bType} onChange={(e) => setBType(e.target.value as 'weekly' | 'monthly')} className="lh-input rounded-xl px-3 py-2.5 text-sm">
              <option value="monthly">Monthly</option>
              <option value="weekly">Weekly</option>
            </select>
            <input type="number" step="0.01" min="1" required value={bAmount} onChange={(e) => setBAmount(e.target.value)} placeholder="Limit (₹)" className="lh-input rounded-xl px-3.5 py-2.5 text-sm font-mono-num" />
          </div>
          <select value={bCat} onChange={(e) => setBCat(e.target.value)} className="lh-input w-full rounded-xl px-3 py-2.5 text-sm">
            <option value="">All expense categories</option>
            {data.categories.filter((c) => c.categoryType === 'expense').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input type="date" required value={bStart} onChange={(e) => setBStart(e.target.value)} className="lh-input rounded-xl px-3 py-2.5 text-sm" />
            <input type="date" required value={bEnd} onChange={(e) => setBEnd(e.target.value)} className="lh-input rounded-xl px-3 py-2.5 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Save Budget</button>
          </div>
        </form>
      </Modal>

      <Modal open={goalModal} onClose={() => setGoalModal(false)} title="Create Savings Goal">
        <form onSubmit={handleAddGoal} className="space-y-3.5">
          <input type="text" required value={gTitle} onChange={(e) => setGTitle(e.target.value)} placeholder="Goal name" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input type="number" step="0.01" min="1" required value={gTarget} onChange={(e) => setGTarget(e.target.value)} placeholder="Target (₹)" className="lh-input rounded-xl px-3.5 py-2.5 text-sm font-mono-num" />
            <input type="number" step="0.01" min="0" value={gCurrent} onChange={(e) => setGCurrent(e.target.value)} placeholder="Saved so far (₹)" className="lh-input rounded-xl px-3.5 py-2.5 text-sm font-mono-num" />
          </div>
          <input type="date" value={gDate} onChange={(e) => setGDate(e.target.value)} className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="flex justify-end gap-2 pt-2">
            <button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Save Goal</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(contribGoal)} onClose={() => setContribGoal(null)} title={`Contribute to ${contribGoal?.title || ''}`}>
        <form onSubmit={handleContribute} className="space-y-3.5">
          <input type="number" step="0.01" min="1" required value={cAmount} onChange={(e) => setCAmount(e.target.value)} placeholder="Contribution amount (₹)" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono-num" />
          <input type="text" value={cNote} onChange={(e) => setCNote(e.target.value)} placeholder="Note (optional)" className="lh-input w-full rounded-xl px-3.5 py-2.5 text-sm" />
          <div className="flex justify-end gap-2 pt-2">
            <button type="submit" className="px-5 py-2 rounded-xl lh-btn-primary text-sm font-semibold">Add Contribution</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
