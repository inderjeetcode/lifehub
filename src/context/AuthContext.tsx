import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { firebaseAuth, firebaseSignOut, signInWithGoogle } from '../lib/firebase.ts';
import { apiRequest, setMemorySessionToken } from '../lib/api.ts';
import type { AuthUser, UserSettingsData } from '../shared/types.ts';
import { useTheme } from './ThemeContext.tsx';

interface AuthContextValue {
  user: AuthUser | null;
  firebaseUser: FirebaseUser | null;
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
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [settings, setSettings] = useState<UserSettingsData | null>(null);
  const [loading, setLoading] = useState(true);
  const { hydrateTheme } = useTheme();
  const reqSeqRef = useRef(0);
  const loggingOutRef = useRef(false);

  const loadSettingsAndUser = useCallback(
    async (explicitToken?: string | null) => {
      const seq = ++reqSeqRef.current;
      const me = await apiRequest<{ user?: AuthUser | null }>('/auth/me', {
        bearerToken: explicitToken ?? null,
      });

      const resolvedUser = me?.user ?? null;
      if (!resolvedUser) {
        throw new Error('Authentication response did not include user details.');
      }

      if (seq !== reqSeqRef.current) return null;
      setUser(resolvedUser);

      try {
        const sRes = await apiRequest<{ settings?: UserSettingsData | null }>('/settings', {
          bearerToken: explicitToken ?? null,
        });
        if (seq === reqSeqRef.current && sRes?.settings) {
          setSettings(sRes.settings);
          hydrateTheme(sRes.settings);
        }
      } catch {
        // Ignore if user settings defaults are still initializing
      }

      return resolvedUser;
    },
    [hydrateTheme],
  );

  const refreshSession = useCallback(async () => {
    try {
      const fbUser = firebaseAuth?.currentUser ?? null;
      const idToken = fbUser ? await fbUser.getIdToken().catch(() => null) : null;
      await loadSettingsAndUser(idToken);
    } catch {
      setUser(null);
      setSettings(null);
    } finally {
      setLoading(false);
    }
  }, [loadSettingsAndUser]);

  useEffect(() => {
    let active = true;

    const restoreSessionFromServer = async (fbUser: FirebaseUser | null) => {
      if (!active || loggingOutRef.current) return;
      try {
        const idToken = fbUser ? await fbUser.getIdToken().catch(() => null) : null;
        if (!active) return;
        await loadSettingsAndUser(idToken);
      } catch {
        if (!active) return;
        setUser(null);
        setSettings(null);
      } finally {
        if (active) setLoading(false);
      }
    };

    if (!firebaseAuth) {
      // Fallback safely when Firebase client auth is unavailable
      void restoreSessionFromServer(null);
      return () => {
        active = false;
      };
    }

    const unsub = onAuthStateChanged(
      firebaseAuth,
      (fbUser) => {
        if (!active) return;
        setFirebaseUser(fbUser ?? null);
        if (loggingOutRef.current) {
          setLoading(false);
          return;
        }
        void restoreSessionFromServer(fbUser ?? null);
      },
      () => {
        if (!active) return;
        setFirebaseUser(null);
        setUser(null);
        setSettings(null);
        setLoading(false);
      },
    );

    return () => {
      active = false;
      unsub();
    };
  }, [loadSettingsAndUser]);

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      const data = await apiRequest<{ user?: AuthUser | null; token?: string | null }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      if (!data?.user || !data?.token) {
        throw new Error('Unable to sign in: invalid response from server.');
      }
      reqSeqRef.current++;
      setMemorySessionToken(data.token);
      setUser(data.user);
      try {
        const sRes = await apiRequest<{ settings?: UserSettingsData | null }>('/settings', {
          bearerToken: data.token,
        });
        if (sRes?.settings) {
          setSettings(sRes.settings);
          hydrateTheme(sRes.settings);
        }
      } catch {
        // Proceed even if settings fail to load immediately
      }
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
        user?: AuthUser | null;
        token?: string | null;
        previewVerificationToken?: string;
      }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!data?.user || !data?.token) {
        throw new Error('Unable to create account: invalid response from server.');
      }
      reqSeqRef.current++;
      setMemorySessionToken(data.token);
      setUser(data.user);
      try {
        const sRes = await apiRequest<{ settings?: UserSettingsData | null }>('/settings', {
          bearerToken: data.token,
        });
        if (sRes?.settings) {
          setSettings(sRes.settings);
          hydrateTheme(sRes.settings);
        }
      } catch {
        // Proceed even if settings fail to load immediately
      }
      return { previewVerificationToken: data.previewVerificationToken };
    },
    [hydrateTheme],
  );

  const loginWithGoogle = useCallback(async () => {
    const credential = await signInWithGoogle();
    const fbUser = credential?.user ?? null;
    if (!fbUser) {
      throw new Error('Google sign-in did not return a user account.');
    }
    setFirebaseUser(fbUser);
    setMemorySessionToken(null);
    const idToken = await fbUser.getIdToken();
    await loadSettingsAndUser(idToken);
  }, [loadSettingsAndUser]);

  const enterDemoMode = useCallback(async () => {
    const data = await apiRequest<{ user?: AuthUser | null; token?: string | null }>('/auth/demo', {
      method: 'POST',
    });
    if (!data?.user || !data?.token) {
      throw new Error('Unable to enter demo workspace: invalid response from server.');
    }
    reqSeqRef.current++;
    setMemorySessionToken(data.token);
    setUser(data.user);
    try {
      const sRes = await apiRequest<{ settings?: UserSettingsData | null }>('/settings', {
        bearerToken: data.token,
      });
      if (sRes?.settings) {
        setSettings(sRes.settings);
        hydrateTheme(sRes.settings);
      }
    } catch {
      // Proceed even if settings fail to load immediately
    }
  }, [hydrateTheme]);

  const logout = useCallback(async () => {
    loggingOutRef.current = true;
    reqSeqRef.current++;
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // continue clearing local auth state
    }
    setMemorySessionToken(null);
    try {
      await firebaseSignOut();
    } catch {
      // ignore if not signed in via Firebase
    }
    setFirebaseUser(null);
    setUser(null);
    setSettings(null);
    setLoading(false);
    loggingOutRef.current = false;
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        firebaseUser,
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

