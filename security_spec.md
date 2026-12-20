# JivanSathi Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **Identity Integrity**: Every document created by an actor (`authorId`, `fromUid`, `senderId`, `reporterId`, `actorId`, `userId`, `viewerId`, `uid`) must match `request.auth.uid`.
2. **PII Isolation**: User email addresses and private preferences reside exclusively in `/users/{userId}/private/account`, readable and writable only by `request.auth.uid == userId`.
3. **Unique Usernames**: `/usernames/{username}` cannot be overwritten or stolen by another UID once claimed.
4. **Private Account Enforcement**: Posts under `/users/{authorId}/posts/{postId}` and `/posts/{postId}` with `authorIsPrivate == true` are readable only by `authorId` or confirmed followers in `/users/{authorId}/followers/{uid}` (and never by blocked users).
5. **Story Privacy & Expiration**: Stories support `everyone`, `followers`, and `friends` privacy tiers and validate `expiresAt > createdAt`.
6. **Blocking Enforcement**: Blocked users cannot follow, send friend requests, comment, view stories, or send chat messages to the blocker.
7. **Chat Participant Isolation**: Only the two UIDs in `participantIds` (`size() == 2`) can read or write a chat thread or its messages, and neither can be blocked by the other.
8. **Temporal Integrity & Immutability**: `createdAt` and `updatedAt` use `request.time`; `createdAt`, `authorId`, `uid`, `id`, and `participantIds` are immutable after creation.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Shadow Field Injection on Profile Create**: Creating `/users/{uid}` with extra field `isAdmin: true` -> denied by `keys().hasOnly(...)`.
2. **Identity Spoofing on Post Create**: Creating `/posts/{postId}` with `authorId: "victim_uid"` while authenticated as `"attacker_uid"` -> denied by `data.authorId == request.auth.uid`.
3. **PII Read by Non-Owner**: Calling `get` on `/users/victim/private/account` as `"attacker_uid"` -> denied by `isOwner(userId)`.
4. **Username Hijacking**: Creating or overwriting `/usernames/taken_name` when document already exists or `uid != request.auth.uid` -> denied by `uid == request.auth.uid` and `allow update: if false`.
5. **Direct Counter Manipulation on Other User's Profile**: Updating `followersCount` on `/users/victim` without an atomic follower edge write or trying to mutate `displayName`/`isPrivate` on another user -> denied by strict action-based update gates.
6. **Reading Private Account Posts Without Following**: Querying `/users/privateUser/posts` when not in `/users/privateUser/followers/{uid}` -> denied by `isFollower(authorId)`.
7. **Blanket List Query on Chats**: Listing `/chats` without `where('participantIds', 'array-contains', uid)` -> denied by `request.auth.uid in resource.data.participantIds`.
8. **Forged Timestamp on Post**: Creating `/posts/{postId}` with backdated `createdAt` (`!= request.time`) -> denied by `data.createdAt == request.time`.
9. **Oversized Payload / Resource Poisoning**: Creating `/posts/{postId}` with `caption.size() > 2200` or invalid `postId` containing spaces/`..` -> denied by `isValidId` and `.size()` bounds.
10. **Status Shortcutting on Friend Request**: Sender trying to update `friendRequests/{id}` to `status: "accepted"` -> denied because only `toUid` can accept/reject.
11. **Blocked User Messaging**: Sending a message in `/chats/{chatId}/messages/{msgId}` when recipient has blocked sender -> denied by `!exists(/databases/$(database)/documents/users/$(otherUid)/blocked/$(request.auth.uid))`.
12. **Reading Another User's Notifications**: Listing `/users/victim/notifications` as `"attacker_uid"` -> denied by `isOwner(userId)`.
