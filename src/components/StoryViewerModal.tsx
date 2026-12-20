import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, Loader2, Lock, Send, Trash2, X } from 'lucide-react';
import { deleteOwnStory, markStoryViewed } from '../services/feedService';
import { Story } from '../types/models';
import { formatRelativeTime } from '../utils/formatTime';
import { Avatar } from './Avatar';

interface StoryViewerModalProps {
  stories: Story[];
  initialIndex: number;
  currentUid: string;
  onClose: () => void;
  onOpenProfile: (uid: string) => void;
  onReply: (story: Story, message: string) => Promise<void>;
  onDeleted?: (storyId: string) => void;
}

export const StoryViewerModal: React.FC<StoryViewerModalProps> = ({
  stories,
  initialIndex,
  currentUid,
  onClose,
  onOpenProfile,
  onReply,
  onDeleted,
}) => {
  const [index, setIndex] = useState(initialIndex);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);
  const [replyError, setReplyError] = useState('');

  const story = stories[index];

  useEffect(() => {
    if (!story) return;
    setProgress(0);
    setReplyText('');
    setReplyError('');
    markStoryViewed(currentUid, story).catch(() => {});
  }, [story?.id, currentUid]);

  useEffect(() => {
    if (!story || paused) return;
    const durationMs = story.mediaType === 'video' ? 12000 : 5000;
    const stepMs = 50;
    const increment = (stepMs / durationMs) * 100;

    const timer = setInterval(() => {
      setProgress((prev) => {
        if (prev + increment >= 100) {
          if (index < stories.length - 1) {
            setIndex((i) => i + 1);
          } else {
            onClose();
          }
          return 0;
        }
        return prev + increment;
      });
    }, stepMs);

    return () => clearInterval(timer);
  }, [story?.id, index, stories.length, paused, onClose]);

  if (!story) return null;

  const goPrev = () => {
    if (index > 0) setIndex(index - 1);
  };
  const goNext = () => {
    if (index < stories.length - 1) setIndex(index + 1);
    else onClose();
  };

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    setPaused(true);
    try {
      await deleteOwnStory(currentUid, story.id);
      onDeleted?.(story.id);
      if (stories.length <= 1) {
        onClose();
      } else if (index >= stories.length - 1) {
        setIndex(Math.max(0, index - 1));
      }
    } finally {
      setDeleting(false);
      setPaused(false);
    }
  };

  const handleReply = async (event: React.FormEvent) => {
    event.preventDefault();
    const message = replyText.trim();
    if (!message || replying) return;

    setReplying(true);
    setReplyError('');
    setPaused(true);
    try {
      await onReply(story, message);
      setReplyText('');
    } catch (error) {
      setReplyError(error instanceof Error ? error.message : 'Could not send story reply.');
      setPaused(false);
    } finally {
      setReplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black flex items-center justify-center">
      <div className="relative w-full h-full sm:max-w-md sm:h-[88vh] sm:rounded-3xl overflow-hidden bg-[#080C18]">
        {/* Progress bars */}
        <div className="absolute top-3 left-3 right-3 z-20 flex items-center gap-1.5 pt-safe">
          {stories.map((s, i) => (
            <div key={s.id} className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden">
              <div
                className="h-full bg-white transition-[width] duration-75"
                style={{
                  width: i < index ? '100%' : i === index ? `${progress}%` : '0%',
                }}
              />
            </div>
          ))}
        </div>

        {/* Top author bar */}
        <div className="absolute top-7 left-3 right-3 z-20 flex items-center justify-between pt-safe">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenProfile(story.authorId);
            }}
            className="flex items-center gap-2.5 text-left"
          >
            <Avatar src={story.authorAvatarUrl} name={story.authorUsername} size="sm" />
            <div>
              <p className="text-sm font-semibold text-white">@{story.authorUsername}</p>
              <div className="flex items-center gap-1.5 text-[11px] text-white/75">
                <span>{formatRelativeTime(story.createdAt)}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1 capitalize">
                  <Lock className="h-3 w-3" />
                  {story.privacy}
                </span>
              </div>
            </div>
          </button>

          <div className="flex items-center gap-2">
            {story.authorId === currentUid && (
              <button
                type="button"
                disabled={deleting}
                onClick={handleDelete}
                aria-label="Delete story"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-black/40 text-white hover:bg-rose-600/85 disabled:opacity-50"
              >
                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-black/40 text-white hover:bg-black/60"
              aria-label="Close story viewer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Media */}
        <div
          className="h-full w-full flex items-center justify-center"
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
          onPointerCancel={() => setPaused(false)}
        >
          {story.mediaType === 'video' ? (
            <video
              key={story.id}
              src={story.mediaUrl}
              autoPlay
              playsInline
              className="h-full w-full object-cover"
              onEnded={goNext}
            />
          ) : (
            <img
              src={story.mediaUrl}
              alt={story.caption || `${story.authorUsername} story`}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          )}
        </div>

        {/* Tap zones */}
        <button
          type="button"
          onClick={goPrev}
          aria-label="Previous story"
          className="absolute inset-y-20 left-0 w-1/3 z-10 flex items-center justify-start pl-2 opacity-0 hover:opacity-100 transition-opacity"
        >
          <span className="h-9 w-9 rounded-full bg-black/40 text-white flex items-center justify-center">
            <ChevronLeft className="h-5 w-5" />
          </span>
        </button>
        <button
          type="button"
          onClick={goNext}
          aria-label="Next story"
          className="absolute inset-y-20 right-0 w-1/3 z-10 flex items-center justify-end pr-2 opacity-0 hover:opacity-100 transition-opacity"
        >
          <span className="h-9 w-9 rounded-full bg-black/40 text-white flex items-center justify-center">
            <ChevronRight className="h-5 w-5" />
          </span>
        </button>

        {/* Bottom caption & view count */}
        <div className="absolute bottom-0 inset-x-0 z-20 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-5 pb-safe">
          {story.caption && <p className="text-sm text-white leading-relaxed mb-2">{story.caption}</p>}
          {story.authorId !== currentUid && (
            <form onSubmit={handleReply} className="mb-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={(event) => setReplyText(event.target.value)}
                  onFocus={() => setPaused(true)}
                  onBlur={() => {
                    if (!replying) setPaused(false);
                  }}
                  maxLength={2000}
                  placeholder="Reply to story..."
                  aria-label="Reply to story"
                  className="min-h-[44px] min-w-0 flex-1 rounded-full border border-white/40 bg-black/35 px-4 text-sm text-white placeholder:text-white/70 outline-none focus:border-white"
                />
                <button
                  type="submit"
                  disabled={!replyText.trim() || replying}
                  aria-label="Send story reply"
                  className="h-11 w-11 shrink-0 rounded-full bg-white text-slate-900 flex items-center justify-center disabled:opacity-50"
                >
                  {replying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                </button>
              </div>
              {replyError && <p className="mt-1 text-xs text-rose-300">{replyError}</p>}
            </form>
          )}
          <div className="flex items-center gap-1.5 text-xs text-white/80 font-mono-nums">
            <Eye className="h-3.5 w-3.5" />
            <span>{story.viewsCount} views · Expires in 24h</span>
          </div>
        </div>
      </div>
    </div>
  );
};
