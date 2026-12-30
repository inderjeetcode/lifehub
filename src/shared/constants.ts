export type NavRoute =
  | 'dashboard'
  | 'tasks'
  | 'task-detail'
  | 'calendar'
  | 'finance'
  | 'health'
  | 'study'
  | 'analytics'
  | 'notifications'
  | 'goals'
  | 'files'
  | 'profile'
  | 'settings'
  | 'more';

export type ThemeMode = 'light' | 'dark' | 'system' | 'custom';

export interface ThemeTokens {
  themeMode: ThemeMode;
  themePreset: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
  cardColor: string;
  textColor: string;
  sidebarColor: string;
  buttonColor: string;
  borderColor: string;
  glassmorphismEnabled?: boolean;
}

export interface ThemePreset {
  id: string;
  name: string;
  description: string;
  mode: 'light' | 'dark';
  tokens: Omit<ThemeTokens, 'themeMode' | 'themePreset' | 'glassmorphismEnabled'>;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'ocean',
    name: 'Cyan Mist',
    description: 'Airy pastel cyan and emerald glass surfaces.',
    mode: 'light',
    tokens: {
      primaryColor: '#0ea5e9',
      secondaryColor: '#10b981',
      accentColor: '#8b5cf6',
      backgroundColor: '#f1f6fb',
      cardColor: '#ffffff',
      textColor: '#0f172a',
      sidebarColor: '#ffffff',
      buttonColor: '#0284c7',
      borderColor: '#dde6f0',
    },
  },
  {
    id: 'botanical',
    name: 'Fresh Mint',
    description: 'Calm light green wellness palette with crisp slate ink.',
    mode: 'light',
    tokens: {
      primaryColor: '#10b981',
      secondaryColor: '#06b6d4',
      accentColor: '#6366f1',
      backgroundColor: '#f1f8f5',
      cardColor: '#ffffff',
      textColor: '#0f231d',
      sidebarColor: '#f9fdfb',
      buttonColor: '#059669',
      borderColor: '#d7ebe2',
    },
  },
  {
    id: 'iris',
    name: 'Soft Lavender',
    description: 'Pastel purple and cool blue calm editorial canvas.',
    mode: 'light',
    tokens: {
      primaryColor: '#7c3aed',
      secondaryColor: '#0ea5e9',
      accentColor: '#10b981',
      backgroundColor: '#f4f3fb',
      cardColor: '#ffffff',
      textColor: '#1e1b33',
      sidebarColor: '#faf9fe',
      buttonColor: '#6d28d9',
      borderColor: '#e2dff2',
    },
  },
  {
    id: 'midnight',
    name: 'Deep Slate',
    description: 'Focused dark glass canvas with bright cyan accents.',
    mode: 'dark',
    tokens: {
      primaryColor: '#38bdf8',
      secondaryColor: '#34d399',
      accentColor: '#a78bfa',
      backgroundColor: '#0b1120',
      cardColor: '#111a2e',
      textColor: '#f1f5f9',
      sidebarColor: '#0d1526',
      buttonColor: '#0ea5e9',
      borderColor: '#23314f',
    },
  },
  {
    id: 'graphite',
    name: 'Nordic Night',
    description: 'Subdued charcoal surfaces with emerald and indigo highlights.',
    mode: 'dark',
    tokens: {
      primaryColor: '#34d399',
      secondaryColor: '#38bdf8',
      accentColor: '#818cf8',
      backgroundColor: '#101418',
      cardColor: '#181e24',
      textColor: '#edf2f7',
      sidebarColor: '#13181e',
      buttonColor: '#10b981',
      borderColor: '#29323c',
    },
  },
];

export type WidgetType =
  | 'todays_tasks'
  | 'completed_tasks'
  | 'upcoming_events'
  | 'productivity_overview'
  | 'finance_overview'
  | 'health_overview'
  | 'study_progress'
  | 'weekly_goals'
  | 'daily_activity';

export interface WidgetMeta {
  type: WidgetType;
  title: string;
  description: string;
  defaultSize: 'small' | 'medium' | 'large';
}

export const ALL_WIDGETS: WidgetMeta[] = [
  { type: 'todays_tasks', title: "Today's Tasks", description: 'Tasks due today and overdue priorities.', defaultSize: 'medium' },
  { type: 'completed_tasks', title: 'Completed Tasks', description: 'Recent finished tasks and completion rate.', defaultSize: 'small' },
  { type: 'upcoming_events', title: 'Upcoming Events', description: 'Schedule and reminders for the next 7 days.', defaultSize: 'medium' },
  { type: 'productivity_overview', title: 'Productivity Overview', description: 'Daily task completion trend chart.', defaultSize: 'large' },
  { type: 'finance_overview', title: 'Finance Overview', description: 'Total balance, monthly income, expenses, and savings in INR.', defaultSize: 'medium' },
  { type: 'health_overview', title: 'Health Overview', description: 'Steps, water intake, sleep, and calories logged today.', defaultSize: 'medium' },
  { type: 'study_progress', title: 'Study Progress', description: 'Active courses and completed Pomodoro focus time.', defaultSize: 'medium' },
  { type: 'weekly_goals', title: 'Weekly Goals', description: 'Progress bars for your active personal goals.', defaultSize: 'small' },
  { type: 'daily_activity', title: 'Daily Activity', description: 'Combined snapshot of logged records across modules.', defaultSize: 'large' },
];

export function formatINR(amount: number | string, compact = false): string {
  const num = typeof amount === 'string' ? Number.parseFloat(amount) : amount;
  if (!Number.isFinite(num)) return '₹0';
  if (compact && Math.abs(num) >= 100000) {
    return `₹${(num / 100000).toFixed(2)}L`;
  }
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: num % 1 === 0 ? 0 : 2,
  }).format(num);
}

export function getGreeting(hour = new Date().getHours()): string {
  if (hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';
  return 'Good Evening';
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatShortDate(dateStr?: string | null): string {
  if (!dateStr) return 'No date';
  const parts = dateStr.split('T')[0].split('-');
  if (parts.length !== 3) return dateStr;
  const dt = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
