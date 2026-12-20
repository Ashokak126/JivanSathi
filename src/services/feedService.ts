import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  QueryDocumentSnapshot,
  DocumentData,
} from 'firebase/firestore';
import {
  AppNotification,
  LIMITS,
  MediaKind,
  Post,
  PostComment,
  PostType,
  Story,
  StoryPrivacy,
  UserProfile,
} from '../types/models';
import { db, handleFirestoreError, OperationType } from './firebase';

function safeAvatar(raw?: string): string {
  if (!raw || raw.startsWith('data:')) return '';
  return raw.slice(0, 1000);
}

export function extractHashtags(caption: string, extraTags: string[] = []): string[] {
  const fromCaption = Array.from(caption.matchAll(/#([a-zA-Z0-9_]{2,40})/g)).map((m) =>
    m[1].toLowerCase(),
  );
  const cleanedExtra = extraTags
    .map((t) => t.replace(/^#/, '').trim().toLowerCase())
    .filter((t) => /^[a-z0-9_]{2,40}$/.test(t));
  return Array.from(new Set([...fromCaption, ...cleanedExtra])).slice(0, LIMITS.HASHTAGS_MAX);
}

export async function createPost(params: {
  author: UserProfile;
  type: PostType;
  mediaType: MediaKind;
  mediaUrls: string[];
  caption: string;
  hashtags: string[];
  location: string;
}): Promise<Post> {
  const postRef = doc(collection(db, 'posts'));
  const postId = postRef.id;
  const path = `posts/${postId}`;

  try {
    const authorSnap = await getDoc(doc(db, 'users', params.author.uid));
    const currentPostsCount = authorSnap.exists()
      ? (authorSnap.data() as UserProfile).postsCount
      : params.author.postsCount;

    const payload = {
      id: postId,
      authorId: params.author.uid,
      authorUsername: params.author.username,
      authorDisplayName: params.author.displayName,
      authorAvatarUrl: safeAvatar(params.author.avatarUrl),
      authorIsPrivate: params.author.isPrivate,
      type: params.type,
      mediaType: params.mediaType,
      mediaUrls: params.mediaUrls.slice(0, LIMITS.MEDIA_MAX),
      caption: params.caption.trim().slice(0, LIMITS.CAPTION_MAX),
      hashtags: params.hashtags.slice(0, LIMITS.HASHTAGS_MAX),
      location: params.location.trim().slice(0, LIMITS.LOCATION_MAX),
      likesCount: 0,
      commentsCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(postRef, payload);
    batch.set(doc(db, 'users', params.author.uid, 'posts', postId), payload);
    batch.update(doc(db, 'users', params.author.uid), {
      postsCount: currentPostsCount + 1,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    const createdSnap = await getDoc(postRef);
    return createdSnap.data() as Post;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteOwnPost(authorUid: string, postId: string): Promise<void> {
  const path = `posts/${postId}`;
  try {
    const authorSnap = await getDoc(doc(db, 'users', authorUid));
    const currentPostsCount = authorSnap.exists() ? (authorSnap.data() as UserProfile).postsCount : 0;

    const batch = writeBatch(db);
    batch.delete(doc(db, 'posts', postId));
    batch.delete(doc(db, 'users', authorUid, 'posts', postId));
    batch.update(doc(db, 'users', authorUid), {
      postsCount: Math.max(0, currentPostsCount - 1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function getPublicFeedPosts(params?: {
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  typeFilter?: PostType;
}): Promise<{ posts: Post[]; lastDoc: QueryDocumentSnapshot<DocumentData> | null }> {
  const pageSize = params?.pageSize || 15;
  try {
    const constraints = [
      where('authorIsPrivate', '==', false),
      ...(params?.typeFilter ? [where('type', '==', params.typeFilter)] : []),
      orderBy('createdAt', 'desc'),
      ...(params?.cursor ? [startAfter(params.cursor)] : []),
      limit(pageSize),
    ];
    const snap = await getDocs(query(collection(db, 'posts'), ...constraints));
    return {
      posts: snap.docs.map((d) => d.data() as Post),
      lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    };
  } catch (error) {
    // Fallback without composite index if Firestore index is still building
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('index')) {
      const snap = await getDocs(
        query(collection(db, 'posts'), where('authorIsPrivate', '==', false), limit(30)),
      );
      const items = snap.docs
        .map((d) => d.data() as Post)
        .filter((p) => !params?.typeFilter || p.type === params.typeFilter)
        .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
      return { posts: items.slice(0, pageSize), lastDoc: null };
    }
    handleFirestoreError(error, OperationType.LIST, 'posts');
  }
}

export async function getFollowingFeedPosts(currentUid: string): Promise<Post[]> {
  try {
    const followingSnap = await getDocs(
      query(collection(db, 'users', currentUid, 'following'), limit(20)),
    );
    const uids = [currentUid, ...followingSnap.docs.map((d) => d.id)];
    const results = await Promise.all(
      uids.map(async (uid) => {
        try {
          const snap = await getDocs(
            query(collection(db, 'users', uid, 'posts'), orderBy('createdAt', 'desc'), limit(10)),
          );
          return snap.docs.map((d) => d.data() as Post);
        } catch {
          return [] as Post[];
        }
      }),
    );
    return results
      .flat()
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${currentUid}/following`);
  }
}

export async function getUserProfilePosts(targetUid: string): Promise<Post[]> {
  const path = `users/${targetUid}/posts`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', targetUid, 'posts'), orderBy('createdAt', 'desc'), limit(50)),
    );
    return snap.docs.map((d) => d.data() as Post);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getSavedPosts(uid: string): Promise<Post[]> {
  const path = `users/${uid}/savedPosts`;
  try {
    const savedSnap = await getDocs(
      query(collection(db, 'users', uid, 'savedPosts'), orderBy('savedAt', 'desc'), limit(40)),
    );
    const posts = await Promise.all(
      savedSnap.docs.map(async (d) => {
        try {
          const postSnap = await getDoc(doc(db, 'posts', d.id));
          return postSnap.exists() ? (postSnap.data() as Post) : null;
        } catch {
          return null;
        }
      }),
    );
    return posts.filter((p): p is Post => p !== null);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function isPostLiked(postId: string, uid: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'posts', postId, 'likes', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function isPostSaved(uid: string, postId: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'savedPosts', postId));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function toggleLikePost(
  currentUser: UserProfile,
  post: Post,
  currentlyLiked: boolean,
): Promise<number> {
  const path = `posts/${post.id}/likes/${currentUser.uid}`;
  try {
    const freshSnap = await getDoc(doc(db, 'posts', post.id));
    const currentLikes = freshSnap.exists() ? (freshSnap.data() as Post).likesCount : post.likesCount;
    const nextLikes = currentlyLiked ? Math.max(0, currentLikes - 1) : currentLikes + 1;

    const batch = writeBatch(db);
    if (currentlyLiked) {
      batch.delete(doc(db, 'posts', post.id, 'likes', currentUser.uid));
    } else {
      batch.set(doc(db, 'posts', post.id, 'likes', currentUser.uid), {
        userId: currentUser.uid,
        createdAt: serverTimestamp(),
      });
      if (post.authorId !== currentUser.uid) {
        const notifId = `like_${post.id}_${currentUser.uid}_${Date.now()}`;
        batch.set(doc(db, 'users', post.authorId, 'notifications', notifId), {
          id: notifId,
          recipientId: post.authorId,
          actorId: currentUser.uid,
          actorUsername: currentUser.username,
          actorAvatarUrl: safeAvatar(currentUser.avatarUrl),
          type: 'like',
          targetId: post.id,
          previewText: post.caption ? `liked "${post.caption.slice(0, 60)}"` : 'liked your post',
          isRead: false,
          createdAt: serverTimestamp(),
        });
      }
    }

    batch.update(doc(db, 'posts', post.id), { likesCount: nextLikes });
    batch.update(doc(db, 'users', post.authorId, 'posts', post.id), { likesCount: nextLikes });
    await batch.commit();
    return nextLikes;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleSavePost(uid: string, post: Post, currentlySaved: boolean): Promise<boolean> {
  const path = `users/${uid}/savedPosts/${post.id}`;
  try {
    if (currentlySaved) {
      await deleteDoc(doc(db, 'users', uid, 'savedPosts', post.id));
      return false;
    } else {
      await setDoc(doc(db, 'users', uid, 'savedPosts', post.id), {
        postId: post.id,
        authorId: post.authorId,
        savedAt: serverTimestamp(),
      });
      return true;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getPostComments(postId: string): Promise<PostComment[]> {
  const path = `posts/${postId}/comments`;
  try {
    const snap = await getDocs(
      query(collection(db, 'posts', postId, 'comments'), orderBy('createdAt', 'asc'), limit(100)),
    );
    return snap.docs.map((d) => d.data() as PostComment);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addPostComment(
  currentUser: UserProfile,
  post: Post,
  text: string,
): Promise<{ comment: PostComment; commentsCount: number }> {
  const commentRef = doc(collection(db, 'posts', post.id, 'comments'));
  const commentId = commentRef.id;
  const path = `posts/${post.id}/comments/${commentId}`;
  const cleanText = text.trim().slice(0, LIMITS.COMMENT_MAX);
  if (!cleanText) throw new Error('Comment cannot be empty.');

  try {
    const freshSnap = await getDoc(doc(db, 'posts', post.id));
    const currentCount = freshSnap.exists()
      ? (freshSnap.data() as Post).commentsCount
      : post.commentsCount;
    const nextCount = currentCount + 1;

    const batch = writeBatch(db);
    batch.set(commentRef, {
      id: commentId,
      postId: post.id,
      authorId: currentUser.uid,
      authorUsername: currentUser.username,
      authorAvatarUrl: safeAvatar(currentUser.avatarUrl),
      text: cleanText,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'posts', post.id), { commentsCount: nextCount });
    batch.update(doc(db, 'users', post.authorId, 'posts', post.id), { commentsCount: nextCount });

    if (post.authorId !== currentUser.uid) {
      const notifId = `comment_${commentId}`;
      batch.set(doc(db, 'users', post.authorId, 'notifications', notifId), {
        id: notifId,
        recipientId: post.authorId,
        actorId: currentUser.uid,
        actorUsername: currentUser.username,
        actorAvatarUrl: safeAvatar(currentUser.avatarUrl),
        type: 'comment',
        targetId: post.id,
        previewText: cleanText.slice(0, 100),
        isRead: false,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    const createdSnap = await getDoc(commentRef);
    return { comment: createdSnap.data() as PostComment, commentsCount: nextCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deletePostComment(post: Post, commentId: string): Promise<number> {
  const path = `posts/${post.id}/comments/${commentId}`;
  try {
    const freshSnap = await getDoc(doc(db, 'posts', post.id));
    const currentCount = freshSnap.exists()
      ? (freshSnap.data() as Post).commentsCount
      : post.commentsCount;
    const nextCount = Math.max(0, currentCount - 1);

    const batch = writeBatch(db);
    batch.delete(doc(db, 'posts', post.id, 'comments', commentId));
    batch.update(doc(db, 'posts', post.id), { commentsCount: nextCount });
    batch.update(doc(db, 'users', post.authorId, 'posts', post.id), { commentsCount: nextCount });
    await batch.commit();
    return nextCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteOwnStory(authorUid: string, storyId: string): Promise<void> {
  const path = `stories/${storyId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'stories', storyId));
    batch.delete(doc(db, 'users', authorUid, 'stories', storyId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createStory(params: {
  author: UserProfile;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  caption: string;
  privacy: StoryPrivacy;
}): Promise<Story> {
  const storyRef = doc(collection(db, 'stories'));
  const storyId = storyRef.id;
  const expiresAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);
  const payload = {
    id: storyId,
    authorId: params.author.uid,
    authorUsername: params.author.username,
    authorAvatarUrl: safeAvatar(params.author.avatarUrl),
    mediaUrl: params.mediaUrl,
    mediaType: params.mediaType,
    caption: params.caption.trim().slice(0, LIMITS.STORY_CAPTION_MAX),
    privacy: params.privacy,
    viewsCount: 0,
    createdAt: serverTimestamp(),
    expiresAt,
  };

  try {
    const batch = writeBatch(db);
    batch.set(storyRef, payload);
    batch.set(doc(db, 'users', params.author.uid, 'stories', storyId), payload);
    await batch.commit();
    const created = await getDoc(storyRef);
    return created.data() as Story;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `stories/${storyId}`);
  }
}

export async function getActiveStories(currentUid: string): Promise<Story[]> {
  try {
    // 1. Fetch public stories (single-field filter avoids composite index requirements)
    const [publicSnap, followingSnap] = await Promise.all([
      getDocs(
        query(collection(db, 'stories'), where('privacy', '==', 'everyone'), limit(50)),
      ).catch(() => null),
      getDocs(query(collection(db, 'users', currentUid, 'following'), limit(25))),
    ]);

    const authorIds = Array.from(
      new Set([currentUid, ...followingSnap.docs.map((d) => d.id)]),
    );

    const scopedResults = await Promise.all(
      authorIds.map(async (uid) => {
        try {
          if (uid === currentUid) {
            const ownSnap = await getDocs(
              query(collection(db, 'users', uid, 'stories'), limit(20)),
            );
            return ownSnap.docs.map((d) => d.data() as Story);
          }

          const [followersSnap, friendsSnap] = await Promise.all([
            getDocs(
              query(collection(db, 'users', uid, 'stories'), where('privacy', '==', 'followers'), limit(10)),
            ).catch(() => null),
            getDocs(
              query(collection(db, 'users', uid, 'stories'), where('privacy', '==', 'friends'), limit(10)),
            ).catch(() => null),
          ]);
          return [
            ...(followersSnap ? followersSnap.docs.map((d) => d.data() as Story) : []),
            ...(friendsSnap ? friendsSnap.docs.map((d) => d.data() as Story) : []),
          ];
        } catch {
          return [] as Story[];
        }
      }),
    );

    const map = new Map<string, Story>();
    [...(publicSnap ? publicSnap.docs.map((d) => d.data() as Story) : []), ...scopedResults.flat()].forEach(
      (s) => {
        if ((s.expiresAt?.toMillis() || 0) > Date.now()) {
          map.set(s.id, s);
        }
      },
    );

    return Array.from(map.values()).sort(
      (a, b) => (a.createdAt?.toMillis() || 0) - (b.createdAt?.toMillis() || 0),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'stories');
  }
}

export async function markStoryViewed(viewerUid: string, story: Story): Promise<void> {
  if (story.authorId === viewerUid) return;
  const viewRef = doc(db, 'stories', story.id, 'views', viewerUid);
  try {
    const snap = await getDoc(viewRef);
    if (snap.exists()) return;
    const fresh = await getDoc(doc(db, 'stories', story.id));
    const currentViews = fresh.exists() ? (fresh.data() as Story).viewsCount : story.viewsCount;

    const batch = writeBatch(db);
    batch.set(viewRef, { viewerId: viewerUid, viewedAt: serverTimestamp() });
    batch.update(doc(db, 'stories', story.id), { viewsCount: currentViews + 1 });
    batch.update(doc(db, 'users', story.authorId, 'stories', story.id), {
      viewsCount: currentViews + 1,
    });
    await batch.commit();
  } catch {
    // Best-effort view tracking
  }
}

export async function searchUsersByUsername(term: string): Promise<UserProfile[]> {
  const clean = term.trim().toLowerCase().replace(/^@+/, '');
  try {
    if (!clean) {
      const snap = await getDocs(query(collection(db, 'users'), limit(25)));
      return snap.docs.map((d) => d.data() as UserProfile);
    }
    const snap = await getDocs(
      query(
        collection(db, 'users'),
        where('username', '>=', clean),
        where('username', '<=', `${clean}\uf8ff`),
        limit(25),
      ),
    );
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function searchPublicPosts(term: string): Promise<Post[]> {
  const clean = term.trim().toLowerCase().replace(/^#/, '');
  try {
    const snap = await getDocs(
      query(collection(db, 'posts'), where('authorIsPrivate', '==', false), limit(50)),
    );
    const all = snap.docs
      .map((d) => d.data() as Post)
      .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));

    if (!clean) return all;
    return all.filter(
      (p) =>
        p.caption.toLowerCase().includes(clean) ||
        p.hashtags.some((h) => h.toLowerCase().includes(clean)) ||
        p.location.toLowerCase().includes(clean) ||
        p.authorUsername.toLowerCase().includes(clean),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'posts');
  }
}

export async function getNotifications(uid: string): Promise<AppNotification[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'users', uid, 'notifications'),
        orderBy('createdAt', 'desc'),
        limit(50),
      ),
    );
    return snap.docs.map((d) => d.data() as AppNotification);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/notifications`);
  }
}

export async function markAllNotificationsRead(uid: string, notifications: AppNotification[]): Promise<void> {
  const unread = notifications.filter((n) => !n.isRead);
  if (unread.length === 0) return;
  try {
    const batch = writeBatch(db);
    unread.slice(0, 30).forEach((n) => {
      batch.update(doc(db, 'users', uid, 'notifications', n.id), { isRead: true });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/notifications`);
  }
}

export async function markNotificationRead(uid: string, notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'notifications', notificationId), { isRead: true });
  } catch {
    // Non-fatal
  }
}
