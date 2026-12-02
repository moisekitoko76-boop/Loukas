import {initializeApp} from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {ChatMessage, SponsorItem} from '../types/chat';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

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

export interface FirebaseConnectionStatus {
  ok: boolean;
  latencyMs: number;
  projectId: string;
  databaseId: string;
  message: string;
  userSignedIn: boolean;
  detail?: string;
}

export async function testFirebaseConnection(): Promise<FirebaseConnectionStatus> {
  const startedAt = Date.now();
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return {
      ok: true,
      latencyMs: Date.now() - startedAt,
      projectId: firebaseConfig.projectId,
      databaseId: firebaseConfig.firestoreDatabaseId,
      userSignedIn: Boolean(auth.currentUser),
      message: 'Connexion Firebase Firestore opérationnelle.',
    };
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    const rawMessage = error instanceof Error ? error.message : String(error);

    if (rawMessage.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return {
        ok: false,
        latencyMs,
        projectId: firebaseConfig.projectId,
        databaseId: firebaseConfig.firestoreDatabaseId,
        userSignedIn: Boolean(auth.currentUser),
        message: 'Le client Firebase est hors ligne. Vérifiez votre réseau ou la configuration Firebase.',
        detail: rawMessage,
      };
    }

    if (/Quota exceeded/i.test(rawMessage)) {
      return {
        ok: false,
        latencyMs,
        projectId: firebaseConfig.projectId,
        databaseId: firebaseConfig.firestoreDatabaseId,
        userSignedIn: Boolean(auth.currentUser),
        message: 'Quota gratuit Firestore dépassé pour aujourd’hui. Le quota sera réinitialisé demain.',
        detail: rawMessage,
      };
    }

    if (/permission-denied|Missing or insufficient permissions/i.test(rawMessage)) {
      return {
        ok: true,
        latencyMs,
        projectId: firebaseConfig.projectId,
        databaseId: firebaseConfig.firestoreDatabaseId,
        userSignedIn: Boolean(auth.currentUser),
        message: 'Serveur Firebase Firestore joignable et règles de sécurité actives.',
      };
    }

    return {
      ok: false,
      latencyMs,
      projectId: firebaseConfig.projectId,
      databaseId: firebaseConfig.firestoreDatabaseId,
      userSignedIn: Boolean(auth.currentUser),
      message: 'Erreur lors de la vérification Firebase Firestore.',
      detail: rawMessage,
    };
  }
}

void testFirebaseConnection();

export function subscribeToAuthState(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle(): Promise<User> {
  const credential = await signInWithPopup(auth, googleProvider);
  return credential.user;
}

export async function signOutFromFirebase(): Promise<void> {
  await signOut(auth);
}

function sanitizeId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned.length > 0 ? cleaned : `${Date.now()}`;
}

export async function saveChatMessageToFirestore(
  userId: string,
  message: ChatMessage,
): Promise<void> {
  const safeUserId = sanitizeId(userId);
  const safeMessageId = sanitizeId(message.id);
  const docPath = `users/${safeUserId}/messages/${safeMessageId}`;

  const payload: Record<string, unknown> = {
    userId: safeUserId,
    role: message.role,
    text: message.text.slice(0, 20_000),
    assistant: (message.assistant || 'BATIGPT').slice(0, 40),
    timestampLabel: message.timestamp.slice(0, 20),
    createdAt: serverTimestamp(),
  };

  if (typeof message.latencyMs === 'number' && Number.isFinite(message.latencyMs)) {
    payload.latencyMs = Math.max(0, Math.min(600_000, Math.round(message.latencyMs)));
  }

  if (typeof message.error === 'boolean') {
    payload.error = message.error;
  }

  try {
    await setDoc(doc(db, 'users', safeUserId, 'messages', safeMessageId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export function subscribeToUserMessages(
  userId: string,
  onMessages: (messages: ChatMessage[]) => void,
  onError: (err: Error) => void,
): () => void {
  const safeUserId = sanitizeId(userId);
  const collectionPath = `users/${safeUserId}/messages`;
  const messagesQuery = query(
    collection(db, 'users', safeUserId, 'messages'),
    where('userId', '==', safeUserId),
  );

  return onSnapshot(
    messagesQuery,
    (snapshot) => {
      const items = snapshot.docs.map((docSnap) => {
        const data = docSnap.data();
        const createdAt = data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : 0;
        return {
          createdAt,
          message: {
            id: docSnap.id,
            role: data.role === 'model' ? 'model' : 'user',
            text: typeof data.text === 'string' ? data.text : '',
            timestamp: typeof data.timestampLabel === 'string' ? data.timestampLabel : '',
            assistant: typeof data.assistant === 'string' ? data.assistant : 'BATIGPT',
            latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
            error: typeof data.error === 'boolean' ? data.error : undefined,
          } satisfies ChatMessage,
        };
      });

      items.sort((a, b) => {
        if (a.createdAt !== b.createdAt) {
          return a.createdAt - b.createdAt;
        }
        return a.message.id.localeCompare(b.message.id);
      });

      onMessages(items.map((item) => item.message));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, collectionPath);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function clearUserMessagesInFirestore(userId: string): Promise<void> {
  const safeUserId = sanitizeId(userId);
  const collectionPath = `users/${safeUserId}/messages`;
  const messagesQuery = query(
    collection(db, 'users', safeUserId, 'messages'),
    where('userId', '==', safeUserId),
  );

  try {
    const snapshot = await getDocs(messagesQuery);
    if (snapshot.empty) {
      return;
    }
    const batch = writeBatch(db);
    for (const docSnap of snapshot.docs) {
      batch.delete(docSnap.ref);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, collectionPath);
  }
}

export function subscribeToSponsors(
  isAdmin: boolean,
  onSponsors: (sponsors: SponsorItem[]) => void,
  onError: (err: Error) => void,
): () => void {
  const collectionPath = 'sponsors';
  const sponsorsQuery = isAdmin
    ? query(collection(db, 'sponsors'))
    : query(collection(db, 'sponsors'), where('active', '==', true));

  return onSnapshot(
    sponsorsQuery,
    (snapshot) => {
      const items: SponsorItem[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          name: typeof data.name === 'string' ? data.name : '',
          tagline: typeof data.tagline === 'string' ? data.tagline : '',
          category: typeof data.category === 'string' ? data.category : 'Partenaire',
          websiteUrl: typeof data.websiteUrl === 'string' ? data.websiteUrl : undefined,
          active: Boolean(data.active),
          displayOrder: typeof data.displayOrder === 'number' ? data.displayOrder : 100,
        };
      });

      items.sort((a, b) => {
        if (a.displayOrder !== b.displayOrder) {
          return a.displayOrder - b.displayOrder;
        }
        return a.name.localeCompare(b.name, 'fr');
      });

      onSponsors(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, collectionPath);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export interface CreateSponsorInput {
  name: string;
  tagline: string;
  category: string;
  websiteUrl?: string;
  displayOrder?: number;
  active?: boolean;
}

const HTTPS_URL_PATTERN = /^https:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}.*$/;

export async function createSponsorInFirestore(input: CreateSponsorInput): Promise<void> {
  const sponsorId = sanitizeId(`sponsor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const docPath = `sponsors/${sponsorId}`;

  const name = input.name.trim().slice(0, 80);
  const tagline = input.tagline.trim().slice(0, 220);
  const category = input.category.trim().slice(0, 60) || 'Partenaire BTP';
  const rawWebsite = (input.websiteUrl ?? '').trim().slice(0, 300);
  const displayOrder =
    typeof input.displayOrder === 'number' && Number.isFinite(input.displayOrder)
      ? Math.max(0, Math.min(1000, Math.round(input.displayOrder)))
      : 10;

  if (name.length < 2 || tagline.length < 4) {
    throw new Error('Veuillez saisir un nom (min. 2 caractères) et une présentation (min. 4 caractères).');
  }

  if (rawWebsite.length > 0 && !HTTPS_URL_PATTERN.test(rawWebsite)) {
    throw new Error('Le lien du sponsor doit commencer par https:// (ex. https://exemple.com).');
  }

  const payload: Record<string, unknown> = {
    name,
    tagline,
    category,
    active: input.active ?? true,
    displayOrder,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (rawWebsite.length > 0) {
    payload.websiteUrl = rawWebsite;
  }

  try {
    await setDoc(doc(db, 'sponsors', sponsorId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function toggleSponsorActiveInFirestore(
  sponsorId: string,
  active: boolean,
): Promise<void> {
  const safeId = sanitizeId(sponsorId);
  const docPath = `sponsors/${safeId}`;
  try {
    await updateDoc(doc(db, 'sponsors', safeId), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function deleteSponsorInFirestore(sponsorId: string): Promise<void> {
  const safeId = sanitizeId(sponsorId);
  const docPath = `sponsors/${safeId}`;
  try {
    await deleteDoc(doc(db, 'sponsors', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export const FIREBASE_APPLET_INFO = {
  projectId: firebaseConfig.projectId,
  databaseId: firebaseConfig.firestoreDatabaseId,
};
