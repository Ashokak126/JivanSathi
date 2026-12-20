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
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  FollowRequest,
  FriendRequest,
  LIMITS,
  SocialEdge,
  StoryPrivacy,
  UserPrivateAccount,
  UserProfile,
} from '../types/models';
import { db, handleFirestoreError, OperationType } from './firebase';

export async function getPrivateAccount(uid: string): Promise<UserPrivateAccount | null> {
  const path = `users/${uid}/private/account`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'account'));
    return snap.exists() ? (snap.data() as UserPrivateAccount) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateOwnProfile(
  uid: string,
  updates: {
    displayName: string;
    bio: string;
    avatarUrl: string;
    coverUrl?: string;
    isPrivate: boolean;
    storyPrivacy?: StoryPrivacy;
  },
  email?: string,
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const prevSnap = await getDoc(doc(db, 'users', uid));
    const prevPrivate = prevSnap.exists() ? (prevSnap.data() as UserProfile).isPrivate : false;

    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      displayName: updates.displayName.trim().slice(0, LIMITS.DISPLAY_NAME_MAX),
      bio: updates.bio.trim().slice(0, LIMITS.BIO_MAX),
      avatarUrl: updates.avatarUrl.slice(0, 1000),
      coverUrl: (updates.coverUrl || '').slice(0, 1000),
      isPrivate: updates.isPrivate,
      updatedAt: serverTimestamp(),
    });

    if (updates.storyPrivacy) {
      const privRef = doc(db, 'users', uid, 'private', 'account');
      const privSnap = await getDoc(privRef);
      if (privSnap.exists()) {
        batch.update(privRef, {
          storyPrivacy: updates.storyPrivacy,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(privRef, {
          uid,
          email: (email || '').slice(0, 254),
          storyPrivacy: updates.storyPrivacy,
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();

    // Propagate authorIsPrivate / avatar / displayName to user's own posts so feed privacy stays accurate
    if (prevPrivate !== updates.isPrivate || prevSnap.exists()) {
      const userPostsSnap = await getDocs(
        query(collection(db, 'users', uid, 'posts'), limit(50)),
      );
      if (!userPostsSnap.empty) {
        const postBatch = writeBatch(db);
        userPostsSnap.docs.forEach((d) => {
          postBatch.update(doc(db, 'posts', d.id), {
            authorDisplayName: updates.displayName.trim().slice(0, LIMITS.DISPLAY_NAME_MAX),
            authorAvatarUrl: updates.avatarUrl.slice(0, 1000),
            authorIsPrivate: updates.isPrivate,
            updatedAt: serverTimestamp(),
          });
          postBatch.update(doc(db, 'users', uid, 'posts', d.id), {
            authorDisplayName: updates.displayName.trim().slice(0, LIMITS.DISPLAY_NAME_MAX),
            authorAvatarUrl: updates.avatarUrl.slice(0, 1000),
            authorIsPrivate: updates.isPrivate,
            updatedAt: serverTimestamp(),
          });
        });
        await postBatch.commit();
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function checkRelationship(currentUid: string, targetUid: string) {
  try {
    const [followingSnap, followerSnap, friendSnap, followReqSnap, sentFriendReqSnap, recvFriendReqSnap, blockedSnap, blockedBySnap] =
      await Promise.all([
        getDoc(doc(db, 'users', currentUid, 'following', targetUid)),
        getDoc(doc(db, 'users', currentUid, 'followers', targetUid)),
        getDoc(doc(db, 'users', currentUid, 'friends', targetUid)),
        getDoc(doc(db, 'followRequests', `${currentUid}_${targetUid}`)),
        getDoc(doc(db, 'friendRequests', `${currentUid}_${targetUid}`)),
        getDoc(doc(db, 'friendRequests', `${targetUid}_${currentUid}`)),
        getDoc(doc(db, 'users', currentUid, 'blocked', targetUid)),
        getDoc(doc(db, 'users', targetUid, 'blocked', currentUid)).catch(() => null),
      ]);

    const followRequestPending =
      followReqSnap.exists() && (followReqSnap.data() as FollowRequest).status === 'pending';

    let friendStatus: 'none' | 'friends' | 'sent' | 'received' = 'none';
    if (friendSnap.exists()) {
      friendStatus = 'friends';
    } else if (sentFriendReqSnap.exists() && (sentFriendReqSnap.data() as FriendRequest).status === 'pending') {
      friendStatus = 'sent';
    } else if (recvFriendReqSnap.exists() && (recvFriendReqSnap.data() as FriendRequest).status === 'pending') {
      friendStatus = 'received';
    }

    return {
      isFollowing: followingSnap.exists(),
      isFollower: followerSnap.exists(),
      isFriend: friendSnap.exists(),
      followRequestPending,
      friendStatus,
      isBlocked: blockedSnap.exists(),
      isBlockedByTarget: Boolean(blockedBySnap && blockedBySnap.exists()),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${currentUid}/following/${targetUid}`);
  }
}

export async function followOrRequestUser(
  currentUser: UserProfile,
  targetUser: UserProfile,
): Promise<'following' | 'requested'> {
  if (currentUser.uid === targetUser.uid) throw new Error('You cannot follow yourself.');
  const path = `users/${targetUser.uid}/followers/${currentUser.uid}`;
  try {
    const [selfSnap, targetSnap, existingFollowerSnap, existingFollowingSnap] = await Promise.all([
      getDoc(doc(db, 'users', currentUser.uid)),
      getDoc(doc(db, 'users', targetUser.uid)),
      getDoc(doc(db, 'users', targetUser.uid, 'followers', currentUser.uid)).catch(() => null),
      getDoc(doc(db, 'users', currentUser.uid, 'following', targetUser.uid)).catch(() => null),
    ]);

    const freshSelf = selfSnap.exists() ? (selfSnap.data() as UserProfile) : currentUser;
    const freshTarget = targetSnap.exists() ? (targetSnap.data() as UserProfile) : targetUser;

    const safeSelfDisplay =
      (freshSelf.displayName || freshSelf.username || 'Member').trim().slice(0, LIMITS.DISPLAY_NAME_MAX) ||
      freshSelf.username;
    const safeSelfAvatar = (freshSelf.avatarUrl || '').slice(0, 1000);
    const safeTargetDisplay =
      (freshTarget.displayName || freshTarget.username || 'Member').trim().slice(0, LIMITS.DISPLAY_NAME_MAX) ||
      freshTarget.username;
    const safeTargetAvatar = (freshTarget.avatarUrl || '').slice(0, 1000);

    if (freshTarget.isPrivate) {
      const reqId = `${currentUser.uid}_${targetUser.uid}`;
      const batch = writeBatch(db);
      batch.set(doc(db, 'followRequests', reqId), {
        id: reqId,
        fromUid: currentUser.uid,
        fromUsername: freshSelf.username,
        fromDisplayName: safeSelfDisplay,
        fromAvatarUrl: safeSelfAvatar,
        toUid: targetUser.uid,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const notifId = `follow_req_${reqId}_${Date.now()}`;
      batch.set(doc(db, 'users', targetUser.uid, 'notifications', notifId), {
        id: notifId,
        recipientId: targetUser.uid,
        actorId: currentUser.uid,
        actorUsername: freshSelf.username,
        actorAvatarUrl: safeSelfAvatar,
        type: 'follow_request',
        targetId: reqId,
        previewText: 'requested to follow you',
        isRead: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      return 'requested';
    }

    const selfCount = Number.isInteger(freshSelf.followingCount) ? freshSelf.followingCount : 0;
    const targetCount = Number.isInteger(freshTarget.followersCount) ? freshTarget.followersCount : 0;
    const hasFollowerEdge = Boolean(existingFollowerSnap && existingFollowerSnap.exists());
    const hasFollowingEdge = Boolean(existingFollowingSnap && existingFollowingSnap.exists());

    if (hasFollowerEdge && hasFollowingEdge) {
      return 'following';
    }

    const batch = writeBatch(db);
    if (!hasFollowerEdge) {
      batch.set(doc(db, 'users', targetUser.uid, 'followers', currentUser.uid), {
        uid: currentUser.uid,
        username: freshSelf.username,
        displayName: safeSelfDisplay,
        avatarUrl: safeSelfAvatar,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', targetUser.uid), {
        followersCount: targetCount + 1,
      });
    }
    if (!hasFollowingEdge) {
      batch.set(doc(db, 'users', currentUser.uid, 'following', targetUser.uid), {
        uid: targetUser.uid,
        username: freshTarget.username,
        displayName: safeTargetDisplay,
        avatarUrl: safeTargetAvatar,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', currentUser.uid), {
        followingCount: selfCount + 1,
        updatedAt: serverTimestamp(),
      });
    }
    const notifId = `follow_${currentUser.uid}_${Date.now()}`;
    batch.set(doc(db, 'users', targetUser.uid, 'notifications', notifId), {
      id: notifId,
      recipientId: targetUser.uid,
      actorId: currentUser.uid,
      actorUsername: freshSelf.username,
      actorAvatarUrl: safeSelfAvatar,
      type: 'follow',
      targetId: currentUser.uid,
      previewText: 'started following you',
      isRead: false,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return 'following';
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function cancelFollowRequest(fromUid: string, toUid: string): Promise<void> {
  const reqId = `${fromUid}_${toUid}`;
  try {
    await deleteDoc(doc(db, 'followRequests', reqId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `followRequests/${reqId}`);
  }
}

export async function unfollowUser(currentUid: string, targetUid: string): Promise<void> {
  const path = `users/${targetUid}/followers/${currentUid}`;
  try {
    const [selfSnap, targetSnap, followerSnap, followingSnap] = await Promise.all([
      getDoc(doc(db, 'users', currentUid)),
      getDoc(doc(db, 'users', targetUid)),
      getDoc(doc(db, 'users', targetUid, 'followers', currentUid)).catch(() => null),
      getDoc(doc(db, 'users', currentUid, 'following', targetUid)).catch(() => null),
    ]);
    const selfCount = selfSnap.exists() && Number.isInteger((selfSnap.data() as UserProfile).followingCount)
      ? (selfSnap.data() as UserProfile).followingCount
      : 0;
    const targetCount = targetSnap.exists() && Number.isInteger((targetSnap.data() as UserProfile).followersCount)
      ? (targetSnap.data() as UserProfile).followersCount
      : 0;

    const batch = writeBatch(db);
    if (followerSnap && followerSnap.exists()) {
      batch.delete(doc(db, 'users', targetUid, 'followers', currentUid));
      if (targetCount > 0) {
        batch.update(doc(db, 'users', targetUid), {
          followersCount: targetCount - 1,
        });
      }
    }
    if (followingSnap && followingSnap.exists()) {
      batch.delete(doc(db, 'users', currentUid, 'following', targetUid));
      if (selfCount > 0) {
        batch.update(doc(db, 'users', currentUid), {
          followingCount: selfCount - 1,
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function respondToFollowRequest(
  currentUser: UserProfile,
  req: FollowRequest,
  accept: boolean,
): Promise<void> {
  const path = `followRequests/${req.id}`;
  try {
    if (!accept) {
      await updateDoc(doc(db, 'followRequests', req.id), {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const [selfSnap, fromSnap, existingFollower, existingFollowing] = await Promise.all([
      getDoc(doc(db, 'users', currentUser.uid)),
      getDoc(doc(db, 'users', req.fromUid)),
      getDoc(doc(db, 'users', currentUser.uid, 'followers', req.fromUid)).catch(() => null),
      getDoc(doc(db, 'users', req.fromUid, 'following', currentUser.uid)).catch(() => null),
    ]);
    const selfFollowers = selfSnap.exists() && Number.isInteger((selfSnap.data() as UserProfile).followersCount)
      ? (selfSnap.data() as UserProfile).followersCount
      : 0;
    const fromFollowing = fromSnap.exists() && Number.isInteger((fromSnap.data() as UserProfile).followingCount)
      ? (fromSnap.data() as UserProfile).followingCount
      : 0;

    const batch = writeBatch(db);
    batch.update(doc(db, 'followRequests', req.id), {
      status: 'accepted',
      updatedAt: serverTimestamp(),
    });
    if (!existingFollower || !existingFollower.exists()) {
      batch.set(doc(db, 'users', currentUser.uid, 'followers', req.fromUid), {
        uid: req.fromUid,
        username: req.fromUsername,
        displayName: (req.fromDisplayName || req.fromUsername).slice(0, LIMITS.DISPLAY_NAME_MAX),
        avatarUrl: (req.fromAvatarUrl || '').slice(0, 1000),
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', currentUser.uid), {
        followersCount: selfFollowers + 1,
        updatedAt: serverTimestamp(),
      });
    }
    if (!existingFollowing || !existingFollowing.exists()) {
      batch.set(doc(db, 'users', req.fromUid, 'following', currentUser.uid), {
        uid: currentUser.uid,
        username: currentUser.username,
        displayName: (currentUser.displayName || currentUser.username).slice(0, LIMITS.DISPLAY_NAME_MAX),
        avatarUrl: (currentUser.avatarUrl || '').slice(0, 1000),
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', req.fromUid), {
        followingCount: fromFollowing + 1,
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function sendFriendRequest(
  currentUser: UserProfile,
  targetUser: UserProfile,
): Promise<void> {
  const reqId = `${currentUser.uid}_${targetUser.uid}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'friendRequests', reqId), {
      id: reqId,
      fromUid: currentUser.uid,
      fromUsername: currentUser.username,
      fromDisplayName: currentUser.displayName,
      fromAvatarUrl: currentUser.avatarUrl,
      toUid: targetUser.uid,
      toUsername: targetUser.username,
      toDisplayName: targetUser.displayName,
      toAvatarUrl: targetUser.avatarUrl,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const notifId = `friend_req_${reqId}_${Date.now()}`;
    batch.set(doc(db, 'users', targetUser.uid, 'notifications', notifId), {
      id: notifId,
      recipientId: targetUser.uid,
      actorId: currentUser.uid,
      actorUsername: currentUser.username,
      actorAvatarUrl: currentUser.avatarUrl,
      type: 'friend_request',
      targetId: reqId,
      previewText: 'sent you a friend request',
      isRead: false,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `friendRequests/${reqId}`);
  }
}

export async function cancelFriendRequest(fromUid: string, toUid: string): Promise<void> {
  const reqId = `${fromUid}_${toUid}`;
  try {
    await deleteDoc(doc(db, 'friendRequests', reqId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `friendRequests/${reqId}`);
  }
}

export async function respondToFriendRequest(
  currentUser: UserProfile,
  req: FriendRequest,
  accept: boolean,
): Promise<void> {
  try {
    if (!accept) {
      await updateDoc(doc(db, 'friendRequests', req.id), {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const [selfSnap, fromSnap, existingSelfFriend, existingFromFriend] = await Promise.all([
      getDoc(doc(db, 'users', currentUser.uid)),
      getDoc(doc(db, 'users', req.fromUid)),
      getDoc(doc(db, 'users', currentUser.uid, 'friends', req.fromUid)).catch(() => null),
      getDoc(doc(db, 'users', req.fromUid, 'friends', currentUser.uid)).catch(() => null),
    ]);
    const selfFriends = selfSnap.exists() && Number.isInteger((selfSnap.data() as UserProfile).friendsCount)
      ? (selfSnap.data() as UserProfile).friendsCount
      : 0;
    const fromFriends = fromSnap.exists() && Number.isInteger((fromSnap.data() as UserProfile).friendsCount)
      ? (fromSnap.data() as UserProfile).friendsCount
      : 0;

    const batch = writeBatch(db);
    batch.update(doc(db, 'friendRequests', req.id), {
      status: 'accepted',
      updatedAt: serverTimestamp(),
    });
    if (!existingSelfFriend || !existingSelfFriend.exists()) {
      batch.set(doc(db, 'users', currentUser.uid, 'friends', req.fromUid), {
        uid: req.fromUid,
        username: req.fromUsername,
        displayName: (req.fromDisplayName || req.fromUsername).slice(0, LIMITS.DISPLAY_NAME_MAX),
        avatarUrl: (req.fromAvatarUrl || '').slice(0, 1000),
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', currentUser.uid), {
        friendsCount: selfFriends + 1,
        updatedAt: serverTimestamp(),
      });
    }
    if (!existingFromFriend || !existingFromFriend.exists()) {
      batch.set(doc(db, 'users', req.fromUid, 'friends', currentUser.uid), {
        uid: currentUser.uid,
        username: currentUser.username,
        displayName: (currentUser.displayName || currentUser.username).slice(0, LIMITS.DISPLAY_NAME_MAX),
        avatarUrl: (currentUser.avatarUrl || '').slice(0, 1000),
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', req.fromUid), {
        friendsCount: fromFriends + 1,
      });
    }
    const notifId = `friend_accept_${currentUser.uid}_${Date.now()}`;
    batch.set(doc(db, 'users', req.fromUid, 'notifications', notifId), {
      id: notifId,
      recipientId: req.fromUid,
      actorId: currentUser.uid,
      actorUsername: currentUser.username,
      actorAvatarUrl: (currentUser.avatarUrl || '').slice(0, 1000),
      type: 'friend_accept',
      targetId: currentUser.uid,
      previewText: 'accepted your friend request',
      isRead: false,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `friendRequests/${req.id}`);
  }
}

export async function removeFriend(currentUid: string, targetUid: string): Promise<void> {
  try {
    const [selfSnap, targetSnap, selfFriendEdge, targetFriendEdge] = await Promise.all([
      getDoc(doc(db, 'users', currentUid)),
      getDoc(doc(db, 'users', targetUid)),
      getDoc(doc(db, 'users', currentUid, 'friends', targetUid)).catch(() => null),
      getDoc(doc(db, 'users', targetUid, 'friends', currentUid)).catch(() => null),
    ]);
    const selfFriends = selfSnap.exists() && Number.isInteger((selfSnap.data() as UserProfile).friendsCount)
      ? (selfSnap.data() as UserProfile).friendsCount
      : 0;
    const targetFriends = targetSnap.exists() && Number.isInteger((targetSnap.data() as UserProfile).friendsCount)
      ? (targetSnap.data() as UserProfile).friendsCount
      : 0;

    const batch = writeBatch(db);
    if (selfFriendEdge && selfFriendEdge.exists()) {
      batch.delete(doc(db, 'users', currentUid, 'friends', targetUid));
      if (selfFriends > 0) {
        batch.update(doc(db, 'users', currentUid), {
          friendsCount: selfFriends - 1,
          updatedAt: serverTimestamp(),
        });
      }
    }
    if (targetFriendEdge && targetFriendEdge.exists()) {
      batch.delete(doc(db, 'users', targetUid, 'friends', currentUid));
      if (targetFriends > 0) {
        batch.update(doc(db, 'users', targetUid), {
          friendsCount: targetFriends - 1,
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${currentUid}/friends/${targetUid}`);
  }
}

export async function getSocialEdgeList(
  uid: string,
  edgeType: 'followers' | 'following' | 'friends',
): Promise<SocialEdge[]> {
  const path = `users/${uid}/${edgeType}`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, edgeType), orderBy('createdAt', 'desc'), limit(100)),
    );
    return snap.docs.map((d) => d.data() as SocialEdge);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getIncomingFollowRequests(uid: string): Promise<FollowRequest[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'followRequests'),
        where('toUid', '==', uid),
        where('status', '==', 'pending'),
        limit(50),
      ),
    );
    return snap.docs.map((d) => d.data() as FollowRequest);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'followRequests');
  }
}

export async function getIncomingFriendRequests(uid: string): Promise<FriendRequest[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'friendRequests'),
        where('toUid', '==', uid),
        where('status', '==', 'pending'),
        limit(50),
      ),
    );
    return snap.docs.map((d) => d.data() as FriendRequest);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'friendRequests');
  }
}

export async function blockUser(currentUid: string, targetUser: UserProfile): Promise<void> {
  try {
    await setDoc(doc(db, 'users', currentUid, 'blocked', targetUser.uid), {
      uid: targetUser.uid,
      username: targetUser.username,
      createdAt: serverTimestamp(),
    });

    // Clean up any existing following/follower/friend ties if present
    const rel = await checkRelationship(currentUid, targetUser.uid);
    if (rel.isFollowing) {
      await unfollowUser(currentUid, targetUser.uid).catch(() => {});
    }
    if (rel.isFriend) {
      await removeFriend(currentUid, targetUser.uid).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${currentUid}/blocked/${targetUser.uid}`);
  }
}

export async function unblockUser(currentUid: string, targetUid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', currentUid, 'blocked', targetUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${currentUid}/blocked/${targetUid}`);
  }
}

export async function getBlockedUsers(currentUid: string): Promise<Array<{ uid: string; username: string }>> {
  try {
    const snap = await getDocs(query(collection(db, 'users', currentUid, 'blocked'), limit(100)));
    return snap.docs.map((d) => d.data() as { uid: string; username: string });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${currentUid}/blocked`);
  }
}

export async function submitReport(params: {
  reporterId: string;
  targetType: 'user' | 'post' | 'comment' | 'message';
  targetId: string;
  targetOwnerId: string;
  reason: string;
}): Promise<void> {
  const reportId = doc(collection(db, 'reports')).id;
  try {
    await setDoc(doc(db, 'reports', reportId), {
      id: reportId,
      reporterId: params.reporterId,
      targetType: params.targetType,
      targetId: params.targetId,
      targetOwnerId: params.targetOwnerId,
      reason: params.reason.trim().slice(0, LIMITS.REPORT_MAX),
      status: 'pending',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reports/${reportId}`);
  }
}
