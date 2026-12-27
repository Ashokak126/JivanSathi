import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Film,
  Heart,
  Loader2,
  MessageCircle,
  Share2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  getPublicFeedPosts,
  isPostLiked,
  isPostSaved,
  toggleLikePost,
  toggleSavePost,
} from '../services/feedService';
import { Post, UserProfile } from '../types/models';
import { formatCompactCount } from '../utils/formatTime';
import { Avatar } from '../components/Avatar';
import { CommentsModal } from '../components/CommentsModal';

interface ReelsPageProps {
  currentUser: UserProfile;
  onOpenProfile: (uid: string) => void;
  onGoCreateReel: () => void;
}

const ReelSlide: React.FC<{
  reel: Post;
  currentUser: UserProfile;
  muted: boolean;
  onToggleMute: () => void;
  onOpenProfile: (uid: string) => void;
}> = ({ reel, currentUser, muted, onToggleMute, onOpenProfile }) => {
  const [liked, setLiked] = useState(false);
  const [saved, setSaved] = useState(false);
  const [likesCount, setLikesCount] = useState(reel.likesCount);
  const [commentsCount, setCommentsCount] = useState(reel.commentsCount);
  const [showComments, setShowComments] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const slideRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const slide = slideRef.current;
    if (!slide) return;
    const observer = new IntersectionObserver(
      ([entry]) => setIsVisible(entry.isIntersecting && entry.intersectionRatio >= 0.6),
      { threshold: [0, 0.6, 1] },
    );
    observer.observe(slide);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (isVisible && !isPaused) {
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [isVisible, isPaused]);

  useEffect(() => {
    Promise.all([
      isPostLiked(reel.id, currentUser.uid),
      isPostSaved(currentUser.uid, reel.id),
    ]).then(([l, s]) => {
      setLiked(l);
      setSaved(s);
    });
  }, [reel.id, currentUser.uid]);

  const handleLike = async () => {
    const next = !liked;
    setLiked(next);
    setLikesCount((c) => (next ? c + 1 : Math.max(0, c - 1)));
    try {
      const synced = await toggleLikePost(currentUser, reel, liked);
      setLikesCount(synced);
    } catch {
      setLiked(liked);
      setLikesCount(likesCount);
    }
  };

  const handleSave = async () => {
    const next = !saved;
    setSaved(next);
    try {
      await toggleSavePost(currentUser.uid, reel, saved);
    } catch {
      setSaved(saved);
    }
  };

  const handleShare = async () => {
    const text = `Watch @${reel.authorUsername}'s reel on JivanSathi: ${reel.caption}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'JivanSathi Reel', text, url: window.location.href });
      } else {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }
    } catch {
      // Cancelled
    }
  };

  return (
    <div ref={slideRef} className="relative snap-start h-[calc(100dvh-118px)] lg:h-[calc(100dvh-48px)] w-full max-w-md mx-auto sm:rounded-3xl overflow-hidden bg-black border border-white/10 flex items-center justify-center">
      {reel.mediaType === 'video' ? (
        <video
          ref={videoRef}
          src={reel.mediaUrls[0]}
          loop
          muted={muted}
          playsInline
          onClick={(e) => {
            const vid = e.currentTarget;
            if (vid.paused) {
              setIsPaused(false);
              void vid.play().catch(() => {});
            } else {
              setIsPaused(true);
              vid.pause();
            }
          }}
          className="h-full w-full object-cover cursor-pointer"
        />
      ) : (
        <img
          src={reel.mediaUrls[0]}
          alt={reel.caption || 'Reel'}
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
        />
      )}

      {/* Top mute button */}
      <button
        type="button"
        onClick={onToggleMute}
        aria-label={muted ? 'Unmute video' : 'Mute video'}
        className="absolute top-4 right-4 z-10 h-10 w-10 rounded-full bg-black/50 backdrop-blur-sm text-white flex items-center justify-center"
      >
        {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
      </button>

      {/* Bottom gradient scrim + creator info */}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-5 pr-16 text-white">
        <button
          type="button"
          onClick={() => onOpenProfile(reel.authorId)}
          className="flex items-center gap-2.5 text-left mb-2.5"
        >
          <Avatar src={reel.authorAvatarUrl} name={reel.authorDisplayName} size="sm" />
          <div>
            <p className="text-sm font-bold leading-tight">{reel.authorDisplayName}</p>
            <p className="text-xs text-white/75">@{reel.authorUsername}</p>
          </div>
        </button>

        {reel.caption && <p className="text-sm leading-snug line-clamp-3">{reel.caption}</p>}
        {reel.hashtags.length > 0 && (
          <p className="mt-1.5 text-xs font-medium text-sky-300">
            {reel.hashtags.map((h) => `#${h}`).join(' ')}
          </p>
        )}
      </div>

      {/* Right vertical action rail */}
      <div className="absolute right-3 bottom-6 z-10 flex flex-col items-center gap-4 text-white">
        <button
          type="button"
          onClick={handleLike}
          className="flex flex-col items-center gap-1 min-w-[44px]"
          aria-label="Like reel"
        >
          <span className="h-11 w-11 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center">
            <Heart className={`h-5 w-5 ${liked ? 'fill-rose-500 text-rose-500' : ''}`} />
          </span>
          <span className="text-[11px] font-mono-nums font-semibold">
            {formatCompactCount(likesCount)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setShowComments(true)}
          className="flex flex-col items-center gap-1 min-w-[44px]"
          aria-label="Comment on reel"
        >
          <span className="h-11 w-11 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center">
            <MessageCircle className="h-5 w-5" />
          </span>
          <span className="text-[11px] font-mono-nums font-semibold">
            {formatCompactCount(commentsCount)}
          </span>
        </button>

        <button
          type="button"
          onClick={handleSave}
          className="flex flex-col items-center gap-1 min-w-[44px]"
          aria-label="Save reel"
        >
          <span className="h-11 w-11 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center">
            <Bookmark className={`h-5 w-5 ${saved ? 'fill-violet-400 text-violet-400' : ''}`} />
          </span>
          <span className="text-[11px] font-semibold">Save</span>
        </button>

        <button
          type="button"
          onClick={handleShare}
          className="flex flex-col items-center gap-1 min-w-[44px]"
          aria-label="Share reel"
        >
          <span className="h-11 w-11 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center">
            <Share2 className="h-5 w-5" />
          </span>
          <span className="text-[11px] font-semibold">{copied ? 'Copied' : 'Share'}</span>
        </button>
      </div>

      {showComments && (
        <CommentsModal
          post={reel}
          currentUser={currentUser}
          onClose={() => setShowComments(false)}
          onCommentAdded={(_, next) => setCommentsCount(next)}
          onOpenProfile={onOpenProfile}
        />
      )}
    </div>
  );
};

export const ReelsPage: React.FC<ReelsPageProps> = ({
  currentUser,
  onOpenProfile,
  onGoCreateReel,
}) => {
  const [reels, setReels] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [muted, setMuted] = useState(true);

  const loadReels = () => {
    setLoading(true);
    setError('');
    getPublicFeedPosts({ pageSize: 25, typeFilter: 'reel' })
      .then((res) => setReels(res.posts))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load reels.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadReels();
  }, []);

  if (loading) {
    return (
      <div className="py-24 flex justify-center">
        <Loader2 className="h-7 w-7 animate-spin text-violet-500" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <div className="rounded-3xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 p-8 space-y-3">
          <p className="text-sm font-semibold text-rose-500">Could not load Reels</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{error}</p>
          <button
            type="button"
            onClick={loadReels}
            className="min-h-[42px] px-5 rounded-xl brand-gradient text-xs font-semibold text-white"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  if (reels.length === 0) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <div className="rounded-3xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 p-10">
          <Film className="mx-auto h-10 w-10 text-violet-500 mb-3" />
          <h2 className="font-display text-lg font-bold">No Reels yet</h2>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            Upload a vertical video reel to kick off the stream.
          </p>
          <button
            type="button"
            onClick={onGoCreateReel}
            className="mt-5 min-h-[44px] px-5 rounded-xl brand-gradient text-xs font-semibold text-white"
          >
            Create Reel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[calc(100dvh-118px)] lg:h-[calc(100dvh-24px)] overflow-y-auto snap-y snap-mandatory space-y-4 sm:py-3 no-scrollbar">
      {reels.map((reel) => (
        <ReelSlide
          key={reel.id}
          reel={reel}
          currentUser={currentUser}
          muted={muted}
          onToggleMute={() => setMuted((m) => !m)}
          onOpenProfile={onOpenProfile}
        />
      ))}
    </div>
  );
};
