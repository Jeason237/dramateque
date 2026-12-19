import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
} from 'firebase/auth';
import { doc, getDocFromServer, initializeFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = initializeFirestore(
  app,
  {
    experimentalAutoDetectLongPolling: true,
    ignoreUndefinedProperties: true,
  },
  firebaseConfig.firestoreDatabaseId,
);

function createResilientAuth(): Auth {
  try {
    return initializeAuth(app, {
      persistence: [
        browserLocalPersistence,
        indexedDBLocalPersistence,
        browserSessionPersistence,
      ],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    return getAuth(app);
  }
}

export const auth = createResilientAuth();
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function isEmbeddedInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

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
  path: string | null,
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

async function testConnection() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn(
        'Firestore temporairement inaccessible (mode hors ligne actif). Vérifiez votre connexion ou un éventuel bloqueur réseau.',
      );
    }
  }
}

void testConnection();

export function getAuthErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  return '';
}

export function getFriendlyAuthError(error: unknown): string {
  const code = getAuthErrorCode(error);
  const embedded = isEmbeddedInIframe();

  switch (code) {
    case 'auth/popup-closed-by-user':
      return embedded
        ? 'La fenêtre Google s’est fermée sans finaliser la session. Dans l’aperçu intégré sur mobile, les cookies tiers ou un VPN bloquent souvent le retour : essayez d’ouvrir le lien partagé directement dans Chrome ou désactivez temporairement votre VPN.'
        : 'La fenêtre de connexion Google s’est fermée avant la validation. Vérifiez que les cookies tiers ne sont pas bloqués et réessayez, ou utilisez la connexion par redirection.';
    case 'auth/popup-blocked':
      return embedded
        ? 'Le navigateur a bloqué la fenêtre de connexion Google. Autorisez les pop-ups pour ce site puis réessayez.'
        : 'Le navigateur a bloqué la fenêtre de connexion Google. Essayez la connexion par redirection.';
    case 'auth/cancelled-popup-request':
      return 'Une autre tentative de connexion était déjà en cours. Patientez une seconde puis réessayez.';
    case 'auth/unauthorized-domain':
      return 'Ce domaine n’est pas encore autorisé pour la connexion Google dans Firebase Auth.';
    case 'auth/operation-not-allowed':
      return 'La connexion Google n’est pas activée dans la configuration Firebase.';
    case 'auth/network-request-failed':
      return 'Connexion réseau interrompue pendant l’authentification Google. Vérifiez votre réseau ou votre VPN.';
    case 'auth/web-storage-unsupported':
      return 'Le stockage local du navigateur est bloqué. Autorisez les cookies pour rester connecté.';
    case 'auth/internal-error':
      return 'Le retour de la connexion Google a été interrompu (cookies tiers, bloqueur ou aperçu intégré).';
    default: {
      const suffix = code ? ` (${code})` : '';
      return `Impossible de finaliser la connexion Google${suffix}. Réessayez ou ouvrez l’application dans un onglet navigateur complet.`;
    }
  }
}

export async function signInWithGoogle() {
  // Keep signInWithPopup synchronous with the user click gesture (no preceding await)
  const result = await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
  return result.user;
}

export async function signInWithGoogleRedirect() {
  await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
}

export async function consumeRedirectResult() {
  const result = await getRedirectResult(auth, browserPopupRedirectResolver);
  return result?.user ?? null;
}

export async function signOutUser() {
  await signOut(auth);
}
