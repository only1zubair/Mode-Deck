import { initializeApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth, signInWithPopup, signOut } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const HF_TOKEN_MIN_LEN = 5;
export const HF_TOKEN_MAX_LEN = 512;
export const HF_USERNAME_MAX_LEN = 128;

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

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutFirebase() {
  return signOut(auth);
}

function getSecretDocRef(uid: string) {
  return doc(db, 'users', uid, 'secrets', 'huggingface');
}

export async function loadSavedHfToken(
  uid: string
): Promise<{ hfToken: string; hfUsername: string } | null> {
  const path = `users/${uid}/secrets/huggingface`;
  try {
    const snap = await getDoc(getSecretDocRef(uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (
      typeof data.hfToken === 'string' &&
      data.hfToken.length >= HF_TOKEN_MIN_LEN &&
      data.hfToken.length <= HF_TOKEN_MAX_LEN
    ) {
      return {
        hfToken: data.hfToken,
        hfUsername: typeof data.hfUsername === 'string' ? data.hfUsername : '',
      };
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveHfTokenToFirestore(
  uid: string,
  hfToken: string,
  hfUsername: string
): Promise<void> {
  const trimmedToken = hfToken.trim();
  const trimmedName = (hfUsername.trim() || 'huggingface-user').slice(0, HF_USERNAME_MAX_LEN);
  if (trimmedToken.length < HF_TOKEN_MIN_LEN || trimmedToken.length > HF_TOKEN_MAX_LEN) {
    throw new Error('Hugging Face token must be between 5 and 512 characters.');
  }
  const path = `users/${uid}/secrets/huggingface`;
  const ref = getSecretDocRef(uid);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        hfToken: trimmedToken,
        hfUsername: trimmedName,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        userId: uid,
        hfToken: trimmedToken,
        hfUsername: trimmedName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteSavedHfToken(uid: string): Promise<void> {
  const path = `users/${uid}/secrets/huggingface`;
  try {
    await deleteDoc(getSecretDocRef(uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
