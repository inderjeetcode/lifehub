import type { Auth, DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

let cachedAuth: Auth | null = null;
let initPromise: Promise<Auth> | null = null;

export class FirebaseAdminInitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FirebaseAdminInitError';
  }
}

export async function getAdminAuth(): Promise<Auth> {
  if (cachedAuth) {
    return cachedAuth;
  }
  if (!initPromise) {
    initPromise = (async () => {
      try {
        const [appMod, authMod] = await Promise.all([
          import('firebase-admin/app'),
          import('firebase-admin/auth'),
        ]);

        const getApps = appMod.getApps ?? (appMod as unknown as { default?: typeof appMod }).default?.getApps;
        const getApp = appMod.getApp ?? (appMod as unknown as { default?: typeof appMod }).default?.getApp;
        const initializeApp =
          appMod.initializeApp ?? (appMod as unknown as { default?: typeof appMod }).default?.initializeApp;
        const getAuth = authMod.getAuth ?? (authMod as unknown as { default?: typeof authMod }).default?.getAuth;

        if (!getApps || !getApp || !initializeApp || !getAuth) {
          throw new FirebaseAdminInitError('Firebase Admin SDK exports could not be resolved.');
        }

        const projectId = process.env['FIREBASE_PROJECT_ID']?.trim() || firebaseConfig.projectId;
        if (!projectId) {
          throw new FirebaseAdminInitError('FIREBASE_PROJECT_ID is missing.');
        }

        const adminApp = getApps().length ? getApp() : initializeApp({ projectId });
        const auth = getAuth(adminApp);
        cachedAuth = auth;
        return auth;
      } catch (err) {
        initPromise = null;
        if (err instanceof FirebaseAdminInitError) throw err;
        throw new FirebaseAdminInitError(
          `Firebase Admin initialization failed: ${(err as Error)?.message || String(err)}`,
        );
      }
    })();
  }
  return initPromise;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<DecodedIdToken> {
  const auth = await getAdminAuth();
  return auth.verifyIdToken(idToken);
}
