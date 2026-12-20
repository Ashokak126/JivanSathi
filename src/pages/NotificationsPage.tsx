import React, { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  Heart,
  Loader2,
  MessageCircle,
  MessageSquare,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { getNotifications, markAllNotificationsRead, markNotificationRead } from '../services/feedService';
import {
  getIncomingFollowRequests,
  getIncomingFriendRequests,
  respondToFollowRequest,
  respondToFriendRequest,
} from '../services/socialService';
import { AppNotification, FollowRequest, FriendRequest, UserProfile } from '../types/models';
import { formatRelativeTime } from '../utils/formatTime';
import { Avatar } from '../components/Avatar';

interface NotificationsPageProps {
  currentUser: UserProfile;
  onOpenProfile: (uid: string) => void;
  onOpenChat: (chatId: string) => void;
  onRefreshSelf: () => Promise<void>;
}

export const NotificationsPage: React.FC<NotificationsPageProps> = ({
  currentUser,
  onOpenProfile,
  onOpenChat,
  onRefreshSelf,
}) => {
  const [followReqs, setFollowReqs] = useState<FollowRequest[]>([]);
  const [friendReqs, setFriendReqs] = useState<FriendRequest[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [fReqs, frReqs, notifs] = await Promise.all([
        getIncomingFollowRequests(currentUser.uid),
        getIncomingFriendRequests(currentUser.uid),
        getNotifications(currentUser.uid),
      ]);
      setFollowReqs(fReqs);
      setFriendReqs(frReqs);
      setNotifications(notifs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load activity right now.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [currentUser.uid]);

  const handleFollowResponse = async (req: FollowRequest, accept: boolean) => {
    setBusyId(req.id);
    try {
      await respondToFollowRequest(currentUser, req, accept);
      setFollowReqs((prev) => prev.filter((r) => r.id !== req.id));
      await onRefreshSelf();
    } finally {
      setBusyId(null);
    }
  };

  const handleFriendResponse = async (req: FriendRequest, accept: boolean) => {
    setBusyId(req.id);
    try {
      await respondToFriendRequest(currentUser, req, accept);
      setFriendReqs((prev) => prev.filter((r) => r.id !== req.id));
      await onRefreshSelf();
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    await markAllNotificationsRead(currentUser.uid, notifications);
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  };

  const handleNotificationClick = async (n: AppNotification) => {
    if (!n.isRead) {
      markNotificationRead(currentUser.uid, n.id);
      setNotifications((prev) =>
        prev.map((item) => (item.id === n.id ? { ...item, isRead: true } : item)),
      );
    }
    if (n.type === 'message' && n.targetId) {
      onOpenChat(n.targetId);
    } else {
      onOpenProfile(n.actorId);
    }
  };

  const renderIcon = (type: AppNotification['type']) => {
    switch (type) {
      case 'like':
        return <Heart className="h-4 w-4 text-rose-500 fill-rose-500" />;
      case 'comment':
        return <MessageCircle className="h-4 w-4 text-sky-400" />;
      case 'message':
        return <MessageSquare className="h-4 w-4 text-violet-500" />;
      case 'friend_accept':
        return <UserCheck className="h-4 w-4 text-emerald-500" />;
      default:
        return <UserPlus className="h-4 w-4 text-violet-500" />;
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-5 pb-24 lg:pb-10 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold">Activity</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Requests, likes, comments, and friend updates.
          </p>
        </div>

        {notifications.some((n) => !n.isRead) && (
          <button
            type="button"
            onClick={handleMarkAllRead}
            className="min-h-[38px] px-3.5 rounded-xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-white/5"
          >
            <CheckCheck className="h-3.5 w-3.5 text-violet-500" />
            <span>Mark all read</span>
          </button>
        )}
      </div>

      {loading ? (
        <div className="py-16 flex justify-center">
          <Loader2 className="h-7 w-7 animate-spin text-violet-500" />
        </div>
      ) : error ? (
        <div className="rounded-2xl bg-rose-500/10 border border-rose-500/25 p-5 text-center space-y-3">
          <p className="text-sm font-semibold text-rose-500">Could not load activity</p>
          <p className="text-xs text-rose-400 break-words">{error}</p>
          <button
            type="button"
            onClick={loadAll}
            className="min-h-[40px] px-4 rounded-xl bg-rose-600 text-xs font-semibold text-white"
          >
            Try Again
          </button>
        </div>
      ) : (
        <>
          {/* Follow Requests */}
          {followReqs.length > 0 && (
            <section className="rounded-3xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 p-4 space-y-3">
              <h2 className="font-display text-sm font-bold">Follow Requests</h2>
              <div className="divide-y divide-slate-100 dark:divide-white/5">
                {followReqs.map((req) => (
                  <div key={req.id} className="flex items-center justify-between gap-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => onOpenProfile(req.fromUid)}
                      className="flex items-center gap-3 min-w-0 text-left"
                    >
                      <Avatar src={req.fromAvatarUrl} name={req.fromDisplayName} size="sm" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{req.fromDisplayName}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          @{req.fromUsername}
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleFollowResponse(req, true)}
                        className="min-h-[38px] px-3.5 rounded-xl brand-gradient text-xs font-semibold text-white inline-flex items-center gap-1"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Accept</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleFollowResponse(req, false)}
                        className="min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-white/10 text-xs font-semibold"
                        aria-label="Decline follow request"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Friend Requests */}
          {friendReqs.length > 0 && (
            <section className="rounded-3xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 p-4 space-y-3">
              <h2 className="font-display text-sm font-bold">Friend Requests</h2>
              <div className="divide-y divide-slate-100 dark:divide-white/5">
                {friendReqs.map((req) => (
                  <div key={req.id} className="flex items-center justify-between gap-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => onOpenProfile(req.fromUid)}
                      className="flex items-center gap-3 min-w-0 text-left"
                    >
                      <Avatar src={req.fromAvatarUrl} name={req.fromDisplayName} size="sm" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{req.fromDisplayName}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          @{req.fromUsername} · wants to be friends
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleFriendResponse(req, true)}
                        className="min-h-[38px] px-3.5 rounded-xl brand-gradient text-xs font-semibold text-white inline-flex items-center gap-1"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Accept</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleFriendResponse(req, false)}
                        className="min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-white/10 text-xs font-semibold"
                        aria-label="Decline friend request"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Notifications List */}
          <section className="rounded-3xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 overflow-hidden">
            {notifications.length === 0 ? (
              <div className="p-12 text-center">
                <Bell className="mx-auto h-8 w-8 text-slate-400 mb-2" />
                <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                  No recent activity
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Likes, comments, follows, and messages will show up here.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-white/5">
                {notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => handleNotificationClick(n)}
                    className={`w-full flex items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-white/5 ${
                      !n.isRead ? 'bg-violet-500/5' : ''
                    }`}
                  >
                    <Avatar src={n.actorAvatarUrl} name={n.actorUsername} size="sm" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm leading-snug">
                        <span className="font-semibold">@{n.actorUsername}</span>{' '}
                        <span className="text-slate-600 dark:text-slate-300">{n.previewText}</span>
                      </p>
                      <p className="mt-0.5 text-xs font-mono-nums text-slate-400">
                        {formatRelativeTime(n.createdAt)}
                      </p>
                    </div>
                    <span className="shrink-0">{renderIcon(n.type)}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
