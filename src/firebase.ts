import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type { AppState } from './shared/types.ts';

export const firebaseApp = initializeApp(firebaseConfig);
export const db = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(firebaseApp);

const googleProvider = new GoogleAuthProvider();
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
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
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
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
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

export type OperationalRecordType = 'workspace' | 'request' | 'dispatch' | 'snapshot';
export type OperationalRecordStatus = 'Active' | 'Archived' | 'Draft';

export interface SavedOperationalRecord {
  id: string;
  ownerId: string;
  recordType: OperationalRecordType;
  title: string;
  status: OperationalRecordStatus;
  summary: string;
  payloadJson: string;
  updatedAtIso: string;
}

export function subscribeAuth(callback: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  await ensureCoordinatorProfile(result.user);
  return result.user;
}

export async function signOutCoordinator(): Promise<void> {
  await signOut(auth);
}

export async function ensureCoordinatorProfile(user: User): Promise<void> {
  const publicPath = `users/${user.uid}`;
  const privatePath = `users/${user.uid}/private/profile`;

  try {
    const publicRef = doc(db, 'users', user.uid);
    const existing = await getDoc(publicRef);
    const displayName = (user.displayName || 'Coordinator').slice(0, 120);

    if (!existing.exists()) {
      await setDoc(publicRef, {
        uid: user.uid,
        displayName,
        role: 'coordinator',
        createdAt: serverTimestamp(),
      });
    } else {
      const existingData = existing.data();
      if (existingData?.displayName !== displayName) {
        await setDoc(
          publicRef,
          {
            uid: user.uid,
            displayName,
            role: 'coordinator',
            createdAt: existingData?.createdAt ?? serverTimestamp(),
          },
          { merge: false }
        );
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, publicPath);
  }

  try {
    const privateRef = doc(db, 'users', user.uid, 'private', 'profile');
    await setDoc(privateRef, {
      email: (user.email || '').slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, privatePath);
  }
}

function serializeBoundedState(state: AppState): string {
  const full = JSON.stringify({ ...state, storageMode: 'Firestore' });
  if (full.length <= 240_000) return full;

  const trimmed: AppState = {
    ...state,
    storageMode: 'Firestore',
    activityHistory: state.activityHistory.slice(0, 25),
    simulation: {
      ...state.simulation,
      timeline: state.simulation.timeline.slice(0, 20),
    },
    warehouses: state.warehouses.map((w) => ({
      ...w,
      history: w.history.slice(0, 15),
    })),
  };
  return JSON.stringify(trimmed).slice(0, 240_000);
}

export async function saveOperationalRecord(
  uid: string,
  recordId: string,
  input: {
    recordType: OperationalRecordType;
    title: string;
    status: OperationalRecordStatus;
    summary: string;
    statePayload: AppState;
  }
): Promise<void> {
  const path = `users/${uid}/records/${recordId}`;
  try {
    const ref = doc(db, 'users', uid, 'records', recordId);
    const existing = await getDoc(ref);
    const createdAtValue = existing.exists()
      ? existing.data()?.createdAt ?? serverTimestamp()
      : serverTimestamp();

    await setDoc(ref, {
      ownerId: uid,
      recordType: input.recordType,
      title: input.title.trim().slice(0, 140) || 'Operational Snapshot',
      status: input.status,
      summary: input.summary.trim().slice(0, 400),
      payloadJson: serializeBoundedState(input.statePayload),
      createdAt: createdAtValue,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadWorkspaceSnapshot(uid: string): Promise<AppState | null> {
  const path = `users/${uid}/records/workspace-main`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'records', 'workspace-main'));
    if (!snap.exists()) return null;
    const raw = snap.data()?.payloadJson;
    if (typeof raw !== 'string') return null;
    const parsed = JSON.parse(raw) as AppState;
    if (!parsed || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.requests)) {
      return null;
    }
    return { ...parsed, storageMode: 'Firestore' };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribePrivateRecords(
  uid: string,
  onRecords: (records: SavedOperationalRecord[]) => void,
  onError: (message: string) => void
): Unsubscribe {
  const path = `users/${uid}/records`;
  const q = query(collection(db, 'users', uid, 'records'), orderBy('updatedAt', 'desc'), limit(20));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: SavedOperationalRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        const ts = data.updatedAt instanceof Timestamp ? data.updatedAt.toDate().toISOString() : new Date().toISOString();
        return {
          id: d.id,
          ownerId: String(data.ownerId || uid),
          recordType: (data.recordType || 'snapshot') as OperationalRecordType,
          title: String(data.title || 'Saved Record'),
          status: (data.status || 'Active') as OperationalRecordStatus,
          summary: String(data.summary || ''),
          payloadJson: String(data.payloadJson || '{}'),
          updatedAtIso: ts,
        };
      });
      onRecords(items);
    },
    (error) => {
      console.error('Firestore Error: ', JSON.stringify({ error: error.message, path }));
      onError('Unable to sync private cloud records. Using local demo fallback.');
    }
  );
}

export async function deleteOperationalRecord(uid: string, recordId: string): Promise<void> {
  const path = `users/${uid}/records/${recordId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'records', recordId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
