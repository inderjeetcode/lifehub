import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, type Auth, type UserCredential } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const hasValidConfig = Boolean(
  firebaseConfig &&
    firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId,
);

let app: FirebaseApp | null = null;
let authInstance: Auth | null = null;

if (hasValidConfig) {
  app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  authInstance = getAuth(app);
}

export const firebaseAuth: Auth | null = authInstance;
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export const signInWithGoogle = async (): Promise<UserCredential> => {
  if (!firebaseAuth) {
    throw new Error('Firebase authentication is not configured.');
  }
  return signInWithPopup(firebaseAuth, googleAuthProvider);
};

export const firebaseSignOut = async (): Promise<void> => {
  if (!firebaseAuth?.currentUser) return;
  await signOut(firebaseAuth);
};

