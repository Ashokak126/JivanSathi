/**
 * Security Rule Verification Matrix for JivanSathi ("Dirty Dozen" Payloads).
 * Intended for execution against the Firebase Emulator Suite (`@firebase/rules-unit-testing`).
 */
export const dirtyDozenCases = [
  {
    name: '1. Shadow field injection on user profile create',
    path: 'users/attacker',
    operation: 'create',
    payload: { uid: 'attacker', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '2. Identity spoofing on post creation',
    path: 'posts/post_1',
    operation: 'create',
    payload: { id: 'post_1', authorId: 'victim_uid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '3. PII read on another user private account doc',
    path: 'users/victim/private/account',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '4. Username hijacking via update',
    path: 'usernames/taken_handle',
    operation: 'update',
    payload: { uid: 'attacker' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '5. Unpaired follower counter manipulation',
    path: 'users/victim',
    operation: 'update',
    payload: { followersCount: 9999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '6. Listing private user posts without following',
    path: 'users/privateUser/posts',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '7. Blanket list query on chats',
    path: 'chats',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '8. Forged backdated timestamp on post',
    path: 'posts/post_2',
    operation: 'create',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '9. Invalid document ID containing path traversal characters',
    path: 'posts/bad id..!',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Sender self-accepting friend request',
    path: 'friendRequests/attacker_victim',
    operation: 'update',
    payload: { status: 'accepted' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Blocked user sending chat message',
    path: 'chats/attacker_victim/messages/msg_1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Reading another user notifications',
    path: 'users/victim/notifications',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
];
