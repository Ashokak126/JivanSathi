import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  CheckCheck,
  ImagePlus,
  Link as LinkIcon,
  Loader2,
  MessageSquarePlus,
  Phone,
  Search,
  Send,
  ShieldBan,
  Sparkles,
  Trash2,
  MoreVertical,
  Video,
  X,
} from 'lucide-react';
import { getUserProfile } from '../services/authService';
import {
  getOrCreateChatThread,
  deleteSentChatMessage,
  deleteChatMessageForMe,
  markChatAsRead,
  sendChatMessage,
  setTypingState,
  subscribeToChatMessages,
  subscribeToChatThreads,
} from '../services/chatService';
import { searchUsersByUsername } from '../services/feedService';
import { checkRelationship } from '../services/socialService';
import { sanitizeFileName, uploadMediaFile } from '../services/storageService';
import {
  sendChatSnap,
  openChatSnap,
  subscribeToChatSnaps,
} from '../services/chatFeatureService';
import { DailyPromptPanel } from '../components/DailyPromptPanel';
import { SathiSyncPanel } from '../components/SathiSyncPanel';
import { CallType, ChatMessage, ChatSnap, ChatThread, LIMITS, UserProfile } from '../types/models';
import { formatClockTime, formatRelativeTime } from '../utils/formatTime';
import { Avatar } from '../components/Avatar';

interface MessagesPageProps {
  currentUser: UserProfile;
  initialChatId?: string;
  onOpenProfile: (uid: string) => void;
  onStartCall: (
    target: { uid: string; username: string; displayName: string; avatarUrl: string },
    type: CallType,
  ) => void;
}

export const MessagesPage: React.FC<MessagesPageProps> = ({
  currentUser,
  initialChatId,
  onOpenProfile,
  onStartCall,
}) => {
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [activeChatId, setActiveChatId] = useState<string | null>(initialChatId || null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [peerProfile, setPeerProfile] = useState<UserProfile | null>(null);
  const [isBlockedChat, setIsBlockedChat] = useState(false);
  const [peerIsFriend, setPeerIsFriend] = useState(false);
  const [snaps, setSnaps] = useState<ChatSnap[]>([]);
  const [viewingSnap, setViewingSnap] = useState<{
    mediaUrl: string;
    mediaType: 'image' | 'video';
  } | null>(null);
  const [showDailyPrompt, setShowDailyPrompt] = useState(false);

  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadingSnap, setUploadingSnap] = useState(false);
  const [showUrlBar, setShowUrlBar] = useState(false);
  const [mediaUrlInput, setMediaUrlInput] = useState('');
  const [showNewChat, setShowNewChat] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [foundUsers, setFoundUsers] = useState<UserProfile[]>([]);
  const [chatFilter, setChatFilter] = useState('');
  const [error, setError] = useState('');

  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!viewingSnap) return;
    const timer = window.setTimeout(() => setViewingSnap(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [viewingSnap]);

  useEffect(() => {
    if (initialChatId) setActiveChatId(initialChatId);
  }, [initialChatId]);

  // Subscribe to threads
  useEffect(() => {
    setLoadingThreads(true);
    const unsub = subscribeToChatThreads(
      currentUser.uid,
      (list) => {
        setThreads(list);
        setLoadingThreads(false);
      },
      (err) => {
        setError(err instanceof Error ? err.message : 'Unable to load conversations.');
        setLoadingThreads(false);
      },
    );
    return unsub;
  }, [currentUser.uid]);

  const activeThread = threads.find((t) => t.id === activeChatId) || null;
  const peerUid = activeThread?.participantIds.find((id) => id !== currentUser.uid) || '';

  // Load peer presence + block status when active chat changes
  useEffect(() => {
    if (!peerUid) {
      setPeerProfile(null);
      setIsBlockedChat(false);
      setPeerIsFriend(false);
      return;
    }
    let active = true;
    setPeerIsFriend(false);
    Promise.all([
      getUserProfile(peerUid).catch(() => null),
      checkRelationship(currentUser.uid, peerUid).catch(() => null),
    ]).then(([prof, rel]) => {
      if (!active) return;
      setPeerProfile(prof);
      setIsBlockedChat(Boolean(rel?.isBlocked || rel?.isBlockedByTarget));
      setPeerIsFriend(Boolean(rel?.isFriend));
    });
    return () => {
      active = false;
    };
  }, [peerUid, currentUser.uid]);

  // Subscribe to messages of active thread
  useEffect(() => {
    if (!activeChatId) {
      setMessages([]);
      return;
    }
    window.scrollTo(0, 0);
    const unsub = subscribeToChatMessages(
      activeChatId,
      currentUser.uid,
      (msgs) => {
        setMessages(msgs);
        requestAnimationFrame(() => {
          const el = messagesScrollRef.current;
          if (el) {
            el.scrollTop = el.scrollHeight;
          }
        });
      },
      (err) => setError(err instanceof Error ? err.message : 'Failed to load messages.'),
    );
    return unsub;
  }, [activeChatId]);

  useEffect(() => {
    setSnaps([]);
    setShowDailyPrompt(false);
    if (!activeChatId || !peerIsFriend || isBlockedChat) return;
    return subscribeToChatSnaps(
      activeChatId,
      currentUser.uid,
      setSnaps,
      (snapError) => {
        console.error('Snap listener error:', snapError);
        setError('Could not load snaps for this conversation.');
      },
    );
  }, [activeChatId, currentUser.uid, peerIsFriend, isBlockedChat]);

  // Mark incoming messages as read
  useEffect(() => {
    if (activeThread && messages.length > 0) {
      markChatAsRead(activeThread, currentUser.uid, messages);
    }
  }, [activeThread?.id, messages.length, currentUser.uid]);

  // New chat user search
  useEffect(() => {
    if (!showNewChat) return;
    let active = true;
    searchUsersByUsername(userSearch).then((list) => {
      if (active) setFoundUsers(list.filter((u) => u.uid !== currentUser.uid));
    });
    return () => {
      active = false;
    };
  }, [showNewChat, userSearch, currentUser.uid]);

  const handleTypingChange = (val: string) => {
    setText(val);
    if (!activeThread || isBlockedChat) return;
    setTypingState(activeThread, currentUser.uid, val.trim().length > 0);
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => {
      setTypingState(activeThread, currentUser.uid, false);
    }, 2200);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !peerUid || !text.trim() || sending || isBlockedChat) return;
    setSending(true);
    setError('');
    try {
      await sendChatMessage({
        chat: activeThread,
        sender: currentUser,
        peerUid,
        text,
      });
      setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Message failed to send.');
    } finally {
      setSending(false);
    }
  };

  const handleAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeThread || !peerUid || isBlockedChat) return;
    setUploadingMedia(true);
    setError('');
    try {
      const path = `chats/${activeThread.id}/${currentUser.uid}/${Date.now()}_${sanitizeFileName(file.name)}`;
      const url = await uploadMediaFile(path, file);
      await sendChatMessage({
        chat: activeThread,
        sender: currentUser,
        peerUid,
        text: text.trim(),
        mediaUrl: url,
        mediaType: file.type.startsWith('video/') ? 'video' : 'image',
      });
      setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Attachment upload failed.');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleSendMediaUrl = async () => {
    const cleanUrl = mediaUrlInput.trim();
    if (!cleanUrl || !activeThread || !peerUid || isBlockedChat) return;
    if (!/^https?:\/\//i.test(cleanUrl)) {
      setError('Please enter a valid https:// image or video URL.');
      return;
    }
    setSending(true);
    setError('');
    try {
      await sendChatMessage({
        chat: activeThread,
        sender: currentUser,
        peerUid,
        text: text.trim(),
        mediaUrl: cleanUrl.slice(0, 1000),
        mediaType: /\.(mp4|webm|mov)(\?|$)/i.test(cleanUrl) ? 'video' : 'image',
      });
      setMediaUrlInput('');
      setShowUrlBar(false);
      setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send media URL.');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteForMe = async (message: ChatMessage) => {
    if (!activeThread || !peerUid) return;
    setDeletingMessageId(message.id);
    setError('');
    try {
      await deleteChatMessageForMe(activeThread.id, message.id, currentUser.uid);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete this message for you.');
    } finally {
      setDeletingMessageId(null);
    }
  };

  const handleDeleteForEveryone = async (message: ChatMessage) => {
    if (!activeThread || !peerUid || message.senderId !== currentUser.uid) return;
    if (!window.confirm('Delete this message for everyone?')) return;
    setDeletingMessageId(message.id);
    setError('');
    try {
      await deleteSentChatMessage({
        chatId: activeThread.id,
        messageId: message.id,
        senderUid: currentUser.uid,
        recipientUid: peerUid,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete this message.');
    } finally {
      setDeletingMessageId(null);
    }
  };

  const handleSendSnap = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !activeThread || !peerUid || !peerIsFriend || isBlockedChat) return;

    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
      setError('Choose a photo or video to send as a snap.');
      return;
    }

    setUploadingSnap(true);
    setError('');
    try {
      const path = `chats/${activeThread.id}/${currentUser.uid}/snaps/${Date.now()}_${sanitizeFileName(file.name)}`;
      const mediaUrl = await uploadMediaFile(path, file);
      await sendChatSnap({
        chatId: activeThread.id,
        senderUid: currentUser.uid,
        recipientUid: peerUid,
        mediaUrl,
        mediaType: file.type.startsWith('video/') ? 'video' : 'image',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send this snap.');
    } finally {
      setUploadingSnap(false);
    }
  };

  const handleOpenSnap = async (snap: ChatSnap) => {
    if (!activeChatId) return;
    try {
      const media = await openChatSnap(activeChatId, snap.id, currentUser.uid);
      setViewingSnap(media);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'This snap is no longer available.');
    }
  };

  const handleStartChatWith = async (user: UserProfile) => {
    try {
      const thread = await getOrCreateChatThread(currentUser, user);
      setShowNewChat(false);
      setActiveChatId(thread.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open conversation.');
    }
  };

  const filteredThreads = threads.filter((t) => {
    const otherId = t.participantIds.find((id) => id !== currentUser.uid) || '';
    const summary = t.participants?.[otherId];
    if (!chatFilter.trim()) return true;
    const q = chatFilter.toLowerCase();
    return (
      summary?.username.toLowerCase().includes(q) ||
      summary?.displayName.toLowerCase().includes(q)
    );
  });

  const peerSummary = activeThread ? activeThread.participants?.[peerUid] : null;
  const peerTyping = Boolean(activeThread?.typing?.[peerUid]);

  return (
    <div className="mx-auto max-w-5xl h-full lg:h-[calc(100dvh-32px)] lg:my-4 bg-white dark:bg-[#10172B] lg:rounded-3xl lg:border border-slate-200 dark:border-white/10 overflow-hidden grid grid-cols-1 grid-rows-[minmax(0,1fr)] lg:grid-cols-12 min-h-0">
      {/* Left Conversation List */}
      <aside
        className={`lg:col-span-4 border-r border-slate-200 dark:border-white/10 flex flex-col h-full min-h-0 overflow-hidden ${
          activeChatId ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="p-4 shrink-0 border-b border-slate-200 dark:border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <h1 className="font-display text-lg font-bold">Messages</h1>
            <button
              type="button"
              onClick={() => setShowNewChat(true)}
              aria-label="New message"
              className="min-h-[40px] px-3 rounded-xl brand-gradient text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              <MessageSquarePlus className="h-4 w-4" />
              <span>New</span>
            </button>
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={chatFilter}
              onChange={(e) => setChatFilter(e.target.value)}
              placeholder="Filter conversations..."
              className="w-full min-h-[40px] rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 pl-9 pr-3 text-xs outline-none focus:border-violet-500"
            />
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 dark:divide-white/5">
          {loadingThreads ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-violet-500" />
            </div>
          ) : filteredThreads.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                No conversations yet
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Tap &ldquo;New&rdquo; to start a real-time private chat.
              </p>
            </div>
          ) : (
            filteredThreads.map((thread) => {
              const otherId = thread.participantIds.find((id) => id !== currentUser.uid) || '';
              const other = thread.participants?.[otherId];
              const unread = thread.unreadCounts?.[currentUser.uid] || 0;
              const isSelected = thread.id === activeChatId;

              return (
                <div
                  key={thread.id}
                  className={`w-full flex items-center gap-2 px-4 py-3 transition-colors ${
                    isSelected
                      ? 'bg-violet-500/10'
                      : 'hover:bg-slate-50 dark:hover:bg-white/5'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveChatId(thread.id)}
                    className="flex-1 min-w-0 flex items-center gap-3 text-left"
                  >
                    <Avatar
                      src={other?.avatarUrl}
                      name={other?.displayName || other?.username || 'User'}
                      size="md"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold truncate">
                          {other?.displayName || `@${other?.username}`}
                        </p>
                        <span className="text-[11px] font-mono-nums text-slate-400 shrink-0">
                          {formatRelativeTime(thread.lastMessageAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {thread.typing?.[otherId]
                            ? 'Typing...'
                            : thread.lastMessageText || 'Start chatting'}
                        </p>
                        {unread > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full brand-gradient text-[10px] font-mono-nums font-bold text-white flex items-center justify-center shrink-0">
                            {unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  {otherId && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onStartCall(
                            {
                              uid: otherId,
                              username: other?.username || 'member',
                              displayName: other?.displayName || other?.username || 'Member',
                              avatarUrl: other?.avatarUrl || '',
                            },
                            'audio',
                          )
                        }
                        aria-label={`Audio call ${other?.displayName || other?.username || 'user'}`}
                        title="Audio call"
                        className="h-9 w-9 rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 flex items-center justify-center transition-colors"
                      >
                        <Phone className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onStartCall(
                            {
                              uid: otherId,
                              username: other?.username || 'member',
                              displayName: other?.displayName || other?.username || 'Member',
                              avatarUrl: other?.avatarUrl || '',
                            },
                            'video',
                          )
                        }
                        aria-label={`Video call ${other?.displayName || other?.username || 'user'}`}
                        title="Video call"
                        className="h-9 w-9 rounded-xl bg-violet-500/12 text-violet-600 dark:text-violet-400 hover:bg-violet-500/25 flex items-center justify-center transition-colors"
                      >
                        <Video className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Active Chat */}
      <section
        className={`lg:col-span-8 flex flex-col h-full min-h-0 overflow-hidden ${
          activeChatId ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {!activeThread ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <MessageSquarePlus className="h-10 w-10 text-violet-500 mb-3" />
            <h2 className="font-display text-lg font-bold">JivanSathi Direct</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-xs">
              Select a conversation to chat, share media, or start a free audio or video call.
            </p>
          </div>
        ) : (
          <>
            {/* Pinned Chat Header: Back + User + Audio & Video Call */}
            <div className="shrink-0 z-20 flex items-center justify-between gap-2 px-3 sm:px-4 py-2.5 bg-white dark:bg-[#10172B] border-b border-slate-200 dark:border-white/10">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setActiveChatId(null)}
                  aria-label="Back to conversations"
                  className="min-h-[40px] px-2 flex items-center justify-center gap-1 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 shrink-0 lg:hidden"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span className="text-xs font-semibold">Back</span>
                </button>
                <Avatar
                  src={peerProfile?.avatarUrl || peerSummary?.avatarUrl}
                  name={peerProfile?.displayName || peerSummary?.displayName || 'User'}
                  size="sm"
                  isOnline={Boolean(peerProfile?.isOnline)}
                  onClick={() => peerUid && onOpenProfile(peerUid)}
                />
                <button
                  type="button"
                  onClick={() => peerUid && onOpenProfile(peerUid)}
                  className="min-w-0 text-left flex-1"
                >
                  <p className="text-sm font-bold truncate">
                    {peerProfile?.displayName || peerSummary?.displayName}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {peerTyping
                      ? 'Typing...'
                      : peerProfile?.isOnline
                        ? 'Active now'
                        : peerProfile?.lastSeen
                          ? `Last seen ${formatRelativeTime(peerProfile.lastSeen)}`
                          : `@${peerSummary?.username}`}
                  </p>
                </button>
              </div>

              {!isBlockedChat && peerUid && (
                <div className="flex items-center gap-1.5 shrink-0">
                  {peerIsFriend && (
                    <>
                      <label
                        title="Send a one-view snap"
                        aria-label="Send a one-view snap"
                        className="h-9 w-9 rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-400 hover:bg-sky-500/25 flex items-center justify-center cursor-pointer"
                      >
                        {uploadingSnap ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Camera className="h-4 w-4" />
                        )}
                        <input
                          type="file"
                          accept="image/*,video/*"
                          capture="environment"
                          disabled={uploadingSnap}
                          onChange={handleSendSnap}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowDailyPrompt((visible) => !visible)}
                        aria-label="Toggle Daily Mutual Prompt"
                        aria-expanded={showDailyPrompt}
                        title="Daily Mutual Prompt"
                        className={`h-9 w-9 rounded-xl flex items-center justify-center transition-colors ${
                          showDailyPrompt
                            ? 'bg-violet-500/20 text-violet-600 dark:text-violet-300'
                            : 'bg-violet-500/12 text-violet-600 dark:text-violet-400 hover:bg-violet-500/25'
                        }`}
                      >
                        <Sparkles className="h-4 w-4" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onStartCall(
                        {
                          uid: peerUid,
                          username: peerProfile?.username || peerSummary?.username || 'member',
                          displayName: peerProfile?.displayName || peerSummary?.displayName || 'Member',
                          avatarUrl: peerProfile?.avatarUrl || peerSummary?.avatarUrl || '',
                        },
                        'audio',
                      )
                    }
                    aria-label="Start audio call"
                    className="min-h-[38px] px-2.5 sm:px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Phone className="h-4 w-4" />
                    <span className="hidden sm:inline">Audio</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onStartCall(
                        {
                          uid: peerUid,
                          username: peerProfile?.username || peerSummary?.username || 'member',
                          displayName: peerProfile?.displayName || peerSummary?.displayName || 'Member',
                          avatarUrl: peerProfile?.avatarUrl || peerSummary?.avatarUrl || '',
                        },
                        'video',
                      )
                    }
                    aria-label="Start video call"
                    className="min-h-[38px] px-2.5 sm:px-3 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/30 text-violet-700 dark:text-violet-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Video className="h-4 w-4" />
                    <span className="hidden sm:inline">Video</span>
                  </button>
                </div>
              )}
            </div>

            {error && (
              <div className="shrink-0 px-4 py-2 bg-rose-500/10 text-xs text-rose-500">{error}</div>
            )}

            {showDailyPrompt && peerIsFriend && !isBlockedChat && (
              <DailyPromptPanel
                chatId={activeThread.id}
                currentUid={currentUser.uid}
                currentName={currentUser.displayName || currentUser.username}
                peerUid={peerUid}
                peerName={peerProfile?.displayName || peerSummary?.displayName || 'Your friend'}
              />
            )}
            {peerIsFriend && !isBlockedChat && <SathiSyncPanel chatId={activeThread.id} uid={currentUser.uid} peerUid={peerUid} peerName={peerProfile?.displayName || peerSummary?.displayName || 'your friend'} />}

            {peerIsFriend && !isBlockedChat && (
              <div className="shrink-0 border-b border-slate-200 px-3 py-2 dark:border-white/10">
                <div className="flex items-center gap-2 overflow-x-auto">
                  {snaps.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Send a one-view Snap to a friend.
                    </p>
                  ) : (
                    snaps.map((snap) => (
                      <div
                        key={snap.id}
                        className="flex shrink-0 items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 dark:bg-white/5"
                      >
                        {snap.senderId === currentUser.uid ? (
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {snap.openedAt
                              ? 'Snap opened'
                              : snap.deliveredAt
                                ? 'Snap delivered · waiting to open'
                                : 'Snap sent'}
                          </span>
                        ) : snap.openedAt ? (
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            Snap opened
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleOpenSnap(snap)}
                            className="text-xs font-semibold text-violet-600 dark:text-violet-300"
                          >
                            View {snap.mediaType === 'video' ? 'video' : 'photo'} snap
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
                <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
                  Snaps disappear in the app after opening or 24 hours. Free uploads may remain on
                  the media host if someone saved the direct link; don’t send sensitive media.
                </p>
              </div>
            )}

            {/* Message stream (scrolls strictly inside this container) */}
            <div
              ref={messagesScrollRef}
              className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 bg-slate-50/70 dark:bg-[#080C18]/50"
            >
              {messages.map((m) => {
                const isMine = m.senderId === currentUser.uid;
                const seenByPeer = m.readBy.includes(peerUid);
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[78%] sm:max-w-[65%] rounded-2xl px-3.5 py-2.5 text-sm space-y-2 ${
                        isMine
                          ? 'brand-gradient text-white rounded-br-sm'
                          : 'bg-white dark:bg-[#18213B] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-white/10 rounded-bl-sm'
                      }`}
                    >
                      {m.storyReply && (
                        <div className="rounded-lg bg-black/10 dark:bg-white/10 px-2.5 py-2 text-xs">
                          <p className="font-semibold">Story reply</p>
                          {m.storyReply.caption && (
                            <p className="mt-0.5 opacity-80 line-clamp-2">
                              {m.storyReply.caption}
                            </p>
                          )}
                        </div>
                      )}
                      {m.mediaUrl && m.mediaType === 'image' && (
                        <img
                          src={m.mediaUrl}
                          alt="Chat attachment"
                          referrerPolicy="no-referrer"
                          className="rounded-xl max-h-64 w-full object-cover"
                        />
                      )}
                      {m.mediaUrl && m.mediaType === 'video' && (
                        <video
                          src={m.mediaUrl}
                          controls
                          playsInline
                          className="rounded-xl max-h-64 w-full bg-black"
                        />
                      )}
                      {m.text && <p className="leading-relaxed break-words">{m.text}</p>}
                    </div>
                    <div className="mt-1 flex items-center gap-1 text-[10px] font-mono-nums text-slate-400 px-1">
                      <span>{formatClockTime(m.createdAt)}</span>
                      {isMine && (
                        <span>
                          {seenByPeer ? (
                            <CheckCheck className="inline h-3 w-3 text-sky-400" />
                          ) : (
                            <Check className="inline h-3 w-3" />
                          )}
                        </span>
                      )}
                      <details className="relative ml-1">
                        <summary aria-label="Message options" className="list-none min-h-[36px] min-w-[36px] rounded-lg inline-flex items-center justify-center cursor-pointer hover:bg-slate-200/60 dark:hover:bg-white/10">
                          <MoreVertical className="h-4 w-4" />
                        </summary>
                        <div className="absolute bottom-full right-0 z-20 mb-1 min-w-44 rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-white/10 dark:bg-[#18213B]">
                          <button type="button" onClick={() => handleDeleteForMe(m)} className="w-full rounded-lg px-3 py-2 text-left text-xs font-medium hover:bg-slate-100 dark:hover:bg-white/10">Delete for me</button>
                          {isMine && <button type="button" onClick={() => handleDeleteForEveryone(m)} className="w-full rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10">Delete for everyone</button>}
                        </div>
                      </details>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Composer or Blocked lock */}
            {isBlockedChat ? (
              <div className="shrink-0 p-4 border-t border-slate-200 dark:border-white/10 flex items-center justify-center gap-2 text-xs font-medium text-rose-500">
                <ShieldBan className="h-4 w-4" />
                <span>Messaging is disabled because one of you has blocked the other.</span>
              </div>
            ) : (
              <div className="shrink-0 border-t border-slate-200 dark:border-white/10">
                {showUrlBar && (
                  <div className="flex items-center gap-2 px-3 pt-2.5">
                    <input
                      type="url"
                      value={mediaUrlInput}
                      onChange={(e) => setMediaUrlInput(e.target.value)}
                      placeholder="Paste https:// image or video URL..."
                      className="flex-1 min-h-[38px] rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 px-3 text-xs outline-none focus:border-violet-500"
                    />
                    <button
                      type="button"
                      disabled={!mediaUrlInput.trim() || sending}
                      onClick={handleSendMediaUrl}
                      className="min-h-[38px] px-3 rounded-xl brand-gradient text-xs font-semibold text-white disabled:opacity-40"
                    >
                      Send URL
                    </button>
                  </div>
                )}
                <form onSubmit={handleSend} className="flex items-center gap-2 px-3 py-3">
                  <label className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-[#0B1020] text-slate-600 dark:text-slate-300 cursor-pointer hover:text-violet-500 shrink-0">
                    {uploadingMedia ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ImagePlus className="h-4 w-4" />
                    )}
                    <input
                      type="file"
                      accept="image/*,video/*"
                      disabled={uploadingMedia}
                      onChange={handleAttachment}
                      className="hidden"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => setShowUrlBar((v) => !v)}
                    aria-label="Attach media URL"
                    className={`min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl shrink-0 transition-colors ${
                      showUrlBar
                        ? 'bg-violet-500/15 text-violet-500'
                        : 'bg-slate-100 dark:bg-[#0B1020] text-slate-600 dark:text-slate-300 hover:text-violet-500'
                    }`}
                  >
                    <LinkIcon className="h-4 w-4" />
                  </button>

                  <input
                    type="text"
                    maxLength={LIMITS.MESSAGE_MAX}
                    value={text}
                    onChange={(e) => handleTypingChange(e.target.value)}
                    placeholder="Write a message..."
                    className="flex-1 min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 px-3.5 text-sm outline-none focus:border-violet-500"
                  />

                  <button
                    type="submit"
                    disabled={!text.trim() || sending}
                    aria-label="Send message"
                    className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl brand-gradient text-white disabled:opacity-40 shrink-0"
                  >
                    {sending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                  </button>
                </form>
              </div>
            )}
          </>
        )}
      </section>

      {viewingSnap && (
        <div className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-black p-4">
          <button
            type="button"
            onClick={() => setViewingSnap(null)}
            aria-label="Close snap"
            className="absolute right-4 top-4 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white"
          >
            <X className="h-5 w-5" />
          </button>
          {viewingSnap.mediaType === 'video' ? (
            <video
              src={viewingSnap.mediaUrl}
              autoPlay
              controls
              playsInline
              onEnded={() => setViewingSnap(null)}
              className="max-h-full max-w-full rounded-xl"
            />
          ) : (
            <img
              src={viewingSnap.mediaUrl}
              alt="One-view snap"
              referrerPolicy="no-referrer"
              className="max-h-full max-w-full rounded-xl object-contain"
            />
          )}
          <p className="mt-3 text-xs text-white/70">This snap can only be opened once in the app.</p>
        </div>
      )}

      {/* New Chat Modal */}
      {showNewChat && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4">
          <div className="w-full sm:max-w-md max-h-[80vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
              <h3 className="font-display text-base font-bold">New Message</h3>
              <button
                type="button"
                onClick={() => setShowNewChat(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500"
                aria-label="Close new message dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-4 border-b border-slate-200 dark:border-white/10">
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search by @username..."
                className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 px-3.5 text-sm outline-none focus:border-violet-500"
              />
            </div>
            <div className="flex-1 overflow-y-auto p-2 divide-y divide-slate-100 dark:divide-white/5">
              {foundUsers.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">No users found.</p>
              ) : (
                foundUsers.map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => handleStartChatWith(u)}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-white/5 text-left"
                  >
                    <Avatar src={u.avatarUrl} name={u.displayName} size="sm" isOnline={u.isOnline} />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{u.displayName}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        @{u.username}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
