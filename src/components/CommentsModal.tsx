import React, { useEffect, useState } from 'react';
import { Loader2, MessageSquare, Send, Trash2, X } from 'lucide-react';
import { addPostComment, deletePostComment, getPostComments } from '../services/feedService';
import { LIMITS, Post, PostComment, UserProfile } from '../types/models';
import { formatRelativeTime } from '../utils/formatTime';
import { Avatar } from './Avatar';

interface CommentsModalProps {
  post: Post;
  currentUser: UserProfile;
  onClose: () => void;
  onCommentAdded: (postId: string, nextCount: number) => void;
  onOpenProfile: (uid: string) => void;
}

export const CommentsModal: React.FC<CommentsModalProps> = ({
  post,
  currentUser,
  onClose,
  onCommentAdded,
  onOpenProfile,
}) => {
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    getPostComments(post.id)
      .then(setComments)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load comments.'))
      .finally(() => setLoading(false));
  }, [post.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    setError('');
    try {
      const { comment, commentsCount } = await addPostComment(currentUser, post, text);
      setComments((prev) => [...prev, comment]);
      onCommentAdded(post.id, commentsCount);
      setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not post comment.');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteComment = async (comment: PostComment) => {
    if (deletingId) return;
    setDeletingId(comment.id);
    setError('');
    try {
      const nextCount = await deletePostComment(post, comment.id);
      setComments((prev) => prev.filter((item) => item.id !== comment.id));
      onCommentAdded(post.id, nextCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete comment.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4">
      <div className="w-full sm:max-w-lg h-[78vh] sm:h-[70vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
          <h3 className="font-display text-base font-bold">Comments</h3>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
            aria-label="Close comments"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {loading ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-violet-500" />
            </div>
          ) : comments.length === 0 ? (
            <div className="py-12 text-center">
              <MessageSquare className="mx-auto h-8 w-8 text-slate-400 mb-2" />
              <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
                No comments yet. Start the conversation.
              </p>
            </div>
          ) : (
            comments.map((c) => (
              <div key={c.id} className="flex items-start gap-3">
                <Avatar
                  src={c.authorAvatarUrl}
                  name={c.authorUsername}
                  size="sm"
                  onClick={() => {
                    onClose();
                    onOpenProfile(c.authorId);
                  }}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenProfile(c.authorId);
                        }}
                        className="font-semibold text-slate-900 dark:text-white hover:underline truncate"
                      >
                        @{c.authorUsername}
                      </button>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-400 font-mono-nums shrink-0">
                        {formatRelativeTime(c.createdAt)}
                      </span>
                    </div>
                    {(c.authorId === currentUser.uid || post.authorId === currentUser.uid) && (
                      <button
                        type="button"
                        disabled={deletingId === c.id}
                        onClick={() => handleDeleteComment(c)}
                        aria-label="Delete comment"
                        className="p-1 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 disabled:opacity-40 shrink-0"
                      >
                        {deletingId === c.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-slate-700 dark:text-slate-200 break-words">
                    {c.text}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>

        {error && <p className="px-4 pb-1 text-xs text-rose-500">{error}</p>}

        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2.5 px-4 py-3 border-t border-slate-200 dark:border-white/10 pb-safe"
        >
          <Avatar src={currentUser.avatarUrl} name={currentUser.displayName} size="sm" />
          <input
            type="text"
            maxLength={LIMITS.COMMENT_MAX}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Write a comment..."
            className="flex-1 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 px-3.5 text-sm outline-none focus:border-violet-500"
          />
          <button
            type="submit"
            disabled={!text.trim() || sending}
            className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl brand-gradient text-white disabled:opacity-40"
            aria-label="Post comment"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </form>
      </div>
    </div>
  );
};
