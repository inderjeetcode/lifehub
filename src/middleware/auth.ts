import type { Request, Response, NextFunction } from 'express';
import { and, eq, gt } from 'drizzle-orm';
import { verifyFirebaseIdToken, FirebaseAdminInitError } from '../lib/firebase-admin.ts';
import { db, isDatabaseError, isDatabaseUnconfiguredError } from '../db/index.ts';
import { users, userSessions } from '../db/schema.ts';
import { hashToken, SESSION_COOKIE_NAME } from '../lib/security.ts';
import { ensureUserDefaults } from '../lib/bootstrap-user.ts';

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  emailVerifiedAt: Date | null;
  isDemo: boolean;
  createdAt: Date;
  hasPassword: boolean;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
  authSessionTokenHash?: string;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    let bearerToken: string | null = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      bearerToken = authHeader.slice('Bearer '.length).trim();
    }

    const cookieToken = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;

    // 1. Check if bearer token is a Firebase JWT (3 segments)
    if (bearerToken && bearerToken.split('.').length === 3) {
      let decoded;
      try {
        decoded = await verifyFirebaseIdToken(bearerToken);
      } catch (err) {
        if (err instanceof FirebaseAdminInitError) {
          console.error('Firebase Admin init error:', err.message);
          res.status(503).json({
            success: false,
            error: {
              code: 'AUTH_SERVICE_UNAVAILABLE',
              message: 'Authentication service is temporarily unavailable.',
            },
          });
          return;
        }
        console.error('Firebase ID token verification failed:', (err as { code?: string })?.code ?? (err as Error)?.message);
        res.status(401).json({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Invalid or expired sign-in token.' },
        });
        return;
      }

      const email = (decoded.email ?? `${decoded.uid}@firebase.user`).toLowerCase();
      const displayName = decoded.name || email.split('@')[0] || 'Life Hub User';
      const picture = decoded.picture ?? null;

      try {
        // Atomic upsert linked by firebaseUid or email
        let [user] = await db
          .select()
          .from(users)
          .where(eq(users.firebaseUid, decoded.uid));

        if (!user) {
          const [existingByEmail] = await db
            .select()
            .from(users)
            .where(eq(users.email, email));

          if (existingByEmail) {
            const [updated] = await db
              .update(users)
              .set({
                firebaseUid: decoded.uid,
                emailVerifiedAt: existingByEmail.emailVerifiedAt ?? (decoded.email_verified ? new Date() : null),
                avatarUrl: existingByEmail.avatarUrl ?? picture,
                updatedAt: new Date(),
              })
              .where(eq(users.id, existingByEmail.id))
              .returning();
            user = updated;
          } else {
            const [inserted] = await db
              .insert(users)
              .values({
                firebaseUid: decoded.uid,
                email,
                fullName: displayName,
                avatarUrl: picture,
                emailVerifiedAt: decoded.email_verified ? new Date() : null,
                isDemo: false,
              })
              .onConflictDoUpdate({
                target: users.email,
                set: {
                  firebaseUid: decoded.uid,
                  updatedAt: new Date(),
                },
              })
              .returning();
            user = inserted;
            if (user) {
              await ensureUserDefaults(user.id);
            }
          }
        }

        if (user) {
          req.authUser = {
            id: user.id,
            email: user.email,
            fullName: user.fullName,
            avatarUrl: user.avatarUrl,
            emailVerifiedAt: user.emailVerifiedAt,
            isDemo: user.isDemo,
            createdAt: user.createdAt,
            hasPassword: Boolean(user.passwordHash),
          };
          next();
          return;
        }
      } catch (dbErr) {
        const isUnconfigured = isDatabaseUnconfiguredError(dbErr);
        console.error('Database error during authenticated user lookup:', (dbErr as { code?: string })?.code ?? (dbErr as Error)?.message);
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
    }

    // 2. Otherwise verify opaque database session token (Bearer or HttpOnly cookie)
    const opaqueToken = bearerToken || cookieToken;
    if (!opaqueToken) {
      res.status(401).json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
      });
      return;
    }

    const tokenHash = hashToken(opaqueToken);
    const now = new Date();

    const rows = await db
      .select({
        user: users,
        session: userSessions,
      })
      .from(userSessions)
      .innerJoin(users, eq(userSessions.userId, users.id))
      .where(and(eq(userSessions.tokenHash, tokenHash), gt(userSessions.expiresAt, now)))
      .limit(1);

    const record = rows[0];
    if (!record) {
      res.status(401).json({
        success: false,
        error: { code: 'SESSION_EXPIRED', message: 'Session expired. Please sign in again.' },
      });
      return;
    }

    req.authSessionTokenHash = tokenHash;
    req.authUser = {
      id: record.user.id,
      email: record.user.email,
      fullName: record.user.fullName,
      avatarUrl: record.user.avatarUrl,
      emailVerifiedAt: record.user.emailVerifiedAt,
      isDemo: record.user.isDemo,
      createdAt: record.user.createdAt,
      hasPassword: Boolean(record.user.passwordHash),
    };
    next();
  } catch (error) {
    if (isDatabaseError(error)) {
      const isUnconfigured = isDatabaseUnconfiguredError(error);
      console.error('Database error in auth middleware:', (error as { code?: string })?.code ?? (error as Error)?.message);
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
    console.error('Auth middleware error:', error);
    res.status(500).json({
      success: false,
      error: { code: 'AUTH_ERROR', message: 'Unable to verify authentication right now.' },
    });
  }
};
