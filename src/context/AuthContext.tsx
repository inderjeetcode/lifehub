import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { firebaseAuth, firebaseSignOut, signInWithGoogle } from '../lib/firebase.ts';
import { apiRequest, setMemorySessionToken } from '../lib/api.ts';
import type { AuthUser, UserSettingsData } from '../shared/types.ts';
import { useTheme } from './ThemeContext.tsx';

interface AuthContextValue {
  user: AuthUser | null;
  settings: UserSettingsData | null;
  loading: boolean;
  refreshSession: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (payload: {
    fullName: string;
    email: string;
    password: string;
    confirmPassword: string;
  }) => Promise<{ previewVerificationToken?: string }>;
  loginWithGoogle: () => Promise<void>;
  enterDemoMode: () => Promise<void>;
  logout: () => Promise<void>;
  setUser: (u: AuthUser | null) => void;
  setSettings: (s: UserSettingsData | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<UserSettingsData | null>(null);
  const [loading, setLoading] = useState(true);
  const { hydrateTheme } = useTheme();

  const loadSettingsAndUser = useCallback(async () => {
    const me = await apiRequest<{ user: AuthUser }>('/auth/me');
    setUser(me.user);
    try {
      const sRes = await apiRequest<{ settings: UserSettingsData }>('/settings');
      if (sRes.settings) {
        setSettings(sRes.settings);
        hydrateTheme(sRes.settings);
      }
    } catch {
      // ignore if defaults still initializing
    }
  }, [hydrateTheme]);

  const refreshSession = useCallback(async () => {
    try {
      await loadSettingsAndUser();
    } catch {
      setUser(null);
      setSettings(null);
    } finally {
      setLoading(false);
    }
  }, [loadSettingsAndUser]);

  useEffect(() => {
    let active = true;
    const unsub = onAuthStateChanged(firebaseAuth, async (fbUser) => {
      if (!active) return;
      if (fbUser) {
        try {
          await loadSettingsAndUser();
        } catch {
          setUser(null);
        } finally {
          if (active) setLoading(false);
        }
      } else {
        // Attempt restoring cookie-backed PostgreSQL session
        try {
          await loadSettingsAndUser();
        } catch {
          setUser(null);
          setSettings(null);
        } finally {
          if (active) setLoading(false);
        }
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [loadSettingsAndUser]);

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      const data = await apiRequest<{ user: AuthUser; token: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setMemorySessionToken(data.token);
      setUser(data.user);
      const sRes = await apiRequest<{ settings: UserSettingsData }>('/settings');
      setSettings(sRes.settings);
      hydrateTheme(sRes.settings);
    },
    [hydrateTheme],
  );

  const registerWithEmail = useCallback(
    async (payload: {
      fullName: string;
      email: string;
      password: string;
      confirmPassword: string;
    }) => {
      const data = await apiRequest<{
        user: AuthUser;
        token: string;
        previewVerificationToken?: string;
      }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setMemorySessionToken(data.token);
      setUser(data.user);
      const sRes = await apiRequest<{ settings: UserSettingsData }>('/settings');
      setSettings(sRes.settings);
      hydrateTheme(sRes.settings);
      return { previewVerificationToken: data.previewVerificationToken };
    },
    [hydrateTheme],
  );

  const loginWithGoogle = useCallback(async () => {
    await signInWithGoogle();
    setMemorySessionToken(null);
    await loadSettingsAndUser();
  }, [loadSettingsAndUser]);

  const enterDemoMode = useCallback(async () => {
    const data = await apiRequest<{ user: AuthUser; token: string }>('/auth/demo', {
      method: 'POST',
    });
    setMemorySessionToken(data.token);
    setUser(data.user);
    const sRes = await apiRequest<{ settings: UserSettingsData }>('/settings');
    setSettings(sRes.settings);
    hydrateTheme(sRes.settings);
  }, [hydrateTheme]);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // continue clearing local auth state
    }
    setMemorySessionToken(null);
    try {
      await firebaseSignOut();
    } catch {
      // ignore if not firebase signed in
    }
    setUser(null);
    setSettings(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        settings,
        loading,
        refreshSession,
        loginWithEmail,
        registerWithEmail,
        loginWithGoogle,
        enterDemoMode,
        logout,
        setUser,
        setSettings,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
