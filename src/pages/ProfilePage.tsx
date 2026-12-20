import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  Film,
  Flag,
  Grid,
  Loader2,
  Lock,
  LogOut,
  MessageSquare,
  Moon,
  Phone,
  Send,
  ShieldBan,
  Sun,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import { getUserProfile, logoutUser } from '../services/authService';
import { getSavedPosts, getUserProfilePosts } from '../services/feedService';
import {
  blockUser,
  cancelFollowRequest,
  cancelFriendRequest,
  checkRelationship,
  followOrRequestUser,
  getIncomingFriendRequests,
  removeFriend,
  respondToFriendRequest,
  sendFriendRequest,
  unblockUser,
  unfollowUser,
} from '../services/socialService';
import { getOrCreateChatThread } from '../services/chatService';
import { CallType, Post, UserProfile } from '../types/models';
import { formatCompactCount } from '../utils/formatTime';
import { Avatar } from '../components/Avatar';
import { EditProfileModal } from '../components/EditProfileModal';
import { PostCard } from '../components/PostCard';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { ReportModal } from '../components/ReportModal';
import { UserListModal } from '../components/UserListModal';
import { ThemeMode } from '../hooks/useTheme';

interface ProfilePageProps {
  targetUid: string;
  currentUser: UserProfile;
  userEmail: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onRefreshSelf: () => Promise<void>;
  onOpenProfile: (uid: string) => void;
  onOpenChat: (chatId: string) => void;
  onStartCall?: (
    target: { uid: string; username: string; displayName: string; avatarUrl: string },
    type: CallType,
  ) => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  targetUid,
  currentUser,
  userEmail,
  theme,
  onToggleTheme,
  onRefreshSelf,
  onOpenProfile,
  onOpenChat,
  onStartCall,
}) => {
  const isOwn = targetUid === currentUser.uid;
  const [profile, setProfile] = useState<UserProfile | null>(isOwn ? currentUser : null);
  const [loading, setLoading] = useState(!isOwn);
  const [posts, setPosts] = useState<Post[]>([]);
  const [savedPosts, setSavedPosts] = useState<Post[]>([]);
  const [activeTab, setActiveTab] = useState<'posts' | 'reels' | 'saved'>('posts');
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);

  const [rel, setRel] = useState({
    isFollowing: false,
    isFollower: false,
    isFriend: false,
    followRequestPending: false,
    friendStatus: 'none' as 'none' | 'friends' | 'sent' | 'received',
    isBlocked: false,
    isBlockedByTarget: false,
  });

  const [busyAction, setBusyAction] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [edgeModal, setEdgeModal] = useState<'followers' | 'following' | 'friends' | null>(null);
  const [error, setError] = useState('');

  const loadProfileData = async () => {
    setError('');
    try {
      const prof = isOwn ? await getUserProfile(currentUser.uid) : await getUserProfile(targetUid);
      if (!prof) {
        setProfile(null);
        setLoading(false);
        return;
      }
      setProfile(prof);

      if (!isOwn) {
        const relationship = await checkRelationship(currentUser.uid, targetUid);
        setRel(relationship);
        if (relationship.isBlockedByTarget || relationship.isBlocked) {
          setPosts([]);
          setLoading(false);
          return;
        }
        if (prof.isPrivate && !relationship.isFollowing) {
          setPosts([]);
          setLoading(false);
          return;
        }
      }

      const [userPosts, saved] = await Promise.all([
        getUserProfilePosts(targetUid),
        isOwn ? getSavedPosts(currentUser.uid) : Promise.resolve([]),
      ]);
      setPosts(userPosts);
      setSavedPosts(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load profile.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    setActiveTab('posts');
    setSelectedPost(null);
    loadProfileData();
  }, [targetUid, currentUser.uid]);

  useEffect(() => {
    if (isOwn) setProfile(currentUser);
  }, [isOwn, currentUser]);

  const handleFollowToggle = async () => {
    if (!profile || busyAction) return;
    setBusyAction(true);
    try {
      if (rel.isFollowing) {
        await unfollowUser(currentUser.uid, profile.uid);
        setRel((r) => ({ ...r, isFollowing: false }));
      } else if (rel.followRequestPending) {
        await cancelFollowRequest(currentUser.uid, profile.uid);
        setRel((r) => ({ ...r, followRequestPending: false }));
      } else {
        const outcome = await followOrRequestUser(currentUser, profile);
        setRel((r) => ({
          ...r,
          isFollowing: outcome === 'following',
          followRequestPending: outcome === 'requested',
        }));
      }
      await Promise.all([loadProfileData(), onRefreshSelf()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleFriendAction = async () => {
    if (!profile || busyAction) return;
    setBusyAction(true);
    try {
      if (rel.friendStatus === 'friends') {
        await removeFriend(currentUser.uid, profile.uid);
        setRel((r) => ({ ...r, isFriend: false, friendStatus: 'none' }));
      } else if (rel.friendStatus === 'sent') {
        await cancelFriendRequest(currentUser.uid, profile.uid);
        setRel((r) => ({ ...r, friendStatus: 'none' }));
      } else if (rel.friendStatus === 'received') {
        const incoming = await getIncomingFriendRequests(currentUser.uid);
        const match = incoming.find((req) => req.fromUid === profile.uid);
        if (match) {
          await respondToFriendRequest(currentUser, match, true);
          setRel((r) => ({ ...r, isFriend: true, friendStatus: 'friends' }));
        }
      } else {
        await sendFriendRequest(currentUser, profile);
        setRel((r) => ({ ...r, friendStatus: 'sent' }));
      }
      await Promise.all([loadProfileData(), onRefreshSelf()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Friend action failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleBlockToggle = async () => {
    if (!profile || busyAction) return;
    setBusyAction(true);
    try {
      if (rel.isBlocked) {
        await unblockUser(currentUser.uid, profile.uid);
      } else {
        await blockUser(currentUser.uid, profile);
      }
      await loadProfileData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update block state.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleStartMessage = async () => {
    if (!profile || busyAction) return;
    setBusyAction(true);
    try {
      const thread = await getOrCreateChatThread(currentUser, profile);
      onOpenChat(thread.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start conversation.');
    } finally {
      setBusyAction(false);
    }
  };

  if (loading) {
    return (
      <div className="py-20 flex justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-violet-500" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="mx-auto max-w-2xl p-8 text-center">
        <p className="text-base font-semibold">Profile unavailable</p>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          This account could not be found or is restricted.
        </p>
      </div>
    );
  }

  const visibleGridPosts =
    activeTab === 'posts'
      ? posts.filter((p) => p.type === 'post')
      : activeTab === 'reels'
        ? posts.filter((p) => p.type === 'reel')
        : savedPosts;

  const isLockedPrivate = !isOwn && profile.isPrivate && !rel.isFollowing;

  return (
    <div className="mx-auto max-w-3xl pb-24 lg:pb-10">
      {/* Cover banner */}
      <div className="relative h-36 sm:h-48 w-full bg-gradient-to-r from-[#10172B] via-violet-900/70 to-sky-900/50 sm:rounded-b-3xl overflow-hidden">
        {profile.coverUrl && (
          <img
            src={profile.coverUrl}
            alt={`${profile.displayName} cover`}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        )}
      </div>

      <div className="px-4 sm:px-6">
        {/* Avatar + Action controls */}
        <div className="flex flex-wrap items-end justify-between gap-4 -mt-11 sm:-mt-12 relative z-10">
          <div className="rounded-full p-1 bg-[#F8F7FC] dark:bg-[#080C18]">
            <Avatar
              src={profile.avatarUrl}
              name={profile.displayName}
              size="xl"
              isOnline={profile.isOnline}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            {isOwn ? (
              <>
                <button
                  type="button"
                  onClick={() => setShowEdit(true)}
                  className="min-h-[42px] px-4 rounded-xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-white/5 whitespace-nowrap shrink-0"
                >
                  Edit Profile
                </button>
                <button
                  type="button"
                  onClick={onToggleTheme}
                  aria-label="Toggle light or dark theme"
                  className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5"
                >
                  {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => logoutUser(currentUser.uid)}
                  className="min-h-[42px] px-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs font-semibold text-rose-600 dark:text-rose-400 inline-flex items-center gap-1.5 hover:bg-rose-500/20 whitespace-nowrap shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Logout</span>
                </button>
              </>
            ) : (
              <>
                {!rel.isBlocked && !rel.isBlockedByTarget && (
                  <>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={handleFollowToggle}
                      className={`min-h-[42px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                        rel.isFollowing || rel.followRequestPending
                          ? 'bg-slate-200 dark:bg-[#18213B] text-slate-900 dark:text-white'
                          : 'brand-gradient text-white'
                      }`}
                    >
                      {rel.isFollowing ? (
                        <>
                          <UserCheck className="h-3.5 w-3.5" />
                          <span>Following</span>
                        </>
                      ) : rel.followRequestPending ? (
                        <span>Requested</span>
                      ) : (
                        <>
                          <UserPlus className="h-3.5 w-3.5" />
                          <span>Follow</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={handleFriendAction}
                      className="min-h-[42px] px-3.5 rounded-xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-slate-50 dark:hover:bg-white/5"
                    >
                      {rel.friendStatus === 'friends' ? (
                        <>
                          <UserMinus className="h-3.5 w-3.5 text-emerald-500" />
                          <span>Friends</span>
                        </>
                      ) : rel.friendStatus === 'sent' ? (
                        <span>Request Sent</span>
                      ) : rel.friendStatus === 'received' ? (
                        <span>Accept Friend</span>
                      ) : (
                        <>
                          <Users className="h-3.5 w-3.5" />
                          <span>Add Friend</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={handleStartMessage}
                      className="min-h-[42px] px-3.5 rounded-xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-slate-50 dark:hover:bg-white/5"
                    >
                      <MessageSquare className="h-3.5 w-3.5 text-violet-500" />
                      <span>Message</span>
                    </button>

                    {onStartCall && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            onStartCall(
                              {
                                uid: profile.uid,
                                username: profile.username,
                                displayName: profile.displayName,
                                avatarUrl: profile.avatarUrl,
                              },
                              'audio',
                            )
                          }
                          aria-label="Audio call user"
                          className="min-h-[42px] px-3.5 rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-xs font-semibold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-emerald-500/20"
                        >
                          <Phone className="h-3.5 w-3.5" />
                          <span>Audio Call</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onStartCall(
                              {
                                uid: profile.uid,
                                username: profile.username,
                                displayName: profile.displayName,
                                avatarUrl: profile.avatarUrl,
                              },
                              'video',
                            )
                          }
                          aria-label="Video call user"
                          className="min-h-[42px] px-3.5 rounded-xl bg-violet-500/12 border border-violet-500/25 text-xs font-semibold text-violet-700 dark:text-violet-300 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-violet-500/20"
                        >
                          <Video className="h-3.5 w-3.5" />
                          <span>Video Call</span>
                        </button>
                      </>
                    )}
                  </>
                )}

                <button
                  type="button"
                  disabled={busyAction}
                  onClick={handleBlockToggle}
                  className="min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 text-xs font-semibold text-rose-600 dark:text-rose-400 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <ShieldBan className="h-3.5 w-3.5" />
                  <span>{rel.isBlocked ? 'Unblock' : 'Block'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowReport(true)}
                  aria-label="Report user"
                  className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 text-slate-500 hover:text-rose-500"
                >
                  <Flag className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Identity & Bio */}
        <div className="mt-4 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-xl sm:text-2xl font-bold">{profile.displayName}</h1>
            <span className="text-sm text-slate-500 dark:text-slate-400">@{profile.username}</span>
            {profile.isPrivate && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-violet-600 dark:text-violet-400">
                <span>·</span>
                <Lock className="h-3.5 w-3.5" />
                <span>Private</span>
              </span>
            )}
          </div>

          {profile.bio && (
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed max-w-xl">
              {profile.bio}
            </p>
          )}

          {/* Counts strip */}
          <div className="flex flex-wrap items-center gap-5 pt-2 text-sm">
            <div>
              <span className="font-mono-nums font-bold">{formatCompactCount(profile.postsCount)}</span>{' '}
              <span className="text-slate-500 dark:text-slate-400">posts</span>
            </div>
            <button
              type="button"
              onClick={() => !isLockedPrivate && setEdgeModal('followers')}
              className="hover:underline"
            >
              <span className="font-mono-nums font-bold">
                {formatCompactCount(profile.followersCount)}
              </span>{' '}
              <span className="text-slate-500 dark:text-slate-400">followers</span>
            </button>
            <button
              type="button"
              onClick={() => !isLockedPrivate && setEdgeModal('following')}
              className="hover:underline"
            >
              <span className="font-mono-nums font-bold">
                {formatCompactCount(profile.followingCount)}
              </span>{' '}
              <span className="text-slate-500 dark:text-slate-400">following</span>
            </button>
            <button
              type="button"
              onClick={() => !isLockedPrivate && setEdgeModal('friends')}
              className="hover:underline"
            >
              <span className="font-mono-nums font-bold">
                {formatCompactCount(profile.friendsCount)}
              </span>{' '}
              <span className="text-slate-500 dark:text-slate-400">friends</span>
            </button>
          </div>

          {isOwn && (
            <div className="pt-2 lg:hidden max-w-[200px]">
              <PWAInstallButton compact />
            </div>
          )}
        </div>

        {error && (
          <div className="mt-4 rounded-xl bg-rose-500/10 border border-rose-500/20 px-4 py-3 text-xs text-rose-500">
            {error}
          </div>
        )}

        {/* Blocked / Private gate or Content tabs */}
        {rel.isBlocked || rel.isBlockedByTarget ? (
          <div className="mt-8 rounded-3xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 p-10 text-center">
            <ShieldBan className="mx-auto h-9 w-9 text-rose-500 mb-3" />
            <h2 className="font-display text-base font-bold">
              {rel.isBlocked ? 'You blocked this account' : 'Profile unavailable'}
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {rel.isBlocked
                ? 'Unblock this user to view their posts and message them.'
                : 'This user has restricted access to their profile.'}
            </p>
          </div>
        ) : isLockedPrivate ? (
          <div className="mt-8 rounded-3xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 p-10 text-center">
            <Lock className="mx-auto h-9 w-9 text-violet-500 mb-3" />
            <h2 className="font-display text-base font-bold">This account is private</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Follow @{profile.username} to see their photos, videos, and reels.
            </p>
          </div>
        ) : (
          <div className="mt-6">
            {/* Segmented tabs */}
            <div className="flex items-center border-b border-slate-200 dark:border-white/10">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('posts');
                  setSelectedPost(null);
                }}
                className={`flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 text-xs font-semibold border-b-2 transition-colors ${
                  activeTab === 'posts'
                    ? 'border-violet-500 text-violet-600 dark:text-violet-400'
                    : 'border-transparent text-slate-500 dark:text-slate-400'
                }`}
              >
                <Grid className="h-4 w-4" />
                <span>Posts</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('reels');
                  setSelectedPost(null);
                }}
                className={`flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 text-xs font-semibold border-b-2 transition-colors ${
                  activeTab === 'reels'
                    ? 'border-violet-500 text-violet-600 dark:text-violet-400'
                    : 'border-transparent text-slate-500 dark:text-slate-400'
                }`}
              >
                <Film className="h-4 w-4" />
                <span>Reels</span>
              </button>
              {isOwn && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('saved');
                    setSelectedPost(null);
                  }}
                  className={`flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 text-xs font-semibold border-b-2 transition-colors ${
                    activeTab === 'saved'
                      ? 'border-violet-500 text-violet-600 dark:text-violet-400'
                      : 'border-transparent text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Bookmark className="h-4 w-4" />
                  <span>Saved</span>
                </button>
              )}
            </div>

            {selectedPost ? (
              <div className="mt-4 space-y-3">
                <button
                  type="button"
                  onClick={() => setSelectedPost(null)}
                  className="text-xs font-semibold text-violet-600 dark:text-violet-400 hover:underline"
                >
                  Back to grid
                </button>
                <PostCard
                  post={selectedPost}
                  currentUser={currentUser}
                  onOpenProfile={onOpenProfile}
                  onDeleted={(id) => {
                    setPosts((prev) => prev.filter((p) => p.id !== id));
                    setSelectedPost(null);
                    onRefreshSelf();
                  }}
                />
              </div>
            ) : visibleGridPosts.length === 0 ? (
              <div className="py-16 text-center">
                <Send className="mx-auto h-8 w-8 text-slate-400 mb-2" />
                <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                  No {activeTab} yet
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {activeTab === 'saved'
                    ? 'Bookmark posts from the feed to find them quickly here.'
                    : 'Shared photos and videos will appear in this grid.'}
                </p>
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-3 gap-1 sm:gap-2.5">
                {visibleGridPosts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPost(p)}
                    className="group relative aspect-square overflow-hidden rounded-lg sm:rounded-xl bg-slate-900"
                  >
                    {p.mediaType === 'video' || p.type === 'reel' ? (
                      <video
                        src={p.mediaUrls[0]}
                        muted
                        preload="metadata"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <img
                        src={p.mediaUrls[0]}
                        alt={p.caption || 'User post'}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    )}
                    {(p.type === 'reel' || p.mediaType === 'video') && (
                      <Film className="absolute top-2 right-2 h-4 w-4 text-white drop-shadow" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {showEdit && (
        <EditProfileModal
          profile={currentUser}
          userEmail={userEmail}
          onClose={() => setShowEdit(false)}
          onSaved={async () => {
            await onRefreshSelf();
            await loadProfileData();
          }}
        />
      )}

      {edgeModal && (
        <UserListModal
          uid={profile.uid}
          listType={edgeModal}
          onClose={() => setEdgeModal(null)}
          onSelectUser={onOpenProfile}
        />
      )}

      {showReport && (
        <ReportModal
          reporterId={currentUser.uid}
          targetType="user"
          targetId={profile.uid}
          targetOwnerId={profile.uid}
          targetLabel={`@${profile.username}`}
          onClose={() => setShowReport(false)}
        />
      )}
    </div>
  );
};
