import React, { useEffect, useState } from 'react';
import { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Compass, Loader2, Plus, RefreshCw } from 'lucide-react';
import {
  getActiveStories,
  getFollowingFeedPosts,
  getPublicFeedPosts,
} from '../services/feedService';
import { getUserProfile } from '../services/authService';
import { getOrCreateChatThread, sendChatMessage } from '../services/chatService';
import { Post, Story, UserProfile } from '../types/models';
import { Avatar } from '../components/Avatar';
import { PostCard } from '../components/PostCard';
import { StoryViewerModal } from '../components/StoryViewerModal';

interface HomePageProps {
  currentUser: UserProfile;
  onOpenProfile: (uid: string) => void;
  onGoCreateStory: () => void;
  onGoDiscover: () => void;
  onSearchHashtag: (tag: string) => void;
  onOpenChat: (chatId?: string) => void;
  onRefreshSelf: () => Promise<void>;
}

export const HomePage: React.FC<HomePageProps> = ({
  currentUser,
  onOpenProfile,
  onGoCreateStory,
  onGoDiscover,
  onSearchHashtag,
  onOpenChat,
  onRefreshSelf,
}) => {
  const [feedMode, setFeedMode] = useState<'foryou' | 'following'>('foryou');
  const [posts, setPosts] = useState<Post[]>([]);
  const [stories, setStories] = useState<Story[]>([]);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const handleStoryReply = async (story: Story, message: string) => {
    const author = await getUserProfile(story.authorId);
    if (!author) throw new Error('This account is no longer available.');

    const chat = await getOrCreateChatThread(currentUser, author);
    await sendChatMessage({
      chat,
      sender: currentUser,
      peerUid: story.authorId,
      text: message,
      storyReply: { storyId: story.id, caption: story.caption },
    });
    onOpenChat(chat.id);
  };

  const loadFeed = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError('');

    try {
      const [storiesData, feedResult] = await Promise.all([
        getActiveStories(currentUser.uid),
        feedMode === 'foryou'
          ? getPublicFeedPosts({ pageSize: 12 })
          : getFollowingFeedPosts(currentUser.uid).then((items) => ({
              posts: items,
              lastDoc: null,
            })),
      ]);
      setStories(storiesData);
      setPosts(feedResult.posts);
      setCursor(feedResult.lastDoc);
      setHasMore(Boolean(feedResult.lastDoc));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load feed.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadFeed();
  }, [feedMode, currentUser.uid]);

  const handleLoadMore = async () => {
    if (!cursor || loadingMore || feedMode !== 'foryou') return;
    setLoadingMore(true);
    try {
      const next = await getPublicFeedPosts({ pageSize: 12, cursor });
      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...next.posts.filter((p) => !seen.has(p.id))];
      });
      setCursor(next.lastDoc);
      setHasMore(Boolean(next.lastDoc));
    } finally {
      setLoadingMore(false);
    }
  };

  // Group stories by author so each author appears once in the horizontal tray
  const storyAuthors = Array.from(
    stories.reduce((map, s, idx) => {
      if (!map.has(s.authorId)) map.set(s.authorId, { story: s, firstIdx: idx });
      return map;
    }, new Map<string, { story: Story; firstIdx: number }>()).values(),
  );

  return (
    <div className="mx-auto max-w-2xl pb-24 lg:pb-10 sm:px-4">
      {/* Feed mode & pull-to-refresh bar */}
      <div className="flex items-center justify-between gap-3 px-4 sm:px-0 py-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10">
          <button
            type="button"
            onClick={() => setFeedMode('foryou')}
            className={`min-h-[36px] px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              feedMode === 'foryou'
                ? 'brand-gradient text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            For You
          </button>
          <button
            type="button"
            onClick={() => setFeedMode('following')}
            className={`min-h-[36px] px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              feedMode === 'following'
                ? 'brand-gradient text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Following
          </button>
        </div>

        <button
          type="button"
          onClick={() => loadFeed(true)}
          disabled={refreshing}
          aria-label="Refresh feed"
          className="min-h-[40px] min-w-[40px] px-3 rounded-xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/5"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-violet-500' : ''}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>

      {/* Horizontal Stories Tray */}
      <section aria-label="Stories" className="px-4 sm:px-0 py-2">
        <div className="flex items-center gap-4 overflow-x-auto no-scrollbar pb-2">
          <button
            type="button"
            onClick={onGoCreateStory}
            className="flex flex-col items-center gap-1.5 shrink-0 group"
          >
            <div className="relative">
              <Avatar src={currentUser.avatarUrl} name={currentUser.displayName} size="lg" />
              <span className="absolute -bottom-0.5 -right-0.5 h-6 w-6 rounded-full brand-gradient text-white flex items-center justify-center ring-2 ring-[#F8F7FC] dark:ring-[#080C18]">
                <Plus className="h-3.5 w-3.5" />
              </span>
            </div>
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 max-w-[70px] truncate">
              Your Story
            </span>
          </button>

          {storyAuthors.map(({ story, firstIdx }) => (
            <button
              key={story.id}
              type="button"
              onClick={() => setViewerIndex(firstIdx)}
              className="flex flex-col items-center gap-1.5 shrink-0"
            >
              <Avatar src={story.authorAvatarUrl} name={story.authorUsername} size="lg" hasStory />
              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200 max-w-[70px] truncate">
                @{story.authorUsername}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Feed Content */}
      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-3">
          <Loader2 className="h-7 w-7 animate-spin text-violet-500" />
          <p className="text-xs text-slate-500 dark:text-slate-400">Loading your feed...</p>
        </div>
      ) : error ? (
        <div className="mx-4 sm:mx-0 mt-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 p-5 text-center">
          <p className="text-sm font-semibold text-rose-500">{error}</p>
          <button
            type="button"
            onClick={() => loadFeed(true)}
            className="mt-3 min-h-[40px] px-4 rounded-xl bg-rose-600 text-xs font-semibold text-white"
          >
            Try Again
          </button>
        </div>
      ) : posts.length === 0 ? (
        <div className="mx-4 sm:mx-0 mt-4 rounded-3xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 p-10 text-center">
          <Compass className="mx-auto h-10 w-10 text-violet-500 mb-3" />
          <h2 className="font-display text-lg font-bold">
            {feedMode === 'following' ? 'Your Following feed is quiet' : 'No posts yet'}
          </h2>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            {feedMode === 'following'
              ? 'Follow creators in Search & Discover to see their photos and reels here.'
              : 'Be the first to share a photo, video, or story on JivanSathi.'}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={onGoDiscover}
              className="min-h-[44px] px-5 rounded-xl brand-gradient text-xs font-semibold text-white"
            >
              Discover Accounts
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-2 space-y-5">
          {posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              currentUser={currentUser}
              onOpenProfile={onOpenProfile}
              onHashtagClick={onSearchHashtag}
              onDeleted={(id) => {
                setPosts((prev) => prev.filter((p) => p.id !== id));
                onRefreshSelf();
              }}
            />
          ))}

          {hasMore && (
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={handleLoadMore}
                className="min-h-[44px] px-6 rounded-xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-white/5 inline-flex items-center gap-2"
              >
                {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Load More Posts</span>
              </button>
            </div>
          )}
        </div>
      )}

      {viewerIndex !== null && stories.length > 0 && (
        <StoryViewerModal
          stories={stories}
          initialIndex={viewerIndex}
          currentUid={currentUser.uid}
          onClose={() => setViewerIndex(null)}
          onOpenProfile={onOpenProfile}
          onReply={handleStoryReply}
          onDeleted={(storyId) => {
            setStories((prev) => prev.filter((s) => s.id !== storyId));
          }}
        />
      )}
    </div>
  );
};
