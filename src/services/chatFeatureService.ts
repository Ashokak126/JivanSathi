import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  Timestamp,
  Unsubscribe,
} from 'firebase/firestore';
import { ChatSnap, DailyPromptResponse } from '../types/models';
import { db, handleFirestoreError, OperationType } from './firebase';
import { getDailyPrompt, getUtcDayId } from '../utils/dailyPrompt';
import { isSnapOpenable } from '../utils/chatFeatures';

const SNAP_LIFETIME_MS = 24 * 60 * 60 * 1000;

export async function sendChatSnap(params: {
  chatId: string;
  senderUid: string;
  recipientUid: string;
  mediaUrl: string;
  mediaType: 'image' | 'video';
}): Promise<void> {
  const snapRef = doc(collection(db, 'chats', params.chatId, 'snaps'));
  const path = `chats/${params.chatId}/snaps/${snapRef.id}`;
  try {
    await setDoc(snapRef, {
      id: snapRef.id,
      chatId: params.chatId,
      senderId: params.senderUid,
      recipientId: params.recipientUid,
      mediaUrl: params.mediaUrl.slice(0, 1000),
      mediaType: params.mediaType,
      createdAt: serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + SNAP_LIFETIME_MS),
      deliveredAt: null,
      openedAt: null,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToChatSnaps(
  chatId: string,
  uid: string,
  onUpdate: (snaps: ChatSnap[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  const snapsQuery = query(
    collection(db, 'chats', chatId, 'snaps'),
    orderBy('createdAt', 'desc'),
  );
  return onSnapshot(
    snapsQuery,
    (snapshot) => {
      const now = Date.now();
      const snaps = snapshot.docs.map((item) => item.data() as ChatSnap);
      snapshot.docs.forEach((item) => {
        const snap = item.data() as ChatSnap;
        if (snap.expiresAt && snap.expiresAt.toMillis() <= now) {
          deleteDoc(item.ref).catch((error) => {
            console.warn('Expired snap cleanup will retry when the chat is opened:', error);
          });
        } else if (snap.recipientId === uid && !snap.deliveredAt && !snap.openedAt) {
          updateDoc(item.ref, { deliveredAt: serverTimestamp() }).catch((error) => {
            console.warn('Snap delivery status could not be synchronized yet:', error);
          });
        }
      });
      onUpdate(
        snaps.filter((snap) => !snap.expiresAt || snap.expiresAt.toMillis() > now)
          .filter((snap) => snap.senderId === uid || snap.recipientId === uid),
      );
    },
    onError,
  );
}

export async function openChatSnap(
  chatId: string,
  snapId: string,
  recipientUid: string,
): Promise<Pick<ChatSnap, 'mediaUrl' | 'mediaType'>> {
  const snapRef = doc(db, 'chats', chatId, 'snaps', snapId);
  const path = `chats/${chatId}/snaps/${snapId}`;
  try {
    return await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(snapRef);
      if (!snapshot.exists()) throw new Error('This snap is no longer available.');
      const snap = snapshot.data() as ChatSnap;
      if (!isSnapOpenable(snap, recipientUid)) throw new Error('This snap was already opened, expired, or is not addressed to you.');

      transaction.update(snapRef, {
        mediaUrl: '',
        openedAt: serverTimestamp(),
      });
      return { mediaUrl: snap.mediaUrl, mediaType: snap.mediaType };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function dailyPromptResponseRef(chatId: string, dayId: string, uid: string) {
  return doc(db, 'chats', chatId, 'dailyPrompts', dayId, 'responses', uid);
}

export function subscribeToDailyPromptResponse(
  chatId: string,
  dayId: string,
  uid: string,
  onUpdate: (response: DailyPromptResponse | null) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    dailyPromptResponseRef(chatId, dayId, uid),
    (snapshot) => onUpdate(snapshot.exists() ? (snapshot.data() as DailyPromptResponse) : null),
    onError,
  );
}

export async function submitDailyPromptResponse(params: {
  chatId: string;
  dayId: string;
  uid: string;
  promptId: string;
  answer: string;
}): Promise<void> {
  const responseRef = dailyPromptResponseRef(params.chatId, params.dayId, params.uid);
  const path = responseRef.path;
  const answer = params.answer.trim().slice(0, 300);
  if (!answer) throw new Error('Write a response before submitting.');

  try {
    await setDoc(responseRef, {
      uid: params.uid,
      dayId: params.dayId,
      promptId: params.promptId,
      answer,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export const SYNC_CHOICES = ['Coffee date', 'Movie night', 'Sunset walk', 'Surprise me'] as const;
export interface SyncChoice { uid: string; choice: string; createdAt: Timestamp | null }
export function subscribeToSyncChoice(chatId: string, dayId: string, uid: string, onUpdate: (choice: SyncChoice | null) => void, onError: (error: Error) => void): Unsubscribe {
  return onSnapshot(doc(db, 'chats', chatId, 'syncDays', dayId, 'choices', uid), (snapshot) => onUpdate(snapshot.exists() ? snapshot.data() as SyncChoice : null), onError);
}
export async function submitSyncChoice(chatId: string, dayId: string, uid: string, choice: string): Promise<void> {
  if (!(SYNC_CHOICES as readonly string[]).includes(choice)) throw new Error('Choose one of the available plans.');
  const ref = doc(db, 'chats', chatId, 'syncDays', dayId, 'choices', uid);
  try { await setDoc(ref, { uid, choice, createdAt: serverTimestamp() }); }
  catch (error) { handleFirestoreError(error, OperationType.CREATE, ref.path); }
}
