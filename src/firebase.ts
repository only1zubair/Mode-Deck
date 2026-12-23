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
import type { ThemePreference, UserProfile, WorkspaceTab } from './types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const HF_TOKEN_MIN_LEN = 5;
export const HF_TOKEN_MAX_LEN = 512;
export const HF_USERNAME_MAX_LEN = 128;

export const PROFILE_DISPLAY_NAME_MIN = 1;
export const PROFILE_DISPLAY_NAME_MAX = 80;
export const PROFILE_HANDLE_MAX = 40;
export const PROFILE_HANDLE_PATTERN = /^[a-z0-9_-]*$/;
export const PROFILE_ROLE_MAX = 64;
export const PROFILE_ORG_MAX = 80;
export const PROFILE_BIO_MAX = 280;
export const PROFILE_PHOTO_URL_MAX = 512;
export const PROFILE_PHOTO_URL_PATTERN = /^(https:\/\/[^\s]+)?$/;
export const ALLOWED_THEMES: ThemePreference[] = ['system', 'light', 'dark'];
export const ALLOWED_TABS: WorkspaceTab[] = [
  'overview',
  'system-prompt',
  'model-card',
  'benchmarks',
  'assistant',
];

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

function getProfileDocRef(uid: string) {
  return doc(db, 'users', uid, 'profile', 'default');
}

export function sanitizeUserProfile(input: UserProfile): UserProfile {
  const displayName = input.displayName.trim().slice(0, PROFILE_DISPLAY_NAME_MAX);
  const rawHandle = input.handle.trim().toLowerCase().replace(/^@+/, '');
  const handle = rawHandle.replace(/[^a-z0-9_-]/g, '').slice(0, PROFILE_HANDLE_MAX);
  const role = input.role.trim().slice(0, PROFILE_ROLE_MAX);
  const organization = input.organization.trim().slice(0, PROFILE_ORG_MAX);
  const bio = input.bio.trim().slice(0, PROFILE_BIO_MAX);
  const rawPhotoUrl = (input.photoUrl ?? '').trim();
  const photoUrl =
    rawPhotoUrl.length <= PROFILE_PHOTO_URL_MAX && PROFILE_PHOTO_URL_PATTERN.test(rawPhotoUrl)
      ? rawPhotoUrl
      : '';
  const defaultTheme: ThemePreference = ALLOWED_THEMES.includes(input.defaultTheme)
    ? input.defaultTheme
    : 'system';
  const defaultTab: WorkspaceTab = ALLOWED_TABS.includes(input.defaultTab)
    ? input.defaultTab
    : 'overview';
  return {
    displayName,
    handle,
    role,
    organization,
    bio,
    photoUrl,
    defaultTheme,
    defaultTab,
  };
}

export async function loadUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}/profile/default`;
  try {
    const snap = await getDoc(getProfileDocRef(uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (typeof data.displayName !== 'string' || !data.displayName.trim()) {
      return null;
    }
    return sanitizeUserProfile({
      displayName: data.displayName,
      handle: typeof data.handle === 'string' ? data.handle : '',
      role: typeof data.role === 'string' ? data.role : '',
      organization: typeof data.organization === 'string' ? data.organization : '',
      bio: typeof data.bio === 'string' ? data.bio : '',
      photoUrl: typeof data.photoUrl === 'string' ? data.photoUrl : '',
      defaultTheme: ALLOWED_THEMES.includes(data.defaultTheme as ThemePreference)
        ? (data.defaultTheme as ThemePreference)
        : 'system',
      defaultTab: ALLOWED_TABS.includes(data.defaultTab as WorkspaceTab)
        ? (data.defaultTab as WorkspaceTab)
        : 'overview',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserProfile(uid: string, profile: UserProfile): Promise<UserProfile> {
  const rawPhotoUrl = (profile.photoUrl ?? '').trim();
  if (rawPhotoUrl && (rawPhotoUrl.length > PROFILE_PHOTO_URL_MAX || !PROFILE_PHOTO_URL_PATTERN.test(rawPhotoUrl))) {
    throw new Error('Profile image URL must start with https:// and be 512 characters or fewer.');
  }
  const sanitized = sanitizeUserProfile(profile);
  if (sanitized.displayName.length < PROFILE_DISPLAY_NAME_MIN) {
    throw new Error('Display name is required.');
  }
  if (!PROFILE_HANDLE_PATTERN.test(sanitized.handle)) {
    throw new Error('Handle may only use lowercase letters, numbers, hyphens, and underscores.');
  }
  const path = `users/${uid}/profile/default`;
  const ref = getProfileDocRef(uid);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        ...sanitized,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        userId: uid,
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return sanitized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserProfile(uid: string): Promise<void> {
  const path = `users/${uid}/profile/default`;
  try {
    await deleteDoc(getProfileDocRef(uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

