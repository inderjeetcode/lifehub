import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

let cachedAuth: Auth | null = null;

function getAdminAuth(): Auth {
  if (!cachedAuth) {
    const projectId = process.env['FIREBASE_PROJECT_ID']?.trim() || firebaseConfig.projectId;
    const adminApp = getApps().length
      ? getApp()
      : initializeApp({ projectId });
    cachedAuth = getAuth(adminApp);
  }
  return cachedAuth;
}

export const adminAuth = new Proxy({} as Auth, {
  get(_target, prop, receiver) {
    const instance = getAdminAuth();
    const value = Reflect.get(instance, prop, receiver);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});
