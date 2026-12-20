import React, { useEffect, useState } from 'react';
import { Film, Hash, Loader2, Lock, Search, UserPlus, X } from 'lucide-react';
import { searchPublicPosts, searchUsersByUsername } from '../services/feedService';
import { followOrRequestUser } from '../services/socialService';
import { Post, UserProfile } from '../types/models';
import { Avatar } from '../components/Avatar';
import { PostCard } from '../components/PostCard';

interface SearchPageProps {
  currentUser: UserProfile;
  initialQuery?: string;
  onOpenProfile: (uid: string) => void;
  onRefreshSelf: () => Promise<void>;
}

export const SearchPage: React.FC<SearchPageProps> = ({
  currentUser,
  initialQuery = '',
  onOpenProfile,
  onRefreshSelf,
}) => {
  const [queryText, setQueryText] = useState(initialQuery);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);
  const [followingIds, setFollowingIds] = useState<Record<string, 'following' | 'requested'>>({});

  useEffect(() => {
    setQueryText(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const [uRes, pRes] = await Promise.all([
          searchUsersByUsername(queryText),
          searchPublicPosts(queryText),
        ]);
        if (!active) return;
        setUsers(uRes.filter((u) => u.uid !== currentUser.uid));
        setPosts(pRes);
      } finally {
        if (active) setLoading(false);
      }
    }, 220);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [queryText, currentUser.uid]);

  const topHashtags = Array.from(
    posts.reduce((acc, p) => {
      p.hashtags.forEach((h) => acc.set(h, (acc.get(h) || 0) + 1));
      return acc;
    }, new Map<string, number>()),
  )
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  const handleQuickFollow = async (target: UserProfile) => {
    try {
      const result = await followOrRequestUser(currentUser, target);
      setFollowingIds((prev) => ({ ...prev, [target.uid]: result }));
      await onRefreshSelf();
    } catch {
      // Already following or blocked; open profile for detailed status
      onOpenProfile(target.uid);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-4 pb-24 lg:pb-10 space-y-6">
      {/* Search bar */}
      <div className="relative">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
        <input
          type="search"
          value={queryText}
          onChange={(e) => setQueryText(e.target.value)}
          placeholder="Search @usernames, #hashtags, or posts..."
          className="w-full min-h-[48px] rounded-2xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 pl-11 pr-11 text-sm outline-none focus:border-violet-500"
        />
        {queryText && (
          <button
            type="button"
            onClick={() => setQueryText('')}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Hashtags */}
      {topHashtags.length > 0 && (
        <section>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
            <Hash className="h-3.5 w-3.5 text-violet-500" />
            <span>Active Hashtags</span>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {topHashtags.map(([tag, count]) => (
              <button
                key={tag}
                type="button"
                onClick={() => setQueryText(tag)}
                className="text-xs font-semibold text-violet-600 dark:text-violet-400 hover:underline inline-flex items-center gap-1"
              >
                <span>#{tag}</span>
                <span className="font-mono-nums text-slate-400">({count})</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {loading ? (
        <div className="py-16 flex justify-center">
          <Loader2 className="h-7 w-7 animate-spin text-violet-500" />
        </div>
      ) : (
        <>
          {/* Accounts section */}
          <section className="space-y-3">
            <h2 className="font-display text-sm font-bold text-slate-800 dark:text-slate-200">
              {queryText ? 'Matching Accounts' : 'Suggested Accounts'}
            </h2>
            {users.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No accounts matched your search.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {users.slice(0, 8).map((u) => {
                  const status = followingIds[u.uid];
                  return (
                    <div
                      key={u.uid}
                      className="flex items-center justify-between gap-3 rounded-2xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 p-3.5"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenProfile(u.uid)}
                        className="flex items-center gap-3 min-w-0 text-left flex-1"
                      >
                        <Avatar src={u.avatarUrl} name={u.displayName} size="md" isOnline={u.isOnline} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="text-sm font-semibold truncate">{u.displayName}</p>
                            {u.isPrivate && <Lock className="h-3 w-3 text-slate-400 shrink-0" />}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            @{u.username}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleQuickFollow(u)}
                        className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                          status
                            ? 'bg-slate-200 dark:bg-[#18213B] text-slate-800 dark:text-slate-200'
                            : 'brand-gradient text-white'
                        }`}
                      >
                        {status === 'following' ? (
                          <span>Following</span>
                        ) : status === 'requested' ? (
                          <span>Requested</span>
                        ) : (
                          <>
                            <UserPlus className="h-3.5 w-3.5" />
                            <span>Follow</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Discovery Posts Grid */}
          <section className="space-y-3">
            <h2 className="font-display text-sm font-bold text-slate-800 dark:text-slate-200">
              {queryText ? 'Matching Posts' : 'Discover Public Posts'}
            </h2>
            {posts.length === 0 ? (
              <div className="rounded-2xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 p-10 text-center">
                <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
                  No public posts found.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1.5 sm:gap-3">
                {posts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPost(p)}
                    className="group relative aspect-square overflow-hidden rounded-xl bg-slate-900"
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
                        alt={p.caption || 'Discover post'}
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
          </section>
        </>
      )}

      {selectedPost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-6">
          <div className="relative w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-3xl">
            <button
              type="button"
              onClick={() => setSelectedPost(null)}
              aria-label="Close post detail"
              className="fixed top-4 right-4 z-50 h-10 w-10 rounded-full bg-black/70 text-white flex items-center justify-center"
            >
              <X className="h-5 w-5" />
            </button>
            <PostCard
              post={selectedPost}
              currentUser={currentUser}
              onOpenProfile={(uid) => {
                setSelectedPost(null);
                onOpenProfile(uid);
              }}
              onHashtagClick={(tag) => {
                setSelectedPost(null);
                setQueryText(tag);
              }}
              onDeleted={(id) => {
                setPosts((prev) => prev.filter((item) => item.id !== id));
                setSelectedPost(null);
                onRefreshSelf();
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
