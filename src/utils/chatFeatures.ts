export function isMessageVisibleTo(message: { hiddenFor?: string[] }, uid: string): boolean {
  return !message.hiddenFor?.includes(uid);
}

export function doSyncChoicesMatch(first: string, second: string): boolean {
  return first === second;
}

export function isSnapOpenable(
  snap: { recipientId: string; mediaUrl: string; expiresAt: { toMillis(): number } | null; openedAt: unknown },
  uid: string,
  now = Date.now(),
): boolean {
  return snap.recipientId === uid && Boolean(snap.mediaUrl) && !snap.openedAt && Boolean(snap.expiresAt && snap.expiresAt.toMillis() > now);
}
