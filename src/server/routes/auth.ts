import { Router } from 'express';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db, isDatabaseError, isDatabaseUnconfiguredError } from '../../db/index.ts';
import {
  passwordResetTokens,
  userSessions,
  users,
  verificationTokens,
} from '../../db/schema.ts';
import {
  checkRateLimit,
  generateOpaqueToken,
  getSessionExpiryDate,
  hashPassword,
  hashToken,
  SESSION_COOKIE_NAME,
  verifyPassword,
} from '../../lib/security.ts';
import { ensureUserDefaults, seedDemoDataForUser } from '../../lib/bootstrap-user.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';

const router = Router();

function sendAuthRouteError(
  res: import('express').Response,
  error: unknown,
  label: string,
  fallbackMessage: string,
) {
  if (isDatabaseError(error)) {
    const isUnconfigured = isDatabaseUnconfiguredError(error);
    console.error(`${label} (DB):`, (error as { code?: string })?.code ?? (error as Error)?.message);
    res.status(503).json({
      success: false,
      error: {
        code: isUnconfigured ? 'DATABASE_NOT_CONFIGURED' : 'DATABASE_UNAVAILABLE',
        message: isUnconfigured
          ? 'Database is not configured. Set a valid Neon PostgreSQL DATABASE_URL in server environment variables.'
          : 'Database connection timed out. Please verify your database settings and try again.',
      },
    });
    return;
  }
  console.error(`${label}:`, error);
  res.status(500).json({
    success: false,
    error: { code: 'SERVER_ERROR', message: fallbackMessage },
  });
}

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(120),
  email: z.string().trim().toLowerCase().email('Please enter a valid email address.'),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
  confirmPassword: z.string().optional(),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1, 'Password is required.'),
});

function setSessionCookie(res: import('express').Response, rawToken: string, expiresAt: Date) {
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    expires: expiresAt,
    path: '/',
  });
}

function serializeUser(u: {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  emailVerifiedAt: Date | null;
  isDemo: boolean;
  createdAt: Date;
  passwordHash?: string | null;
}) {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    avatarUrl: u.avatarUrl,
    emailVerifiedAt: u.emailVerifiedAt ? u.emailVerifiedAt.toISOString() : null,
    isDemo: u.isDemo,
    createdAt: u.createdAt.toISOString(),
    hasPassword: Boolean(u.passwordHash),
  };
}

async function createSession(userId: string, userAgent = '') {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawToken);
  const expiresAt = getSessionExpiryDate();
  await db.insert(userSessions).values({
    userId,
    tokenHash,
    expiresAt,
    userAgent: userAgent.slice(0, 300),
  });
  return { rawToken, expiresAt };
}

router.post('/register', async (req, res) => {
  try {
    const ipKey = `reg:${req.ip || 'unknown'}`;
    if (!checkRateLimit(ipKey, 15, 60_000)) {
      res.status(429).json({
        success: false,
        error: { code: 'RATE_LIMITED', message: 'Too many registration attempts. Try again shortly.' },
      });
      return;
    }

    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Invalid registration data.' },
      });
      return;
    }

    if (parsed.data.confirmPassword !== undefined && parsed.data.confirmPassword !== parsed.data.password) {
      res.status(422).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Passwords do not match.' },
      });
      return;
    }

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, parsed.data.email))
      .limit(1);

    if (existing.length > 0) {
      res.status(409).json({
        success: false,
        error: { code: 'EMAIL_EXISTS', message: 'An account with this email already exists.' },
      });
      return;
    }

    const passwordHash = hashPassword(parsed.data.password);
    const [newUser] = await db
      .insert(users)
      .values({
        fullName: parsed.data.fullName,
        email: parsed.data.email,
        passwordHash,
        isDemo: false,
      })
      .returning();

    if (!newUser) {
      throw new Error('User creation failed');
    }

    await ensureUserDefaults(newUser.id);

    // Create email verification token
    const verifyToken = generateOpaqueToken(24);
    await db.insert(verificationTokens).values({
      userId: newUser.id,
      tokenHash: hashToken(verifyToken),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    const { rawToken, expiresAt } = await createSession(newUser.id, req.headers['user-agent'] || '');
    setSessionCookie(res, rawToken, expiresAt);

    const emailProviderConfigured = Boolean(process.env['RESEND_API_KEY'] || process.env['SMTP_HOST']);

    res.status(201).json({
      success: true,
      data: {
        user: serializeUser(newUser),
        token: rawToken,
        emailVerificationSent: emailProviderConfigured,
        // Surface preview verification token ONLY when no SMTP/Resend provider is configured
        ...(emailProviderConfigured ? {} : { previewVerificationToken: verifyToken }),
      },
    });
  } catch (error) {
    sendAuthRouteError(res, error, 'Register error', 'Unable to create account right now.');
  }
});

router.post('/login', async (req, res) => {
  try {
    const ipKey = `login:${req.ip || 'unknown'}`;
    if (!checkRateLimit(ipKey, 25, 60_000)) {
      res.status(429).json({
        success: false,
        error: { code: 'RATE_LIMITED', message: 'Too many login attempts. Try again shortly.' },
      });
      return;
    }

    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(422).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Please enter a valid email and password.' },
      });
      return;
    }

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, parsed.data.email))
      .limit(1);

    if (!user || !user.passwordHash || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' },
      });
      return;
    }

    await ensureUserDefaults(user.id);
    const { rawToken, expiresAt } = await createSession(user.id, req.headers['user-agent'] || '');
    setSessionCookie(res, rawToken, expiresAt);

    res.json({
      success: true,
      data: {
        user: serializeUser(user),
        token: rawToken,
      },
    });
  } catch (error) {
    sendAuthRouteError(res, error, 'Login error', 'Unable to sign in right now.');
  }
});

router.post('/demo', async (req, res) => {
  try {
    const ipKey = `demo:${req.ip || 'unknown'}`;
    if (!checkRateLimit(ipKey, 20, 60_000)) {
      res.status(429).json({
        success: false,
        error: { code: 'RATE_LIMITED', message: 'Please wait a moment before trying again.' },
      });
      return;
    }

    const demoEmail = 'demo@lifehub.app';
    let [demoUser] = await db
      .select()
      .from(users)
      .where(eq(users.email, demoEmail))
      .limit(1);

    if (!demoUser) {
      const [inserted] = await db
        .insert(users)
        .values({
          email: demoEmail,
          fullName: 'Aarav Verma (Demo)',
          emailVerifiedAt: new Date(),
          isDemo: true,
        })
        .onConflictDoNothing()
        .returning();
      demoUser = inserted;
      if (!demoUser) {
        [demoUser] = await db.select().from(users).where(eq(users.email, demoEmail)).limit(1);
      }
    }

    if (!demoUser) {
      throw new Error('Could not initialize demo user');
    }

    await seedDemoDataForUser(demoUser.id);
    const { rawToken, expiresAt } = await createSession(demoUser.id, req.headers['user-agent'] || '');
    setSessionCookie(res, rawToken, expiresAt);

    res.json({
      success: true,
      data: {
        user: serializeUser(demoUser),
        token: rawToken,
      },
    });
  } catch (error) {
    sendAuthRouteError(res, error, 'Demo sign-in error', 'Unable to start demo session.');
  }
});

router.post('/logout', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (req.authSessionTokenHash) {
      await db.delete(userSessions).where(eq(userSessions.tokenHash, req.authSessionTokenHash));
    }
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      partitioned: true,
      path: '/',
    });
    res.json({ success: true, data: { loggedOut: true } });
  } catch (error) {
    sendAuthRouteError(res, error, 'Logout error', 'Unable to sign out.');
  }
});

router.post('/verify-email', async (req, res) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!token) {
      res.status(422).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Verification token is required.' },
      });
      return;
    }

    const tokenHash = hashToken(token);
    const now = new Date();
    const [row] = await db
      .select()
      .from(verificationTokens)
      .where(
        and(
          eq(verificationTokens.tokenHash, tokenHash),
          isNull(verificationTokens.usedAt),
          gt(verificationTokens.expiresAt, now),
        ),
      )
      .limit(1);

    if (!row) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_TOKEN', message: 'Verification link is invalid or has expired.' },
      });
      return;
    }

    await db.transaction(async (tx) => {
      await tx
        .update(verificationTokens)
        .set({ usedAt: now })
        .where(eq(verificationTokens.id, row.id));
      await tx
        .update(users)
        .set({ emailVerifiedAt: now, updatedAt: now })
        .where(eq(users.id, row.userId));
    });

    res.json({ success: true, data: { verified: true } });
  } catch (error) {
    sendAuthRouteError(res, error, 'Verify email error', 'Unable to verify email.');
  }
});

router.post('/resend-verification', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
      return;
    }
    if (user.emailVerifiedAt) {
      res.json({ success: true, data: { alreadyVerified: true } });
      return;
    }
    const verifyToken = generateOpaqueToken(24);
    await db.insert(verificationTokens).values({
      userId: user.id,
      tokenHash: hashToken(verifyToken),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
    const emailProviderConfigured = Boolean(process.env['RESEND_API_KEY'] || process.env['SMTP_HOST']);
    res.json({
      success: true,
      data: {
        emailVerificationSent: emailProviderConfigured,
        ...(emailProviderConfigured ? {} : { previewVerificationToken: verifyToken }),
      },
    });
  } catch (error) {
    console.error('Resend verification error:', error);
    res.status(500).json({
      success: false,
      error: { code: 'SERVER_ERROR', message: 'Unable to create verification token.' },
    });
  }
});

router.post('/forgot-password', async (req, res) => {
  try {
    const ipKey = `forgot:${req.ip || 'unknown'}`;
    if (!checkRateLimit(ipKey, 10, 60_000)) {
      res.status(429).json({
        success: false,
        error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.' },
      });
      return;
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email) {
      res.status(422).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Email address is required.' },
      });
      return;
    }

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const emailProviderConfigured = Boolean(process.env['RESEND_API_KEY'] || process.env['SMTP_HOST']);
    let previewResetToken: string | undefined;

    if (user && !user.isDemo) {
      const raw = generateOpaqueToken(24);
      await db.insert(passwordResetTokens).values({
        userId: user.id,
        tokenHash: hashToken(raw),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      });
      if (!emailProviderConfigured) {
        previewResetToken = raw;
      }
    }

    res.json({
      success: true,
      data: {
        message: 'If an account matches that email, password reset instructions have been prepared.',
        emailProviderConfigured,
        ...(previewResetToken ? { previewResetToken } : {}),
      },
    });
  } catch (error) {
    sendAuthRouteError(res, error, 'Forgot password error', 'Unable to process password reset request.');
  }
});

router.post('/reset-password', async (req, res) => {
  try {
    const parsed = z
      .object({
        token: z.string().min(10),
        password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(422).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Invalid reset request.' },
      });
      return;
    }

    const now = new Date();
    const [tokenRow] = await db
      .select()
      .from(passwordResetTokens)
      .where(
        and(
          eq(passwordResetTokens.tokenHash, hashToken(parsed.data.token)),
          isNull(passwordResetTokens.usedAt),
          gt(passwordResetTokens.expiresAt, now),
        ),
      )
      .limit(1);

    if (!tokenRow) {
      res.status(400).json({
        success: false,
        error: { code: 'INVALID_TOKEN', message: 'Reset token is invalid or expired.' },
      });
      return;
    }

    const newHash = hashPassword(parsed.data.password);
    await db.transaction(async (tx) => {
      await tx.update(passwordResetTokens).set({ usedAt: now }).where(eq(passwordResetTokens.id, tokenRow.id));
      await tx.update(users).set({ passwordHash: newHash, updatedAt: now }).where(eq(users.id, tokenRow.userId));
      await tx.delete(userSessions).where(eq(userSessions.userId, tokenRow.userId));
    });

    res.json({ success: true, data: { reset: true } });
  } catch (error) {
    sendAuthRouteError(res, error, 'Reset password error', 'Unable to reset password.');
  }
});

router.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        currentPassword: z.string().optional(),
        newPassword: z.string().min(8, 'New password must be at least 8 characters.').max(128),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(422).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Invalid password.' },
      });
      return;
    }

    if (!req.authUser) {
      res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
      return;
    }
    const [user] = await db.select().from(users).where(eq(users.id, req.authUser.id)).limit(1);
    if (!user) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'User not found.' } });
      return;
    }

    if (user.isDemo) {
      res.status(403).json({
        success: false,
        error: { code: 'DEMO_RESTRICTED', message: 'Password cannot be changed on the shared demo account.' },
      });
      return;
    }

    if (user.passwordHash) {
      if (!parsed.data.currentPassword || !verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
        res.status(400).json({
          success: false,
          error: { code: 'INVALID_PASSWORD', message: 'Current password is incorrect.' },
        });
        return;
      }
    }

    await db
      .update(users)
      .set({ passwordHash: hashPassword(parsed.data.newPassword), updatedAt: new Date() })
      .where(eq(users.id, user.id));

    res.json({ success: true, data: { updated: true } });
  } catch (error) {
    sendAuthRouteError(res, error, 'Change password error', 'Unable to update password.');
  }
});

router.get('/me', requireAuth, async (req: AuthRequest, res) => {
  const user = req.authUser;
  if (!user) {
    res.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
    });
    return;
  }
  res.json({
    success: true,
    data: {
      user: {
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

export default router;
