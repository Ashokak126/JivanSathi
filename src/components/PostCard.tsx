import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Film,
  Flag,
  Heart,
  ImageOff,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Share2,
  Trash2,
} from 'lucide-react';
import {
  deleteOwnPost,
  isPostLiked,
  isPostSaved,
  toggleLikePost,
  toggleSavePost,
} from '../services/feedService';
import { Post, UserProfile } from '../types/models';
import { formatCompactCount, formatRelativeTime } from '../utils/formatTime';
import { Avatar } from './Avatar';
import { CommentsModal } from './CommentsModal';
import { ReportModal } from './ReportModal';

interface PostCardProps {
  post: Post;
  currentUser: UserProfile;
  onOpenProfile: (uid: string) => void;
  onHashtagClick?: (tag: string) => void;
  onDeleted?: (postId: string) => void;
}

export const PostCard: React.FC<PostCardProps> = ({
  post,
  currentUser,
  onOpenProfile,
  onHashtagClick,
  onDeleted,
}) => {
  const [liked, setLiked] = useState(false);
  const [saved, setSaved] = useState(false);
  const [likesCount, setLikesCount] = useState(post.likesCount);
  const [commentsCount, setCommentsCount] = useState(post.commentsCount);
  const [mediaIdx, setMediaIdx] = useState(0);
  const [mediaError, setMediaError] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [shareNote, setShareNote] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setLikesCount(post.likesCount);
    setCommentsCount(post.commentsCount);
  }, [post.likesCount, post.commentsCount]);

  useEffect(() => {
    let active = true;
    Promise.all([
      isPostLiked(post.id, currentUser.uid),
      isPostSaved(currentUser.uid, post.id),
    ]).then(([l, s]) => {
      if (!active) return;
      setLiked(l);
      setSaved(s);
    });
    return () => {
      active = false;
    };
  }, [post.id, currentUser.uid]);

  const handleToggleLike = async () => {
    const nextLiked = !liked;
    setLiked(nextLiked);
    setLikesCount((c) => (nextLiked ? c + 1 : Math.max(0, c - 1)));
    try {
      const synced = await toggleLikePost(currentUser, post, liked);
      setLikesCount(synced);
    } catch {
      setLiked(liked);
      setLikesCount(likesCount);
    }
  };

  const handleToggleSave = async () => {
    const nextSaved = !saved;
    setSaved(nextSaved);
    try {
      await toggleSavePost(currentUser.uid, post, saved);
    } catch {
      setSaved(saved);
    }
  };

  const handleShare = async () => {
    const shareText = `${post.authorDisplayName} (@${post.authorUsername}) on JivanSathi: ${post.caption}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'JivanSathi Post', text: shareText, url: window.location.href });
      } else {
        await navigator.clipboard.writeText(shareText);
        setShareNote('Copied');
        setTimeout(() => setShareNote(''), 1800);
      }
    } catch {
      // User cancelled share sheet
    }
  };

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await deleteOwnPost(currentUser.uid, post.id);
      setShowMenu(false);
      onDeleted?.(post.id);
    } finally {
      setDeleting(false);
    }
  };

  const currentMediaUrl = post.mediaUrls[mediaIdx] || '';
  const isVideo = post.mediaType === 'video' || post.type === 'reel';

  return (
    <article className="bg-white dark:bg-[#10172B] sm:rounded-3xl border-b sm:border border-slate-200 dark:border-white/10 overflow-hidden transition-colors">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-4 py-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <Avatar
            src={post.authorAvatarUrl}
            name={post.authorDisplayName}
            size="sm"
            onClick={() => onOpenProfile(post.authorId)}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm">
              <button
                type="button"
                onClick={() => onOpenProfile(post.authorId)}
                className="font-semibold text-slate-900 dark:text-white truncate hover:underline"
              >
                {post.authorDisplayName}
              </button>
              <span className="text-slate-400">·</span>
              <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                @{post.authorUsername}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono-nums">{formatRelativeTime(post.createdAt)}</span>
              {post.location && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-0.5 truncate">
                    <MapPin className="h-3 w-3 shrink-0" />
                    <span className="truncate">{post.location}</span>
                  </span>
                </>
              )}
              {post.type === 'reel' && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 text-violet-500 dark:text-violet-400 font-medium">
                    <Film className="h-3 w-3" />
                    Reel
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setShowMenu((m) => !m)}
            aria-label="Post options"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <MoreHorizontal className="h-5 w-5" />
          </button>

          {showMenu && (
            <div className="absolute right-0 top-11 z-20 w-44 rounded-2xl bg-white dark:bg-[#18213B] border border-slate-200 dark:border-white/10 shadow-xl py-1.5">
              {post.authorId === currentUser.uid ? (
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDelete}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>{deleting ? 'Deleting...' : 'Delete Post'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    setShowReport(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                >
                  <Flag className="h-4 w-4" />
                  <span>Report Post</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Media viewport */}
      <div className="relative bg-slate-950 aspect-[4/4] sm:aspect-[4/3] w-full flex items-center justify-center overflow-hidden">
        {mediaError || !currentMediaUrl ? (
          <div className="flex flex-col items-center justify-center gap-2 text-slate-400 p-6">
            <ImageOff className="h-8 w-8" />
            <span className="text-xs">Media unavailable</span>
          </div>
        ) : isVideo ? (
          <video
            src={currentMediaUrl}
            controls
            playsInline
            preload="metadata"
            className="h-full w-full object-contain bg-black"
            onError={() => setMediaError(true)}
          />
        ) : (
          <img
            src={currentMediaUrl}
            alt={post.caption || `Post by ${post.authorUsername}`}
            referrerPolicy="no-referrer"
            onError={() => setMediaError(true)}
            className="h-full w-full object-cover"
          />
        )}

        {post.mediaUrls.length > 1 && (
          <>
            {mediaIdx > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMediaError(false);
                  setMediaIdx((i) => i - 1);
                }}
                aria-label="Previous image"
                className="absolute left-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-black/55 text-white flex items-center justify-center backdrop-blur-sm"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}
            {mediaIdx < post.mediaUrls.length - 1 && (
              <button
                type="button"
                onClick={() => {
                  setMediaError(false);
                  setMediaIdx((i) => i + 1);
                }}
                aria-label="Next image"
                className="absolute right-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-black/55 text-white flex items-center justify-center backdrop-blur-sm"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            )}
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5">
              {post.mediaUrls.map((_, idx) => (
                <span
                  key={idx}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === mediaIdx ? 'w-4 bg-white' : 'w-1.5 bg-white/50'
                  }`}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {/* Action bar */}
      <div className="px-4 pt-3 pb-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleToggleLike}
              aria-label={liked ? 'Unlike post' : 'Like post'}
              className={`min-h-[44px] px-2.5 rounded-xl inline-flex items-center gap-1.5 text-sm font-semibold transition-transform active:scale-95 ${
                liked
                  ? 'text-rose-500'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5'
              }`}
            >
              <Heart className={`h-5 w-5 ${liked ? 'fill-rose-500' : ''}`} />
              <span className="font-mono-nums text-xs">{formatCompactCount(likesCount)}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowComments(true)}
              aria-label="Open comments"
              className="min-h-[44px] px-2.5 rounded-xl inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5"
            >
              <MessageCircle className="h-5 w-5" />
              <span className="font-mono-nums text-xs">{formatCompactCount(commentsCount)}</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              aria-label="Share post"
              className="min-h-[44px] px-2.5 rounded-xl inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5"
            >
              <Share2 className="h-5 w-5" />
              {shareNote && <span className="text-xs text-violet-500">{shareNote}</span>}
            </button>
          </div>

          <button
            type="button"
            onClick={handleToggleSave}
            aria-label={saved ? 'Remove from saved' : 'Save post'}
            className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors ${
              saved
                ? 'text-violet-500'
                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5'
            }`}
          >
            <Bookmark className={`h-5 w-5 ${saved ? 'fill-violet-500' : ''}`} />
          </button>
        </div>

        {/* Caption & unboxed hashtags */}
        {(post.caption || post.hashtags.length > 0) && (
          <div className="text-sm leading-relaxed text-slate-800 dark:text-slate-200 break-words">
            {post.caption && (
              <p>
                <button
                  type="button"
                  onClick={() => onOpenProfile(post.authorId)}
                  className="font-semibold text-slate-900 dark:text-white mr-2 hover:underline"
                >
                  @{post.authorUsername}
                </button>
                {post.caption}
              </p>
            )}
            {post.hashtags.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-1 text-xs font-medium text-violet-600 dark:text-violet-400">
                {post.hashtags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => onHashtagClick?.(tag)}
                    className="hover:underline"
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {showComments && (
        <CommentsModal
          post={post}
          currentUser={currentUser}
          onClose={() => setShowComments(false)}
          onCommentAdded={(_, nextCount) => setCommentsCount(nextCount)}
          onOpenProfile={onOpenProfile}
        />
      )}

      {showReport && (
        <ReportModal
          reporterId={currentUser.uid}
          targetType="post"
          targetId={post.id}
          targetOwnerId={post.authorId}
          targetLabel={`@${post.authorUsername}'s post`}
          onClose={() => setShowReport(false)}
        />
      )}
    </article>
  );
};
