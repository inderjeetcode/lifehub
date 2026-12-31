import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signOut,
  type Auth,
  type UserCredential,
} from 'firebase/auth';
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

  // Android WebViews cannot reliably use Firebase's browser popup flow.
  // Authenticate natively, then exchange the native Google ID token for a
  // Firebase JS SDK credential so the existing app/backend session flow stays unchanged.
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    const result = await FirebaseAuthentication.signInWithGoogle();
    const idToken = result.credential?.idToken;
    if (!idToken) {
      throw new Error('Native Google Sign-In did not return a Firebase ID token.');
    }
    const credential = GoogleAuthProvider.credential(idToken);
    return signInWithCredential(firebaseAuth, credential);
  }

  // Keep the existing browser login flow for the web app.
  return signInWithPopup(firebaseAuth, googleAuthProvider);
};

export const firebaseSignOut = async (): Promise<void> => {
  if (!firebaseAuth?.currentUser) return;
  await signOut(firebaseAuth);
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    await FirebaseAuthentication.signOut().catch(() => undefined);
  }
};
