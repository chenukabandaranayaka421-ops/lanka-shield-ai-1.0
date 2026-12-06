import { initializeApp } from 'firebase/app';
import {
  Auth,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import {
  doc,
  enableNetwork,
  FirestoreSettings,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const firestoreSettings = {
  experimentalAutoDetectLongPolling: true,
  experimentalLongPollingOptions: { timeoutSeconds: 8 },
  useFetchStreams: false,
} as FirestoreSettings;

export const db =
  typeof window !== 'undefined'
    ? initializeFirestore(app, firestoreSettings, firebaseConfig.firestoreDatabaseId)
    : getFirestore(app, firebaseConfig.firestoreDatabaseId);

let authInstance: Auth;
if (typeof window !== 'undefined') {
  try {
    authInstance = initializeAuth(app, {
      persistence: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence,
        inMemoryPersistence,
      ],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    authInstance = getAuth(app);
  }
} else {
  authInstance = getAuth(app);
}

export const auth = authInstance;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let inFlightConnectionCheck: Promise<boolean> | null = null;

async function verifyFirestoreRestReachability(): Promise<'valid' | 'invalid_config' | 'network_unreachable'> {
  if (typeof fetch === 'undefined' || !firebaseConfig.projectId || !firebaseConfig.firestoreDatabaseId) {
    return 'invalid_config';
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? window.setTimeout(() => controller.abort(), 5000) : null;
  try {
    const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(
      firebaseConfig.firestoreDatabaseId
    )}/documents:runQuery?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal: controller?.signal,
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'provinces' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'isPublic' },
              op: 'EQUAL',
              value: { booleanValue: true },
            },
          },
          limit: 1,
        },
      }),
    });
    if (res.status === 400 || res.status === 404) {
      return 'invalid_config';
    }
    return 'valid';
  } catch {
    return 'network_unreachable';
  } finally {
    if (timeoutId !== null) {
      window.clearTimeout(timeoutId);
    }
  }
}

export async function testConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  if (inFlightConnectionCheck) {
    return inFlightConnectionCheck;
  }
  inFlightConnectionCheck = (async () => {
    const preflight = await verifyFirestoreRestReachability();
    if (preflight === 'invalid_config') {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    if (preflight === 'network_unreachable') {
      console.warn('Firestore endpoint unreachable on boot; continuing with cached/baseline data.');
      return false;
    }
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      return true;
    } catch (error) {
      if (error instanceof Error && error.message.includes('the client is offline')) {
        try {
          await enableNetwork(db);
        } catch {
          // Keep baseline data active if Watch channel remains throttled
        }
        console.warn('Firestore realtime stream is currently offline; continuing with cached/baseline data.');
        return false;
      }
      return true;
    } finally {
      inFlightConnectionCheck = null;
    }
  })();
  return inFlightConnectionCheck;
}

export function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
}

export async function signInWithGoogleRedirect() {
  return signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
}

export async function consumeGoogleRedirectResult() {
  return getRedirectResult(auth, browserPopupRedirectResolver);
}

export interface FormattedAuthError {
  code: string;
  message: string;
  ignored?: boolean;
  canTryRedirect: boolean;
  embeddedInIframe: boolean;
}

export function formatFirebaseAuthError(error: unknown): FormattedAuthError {
  const embeddedInIframe = isEmbeddedIframe();
  const rawCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const rawMessage = error instanceof Error ? error.message : String(error || '');
  const authDomain = firebaseConfig.authDomain || 'firebaseapp.com';
  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';

  if (rawCode === 'auth/cancelled-popup-request') {
    return {
      code: rawCode,
      message: '',
      ignored: true,
      canTryRedirect: false,
      embeddedInIframe,
    };
  }

  if (
    rawCode === 'auth/popup-blocked' ||
    rawCode === 'auth/operation-not-supported-in-this-environment'
  ) {
    return {
      code: rawCode,
      message: embeddedInIframe
        ? 'Your browser blocked the Google Sign-In popup inside this embedded preview. Open the app in a new tab or allow popups for this site.'
        : 'Microsoft Edge blocked the Google Sign-In popup. Allow popups in the address bar or use Redirect Sign-In below.',
      canTryRedirect: !embeddedInIframe,
      embeddedInIframe,
    };
  }

  if (rawCode === 'auth/popup-closed-by-user') {
    return {
      code: rawCode,
      message: embeddedInIframe
        ? `Sign-in popup closed before finishing. If Edge Tracking Prevention is blocking cookies for ${authDomain}, open the app in a new tab to sign in.`
        : `Sign-in popup closed before completing. In Microsoft Edge, ensure popups and cookies for ${authDomain} are allowed (or set Tracking Prevention to Balanced), or try Redirect Sign-In below.`,
      canTryRedirect: !embeddedInIframe,
      embeddedInIframe,
    };
  }

  if (
    rawCode === 'auth/internal-error' ||
    rawCode === 'auth/web-storage-unsupported' ||
    rawCode === 'auth/missing-initial-state' ||
    rawMessage.toLowerCase().includes('missing initial state') ||
    rawMessage.toLowerCase().includes('storage')
  ) {
    return {
      code: rawCode || 'auth/storage-blocked',
      message: `Browser privacy settings blocked sign-in storage for ${authDomain}. In Microsoft Edge, allow third-party cookies/storage for this site or switch Tracking Prevention from Strict to Balanced, then try again${embeddedInIframe ? ' in a new tab' : ''}.`,
      canTryRedirect: false,
      embeddedInIframe,
    };
  }

  if (rawCode === 'auth/unauthorized-domain') {
    return {
      code: rawCode,
      message: `This domain (${currentHost || 'current host'}) is not yet authorized in Firebase Authentication. Add it under Firebase Console > Authentication > Settings > Authorized domains.`,
      canTryRedirect: false,
      embeddedInIframe,
    };
  }

  if (rawCode === 'auth/network-request-failed') {
    return {
      code: rawCode,
      message: 'Network request failed while contacting Google Sign-In. Check your internet connection or VPN/firewall and retry.',
      canTryRedirect: false,
      embeddedInIframe,
    };
  }

  return {
    code: rawCode || 'auth/unknown',
    message: rawMessage || 'Google Sign-In cancelled or failed.',
    canTryRedirect: !embeddedInIframe,
    embeddedInIframe,
  };
}

export async function signOutUser() {
  return signOut(auth);
}

export const BOOTSTRAPPED_ADMIN_EMAIL = 'chenuka835@gmail.com';
