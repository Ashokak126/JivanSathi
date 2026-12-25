import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
} from 'firebase/firestore';
import { AppNotification } from '../types/models';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

const SETTINGS_DOC_ID = 'notification-settings';

export type EmailNotificationEvent =
  | { type: 'message'; chatId: string; messageId: string }
  | { type: 'call'; callId: string };

export async function getNotificationPreference(uid: string): Promise<boolean> {
  const path = `users/${uid}/private/${SETTINGS_DOC_ID}`;
  try {
    const snapshot = await getDoc(doc(db, 'users', uid, 'private', SETTINGS_DOC_ID));
    return snapshot.exists() ? snapshot.data().enabled === true : true;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function setNotificationPreference(uid: string, enabled: boolean): Promise<void> {
  const path = `users/${uid}/private/${SETTINGS_DOC_ID}`;
  try {
    await setDoc(doc(db, 'users', uid, 'private', SETTINGS_DOC_ID), {
      uid,
      enabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToUserNotifications(
  uid: string,
  onUpdate: (notifications: AppNotification[], newMessages: AppNotification[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  const notificationsQuery = query(
    collection(db, 'users', uid, 'notifications'),
    orderBy('createdAt', 'desc'),
    limit(50),
  );
  let isInitialSnapshot = true;

  return onSnapshot(
    notificationsQuery,
    (snapshot) => {
      const notifications = snapshot.docs.map((item) => item.data() as AppNotification);
      const newMessages = isInitialSnapshot
        ? []
        : snapshot
            .docChanges()
            .filter((change) => change.type === 'added')
            .map((change) => change.doc.data() as AppNotification)
            .filter((notification) => notification.type === 'message');
      isInitialSnapshot = false;
      onUpdate(notifications, newMessages);
    },
    (error) => onError(error),
  );
}

export function showBrowserNotification(
  title: string,
  body: string,
  tag: string,
  onClick: () => void,
  requireInteraction = false,
): void {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;

  try {
    const notification = new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag,
      requireInteraction,
    });
    notification.onclick = () => {
      notification.close();
      onClick();
    };
  } catch (error) {
    console.warn('Browser notification could not be shown:', error);
  }
}

export async function sendEmailNotification(event: EmailNotificationEvent): Promise<void> {
  const endpoint = import.meta.env.VITE_GOOGLE_APPS_SCRIPT_EMAIL_URL?.trim();
  if (!endpoint) return;

  const user = auth.currentUser;
  if (!user) {
    console.warn('Email notification was not sent because no user is signed in.');
    return;
  }

  try {
    const idToken = await user.getIdToken();
    await fetch(endpoint, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ ...event, idToken }),
    });
  } catch (error) {
    console.error('Could not submit email notification:', error);
  }
}
