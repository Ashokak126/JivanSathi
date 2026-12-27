import {
  arrayUnion,
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { ChatMessage, ChatThread, LIMITS, UserProfile } from '../types/models';
import { db, handleFirestoreError, OperationType } from './firebase';
import { sendEmailNotification } from './notificationService';
import { isMessageVisibleTo } from '../utils/chatFeatures';

export function buildChatId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}

export async function getOrCreateChatThread(
  currentUser: UserProfile,
  peerUser: UserProfile,
): Promise<ChatThread> {
  const chatId = buildChatId(currentUser.uid, peerUser.uid);
  const chatRef = doc(db, 'chats', chatId);
  try {
    const snap = await getDoc(chatRef);
    if (snap.exists()) {
      return snap.data() as ChatThread;
    }

    const sortedIds = [currentUser.uid, peerUser.uid].sort() as [string, string];
    const payload = {
      id: chatId,
      participantIds: sortedIds,
      participants: {
        [currentUser.uid]: {
          uid: currentUser.uid,
          username: currentUser.username,
          displayName: currentUser.displayName,
          avatarUrl: currentUser.avatarUrl,
        },
        [peerUser.uid]: {
          uid: peerUser.uid,
          username: peerUser.username,
          displayName: peerUser.displayName,
          avatarUrl: peerUser.avatarUrl,
        },
      },
      lastMessageText: '',
      lastMessageSenderId: '',
      lastMessageAt: serverTimestamp(),
      unreadCounts: {
        [currentUser.uid]: 0,
        [peerUser.uid]: 0,
      },
      typing: {
        [currentUser.uid]: false,
        [peerUser.uid]: false,
      },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(chatRef, payload);
    const created = await getDoc(chatRef);
    return created.data() as ChatThread;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `chats/${chatId}`);
  }
}

export function subscribeToChatThreads(
  uid: string,
  onUpdate: (threads: ChatThread[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'chats'),
    where('participantIds', 'array-contains', uid),
    limit(50),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const threads = snapshot.docs
        .map((d) => d.data() as ChatThread)
        .sort(
          (a, b) =>
            (b.lastMessageAt?.toMillis() || b.updatedAt?.toMillis() || 0) -
            (a.lastMessageAt?.toMillis() || a.updatedAt?.toMillis() || 0),
        );
      onUpdate(threads);
    },
    (error) => {
      onError(error);
    },
  );
}

export function subscribeToChatMessages(
  chatId: string,
  uid: string,
  onUpdate: (messages: ChatMessage[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'chats', chatId, 'messages'),
    orderBy('createdAt', 'asc'),
    limit(150),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      onUpdate(snapshot.docs.map((d) => d.data() as ChatMessage).filter((m) => isMessageVisibleTo(m, uid)));
    },
    (error) => {
      onError(error);
    },
  );
}

export async function sendChatMessage(params: {
  chat: ChatThread;
  sender: UserProfile;
  peerUid: string;
  text: string;
  mediaUrl?: string;
  mediaType?: 'none' | 'image' | 'video';
  storyReply?: {
    storyId: string;
    caption: string;
  };
}): Promise<void> {
  const cleanText = params.text.trim().slice(0, LIMITS.MESSAGE_MAX);
  const mediaUrl = (params.mediaUrl || '').slice(0, 1000);
  const mediaType = mediaUrl ? params.mediaType || 'image' : 'none';
  const storyReply = params.storyReply
    ? {
        storyId: params.storyReply.storyId,
        caption: params.storyReply.caption.slice(0, 300),
      }
    : undefined;
  if (!cleanText && !mediaUrl) return;

  const msgRef = doc(collection(db, 'chats', params.chat.id, 'messages'));
  const msgId = msgRef.id;
  const path = `chats/${params.chat.id}/messages/${msgId}`;

  try {
    const freshChat = await getDoc(doc(db, 'chats', params.chat.id));
    const freshData = freshChat.exists() ? (freshChat.data() as ChatThread) : params.chat;
    const currentUnread = freshData.unreadCounts?.[params.peerUid] || 0;

    const preview = cleanText
      ? cleanText.slice(0, 120)
      : mediaType === 'video'
        ? 'Sent a video'
        : 'Sent a photo';

    const batch = writeBatch(db);
    batch.set(msgRef, {
      id: msgId,
      chatId: params.chat.id,
      senderId: params.sender.uid,
      text: cleanText,
      mediaUrl,
      mediaType,
      readBy: [params.sender.uid],
      ...(storyReply ? { storyReply } : {}),
      createdAt: serverTimestamp(),
    });

    batch.update(doc(db, 'chats', params.chat.id), {
      lastMessageText: preview,
      lastMessageSenderId: params.sender.uid,
      lastMessageAt: serverTimestamp(),
      unreadCounts: {
        ...freshData.unreadCounts,
        [params.sender.uid]: 0,
        [params.peerUid]: currentUnread + 1,
      },
      typing: {
        ...freshData.typing,
        [params.sender.uid]: false,
      },
      updatedAt: serverTimestamp(),
    });

    const notifId = `msg_${params.chat.id}_${Date.now()}`;
    const safeAvatar = params.sender.avatarUrl?.startsWith('data:')
      ? ''
      : (params.sender.avatarUrl || '').slice(0, 1000);
    batch.set(doc(db, 'users', params.peerUid, 'notifications', notifId), {
      id: notifId,
      recipientId: params.peerUid,
      actorId: params.sender.uid,
      actorUsername: params.sender.username,
      actorAvatarUrl: safeAvatar,
      type: 'message',
      targetId: params.chat.id,
      previewText: preview,
      isRead: false,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    if (currentUnread === 0) {
      void sendEmailNotification({ type: 'message', chatId: params.chat.id, messageId: msgId });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteSentChatMessage(params: {
  chatId: string;
  messageId: string;
  senderUid: string;
  recipientUid: string;
}): Promise<void> {
  const messageRef = doc(db, 'chats', params.chatId, 'messages', params.messageId);
  const chatRef = doc(db, 'chats', params.chatId);
  const path = `chats/${params.chatId}/messages/${params.messageId}`;

  try {
    await runTransaction(db, async (transaction) => {
      const [messageSnapshot, chatSnapshot] = await Promise.all([
        transaction.get(messageRef),
        transaction.get(chatRef),
      ]);
      if (!messageSnapshot.exists() || !chatSnapshot.exists()) {
        throw new Error('This message is no longer available.');
      }

      const message = messageSnapshot.data() as ChatMessage;
      const chat = chatSnapshot.data() as ChatThread;
      if (message.senderId !== params.senderUid) {
        throw new Error('You can only delete messages you sent.');
      }
      if (!chat.participantIds.includes(params.recipientUid)) {
        throw new Error('The recipient is not part of this conversation.');
      }

      const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
      if (!message.readBy.includes(params.recipientUid)) {
        updates.unreadCounts = {
          ...chat.unreadCounts,
          [params.recipientUid]: Math.max(
            0,
            (chat.unreadCounts?.[params.recipientUid] || 0) - 1,
          ),
        };
      }

      const isLastMessage =
        chat.lastMessageSenderId === params.senderUid &&
        message.createdAt !== null &&
        chat.lastMessageAt?.toMillis() === message.createdAt.toMillis();
      if (isLastMessage) updates.lastMessageText = 'Message deleted';

      transaction.update(chatRef, updates);
      transaction.delete(messageRef);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteChatMessageForMe(chatId: string, messageId: string, uid: string): Promise<void> {
  const messageRef = doc(db, 'chats', chatId, 'messages', messageId);
  try {
    await updateDoc(messageRef, { hiddenFor: arrayUnion(uid) });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, messageRef.path);
  }
}

export async function markChatAsRead(
  chat: ChatThread,
  currentUid: string,
  messages: ChatMessage[],
): Promise<void> {
  const unreadMessages = messages.filter(
    (m) => m.senderId !== currentUid && !m.readBy.includes(currentUid),
  );
  const hasUnreadCount = (chat.unreadCounts?.[currentUid] || 0) > 0;
  if (unreadMessages.length === 0 && !hasUnreadCount) return;

  try {
    const batch = writeBatch(db);
    unreadMessages.slice(-25).forEach((m) => {
      batch.update(doc(db, 'chats', chat.id, 'messages', m.id), {
        readBy: Array.from(new Set([...m.readBy, currentUid])).slice(0, 2),
      });
    });
    if (hasUnreadCount) {
      batch.update(doc(db, 'chats', chat.id), {
        [`unreadCounts.${currentUid}`]: 0,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch {
    // Non-fatal read receipt sync
  }
}

export async function setTypingState(
  chat: ChatThread,
  uid: string,
  isTyping: boolean,
): Promise<void> {
  if (Boolean(chat.typing?.[uid]) === isTyping) return;
  try {
    await updateDoc(doc(db, 'chats', chat.id), {
      [`typing.${uid}`]: isTyping,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal typing status
  }
}
