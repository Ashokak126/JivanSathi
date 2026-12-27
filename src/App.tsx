import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  ArrowLeft,
  Bell,
  Film,
  Home,
  Loader2,
  MessageSquare,
  Moon,
  PlusSquare,
  RefreshCw,
  Search,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { auth, testConnection } from './services/firebase';
import { getUserProfile, logoutUser, setPresence } from './services/authService';
import { subscribeToChatThreads } from './services/chatService';
import { subscribeToIncomingCalls } from './services/callService';
import { searchUsersByUsername } from './services/feedService';
import {
  getNotificationPreference,
  setNotificationPreference,
  showBrowserNotification,
  subscribeToUserNotifications,
} from './services/notificationService';
import { AppNotification, AppView, CallSession, CallType, MainTab, UserProfile } from './types/models';
import { useTheme } from './hooks/useTheme';
import { Avatar } from './components/Avatar';
import { CallOverlay, OutgoingCallTarget } from './components/CallOverlay';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { AuthPage } from './pages/AuthPage';
import { HomePage } from './pages/HomePage';
import { SearchPage } from './pages/SearchPage';
import { CreatePage } from './pages/CreatePage';
import { ReelsPage } from './pages/ReelsPage';
import { ProfilePage } from './pages/ProfilePage';
import { MessagesPage } from './pages/MessagesPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { registerSW } from 'virtual:pwa-register';

function showMessageBrowserNotification(
  notification: AppNotification,
  openChat: (chatId?: string) => void,
): void {
  if (!notification.targetId) return;
  showBrowserNotification(
    'New message',
    `@${notification.actorUsername} sent you a message.`,
    `message-${notification.id}`,
    () => {
      window.focus();
      openChat(notification.targetId);
    },
  );
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [view, setView] = useState<AppView>({ type: 'tab', tab: 'home' });
  const [viewHistory, setViewHistory] = useState<AppView[]>([]);
  const [createMode, setCreateMode] = useState<'post' | 'reel' | 'story'>('post');
  const [searchSeedQuery, setSearchSeedQuery] = useState('');
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [notificationSettingsReady, setNotificationSettingsReady] = useState(false);
  const [notificationSettingsError, setNotificationSettingsError] = useState('');
  const [suggestedUsers, setSuggestedUsers] = useState<UserProfile[]>([]);
  const [registeringBusy, setRegisteringBusy] = useState(false);
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);
  const [pwaUpdateAvailable, setPwaUpdateAvailable] = useState(false);
  const [updatingPwa, setUpdatingPwa] = useState(false);
  const updatePwaRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const [incomingCall, setIncomingCall] = useState<CallSession | null>(null);
  const [acceptedCall, setAcceptedCall] = useState<CallSession | null>(null);
  const [outgoingCall, setOutgoingCall] = useState<OutgoingCallTarget | null>(null);
  const outgoingCallRef = useRef<OutgoingCallTarget | null>(null);
  outgoingCallRef.current = outgoingCall;
  const acceptedCallRef = useRef<CallSession | null>(null);
  acceptedCallRef.current = acceptedCall;
  const notificationSettingsRef = useRef({ enabled: true, ready: false });
  const pendingMessageNotificationsRef = useRef<AppNotification[]>([]);
  notificationSettingsRef.current = {
    enabled: notificationsEnabled,
    ready: notificationSettingsReady,
  };
  const notifiedCallIdsRef = useRef(new Set<string>());
  const openChatRef = useRef<(chatId?: string) => void>(() => {});

  useEffect(() => {
    testConnection();
  }, []);

  useEffect(() => {
    let registration: ServiceWorkerRegistration | undefined;
    const checkForUpdate = () => {
      if (navigator.onLine) void registration?.update().catch(() => {});
    };
    updatePwaRef.current = registerSW({
      immediate: true,
      onNeedRefresh: () => setPwaUpdateAvailable(true),
      onRegisteredSW: (_swUrl, serviceWorkerRegistration) => {
        if (!serviceWorkerRegistration) return;
        registration = serviceWorkerRegistration;
        // Recheck on reconnect; browsers also perform their normal periodic checks.
        window.addEventListener('online', checkForUpdate);
      },
    });
    return () => {
      window.removeEventListener('online', checkForUpdate);
      updatePwaRef.current = null;
    };
  }, []);

  const loadSignedInProfile = async (user: User) => {
    setProfileLoadError(null);
    try {
      const prof = await getUserProfile(user.uid);
      setProfile(prof);
      if (prof) {
        setPresence(prof.uid, true);
      }
    } catch (err) {
      console.error('Failed to load user profile:', err);
      setProfile(null);
      setProfileLoadError('Could not connect to the database to load your profile. Please retry.');
    } finally {
      setAuthReady(true);
    }
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setProfileLoadError(null);
        setViewHistory([]);
        setAuthReady(true);
        return;
      }
      await loadSignedInProfile(user);
    });
    return unsub;
  }, []);

  useEffect(() => {
    pendingMessageNotificationsRef.current = [];
    if (!authReady || !profile?.uid) {
      setNotificationsEnabled(true);
      setNotificationSettingsReady(false);
      setNotificationSettingsError('');
      return;
    }

    let cancelled = false;
    setNotificationSettingsReady(false);
    setNotificationSettingsError('');
    getNotificationPreference(profile.uid)
      .then((enabled) => {
        if (!cancelled) setNotificationsEnabled(enabled);
      })
      .catch((error) => {
        console.error('Failed to load notification preferences:', error);
        if (!cancelled) {
          setNotificationsEnabled(false);
          setNotificationSettingsError('Could not load notification settings. Alerts are paused until you retry.');
        }
      })
      .finally(() => {
        if (!cancelled) setNotificationSettingsReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, profile?.uid]);

  useEffect(() => {
    if (!notificationSettingsReady) return;
    const pending = pendingMessageNotificationsRef.current.splice(0);
    if (notificationsEnabled) {
      pending.forEach((notification) =>
        showMessageBrowserNotification(notification, openChatRef.current),
      );
    }
  }, [notificationSettingsReady, notificationsEnabled]);

  // Keep presence accurate on tab visibility changes
  useEffect(() => {
    if (!profile?.uid) return;
    const handleVisibility = () => {
      setPresence(profile.uid, document.visibilityState === 'visible');
    };
    const handleUnload = () => {
      setPresence(profile.uid, false);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, [profile?.uid]);

  // Subscribe to unread chats and notifications, and fetch right-rail accounts
  useEffect(() => {
    if (!authReady || !profile?.uid) return;

    const unsubChats = subscribeToChatThreads(
      profile.uid,
      (threads) => {
        const total = threads.reduce((sum, t) => sum + (t.unreadCounts?.[profile.uid] || 0), 0);
        setUnreadMessages(total);
      },
      () => {},
    );

    const unsubNotifications = subscribeToUserNotifications(
      profile.uid,
      (notifications, newMessages) => {
        setUnreadNotifications(notifications.filter((notification) => !notification.isRead).length);
        const preferences = notificationSettingsRef.current;
        if (!preferences.ready) {
          pendingMessageNotificationsRef.current = [
            ...pendingMessageNotificationsRef.current,
            ...newMessages,
          ].slice(-50);
          return;
        }
        if (preferences.enabled) {
          newMessages.forEach((notification) =>
            showMessageBrowserNotification(notification, openChatRef.current),
          );
        }
      },
      (error) => console.error('Notification listener error:', error),
    );

    searchUsersByUsername('')
      .then((list) => setSuggestedUsers(list.filter((u) => u.uid !== profile.uid).slice(0, 5)))
      .catch(() => {});

    return () => {
      unsubChats();
      unsubNotifications();
    };
  }, [authReady, profile?.uid]);

  // Listen globally for incoming WebRTC calls (zero extra reads on call state changes)
  useEffect(() => {
    if (!authReady || !profile?.uid) return;
    return subscribeToIncomingCalls(profile.uid, (calls) => {
      if (calls.length === 0) notifiedCallIdsRef.current.clear();
      if (outgoingCallRef.current || acceptedCallRef.current) {
        setIncomingCall(null);
        return;
      }
      const nextCall = calls[0];
      setIncomingCall((prev) => {
        if (calls.length === 0) return null;
        if (prev && calls.some((c) => c.id === prev.id)) return prev;
        return nextCall;
      });
    });
  }, [authReady, profile?.uid]);

  useEffect(() => {
    const call = incomingCall;
    const preferences = notificationSettingsRef.current;
    if (
      !call ||
      document.visibilityState === 'visible' ||
      !preferences.ready ||
      !preferences.enabled ||
      notifiedCallIdsRef.current.has(call.id)
    ) {
      return;
    }

    notifiedCallIdsRef.current.add(call.id);
    showBrowserNotification(
      `Incoming ${call.type === 'video' ? 'video' : 'audio'} call`,
      `${call.callerDisplayName} is calling you.`,
      `call-${call.id}`,
      () => window.focus(),
      true,
    );
  }, [incomingCall, notificationSettingsReady, notificationsEnabled]);

  const startCall = (
    target: { uid: string; username: string; displayName: string; avatarUrl: string },
    type: CallType,
  ) => {
    setIncomingCall(null);
    setAcceptedCall(null);
    setOutgoingCall({ ...target, type });
  };

  const refreshSelfProfile = async () => {
    if (!firebaseUser) return;
    const fresh = await getUserProfile(firebaseUser.uid);
    if (fresh) setProfile(fresh);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[#F8F7FC] dark:bg-[#080C18] text-slate-900 dark:text-white">
        <img src="/icon.svg" alt="JivanSathi" className="h-12 w-12 rounded-2xl shadow-lg" />
        <Loader2 className="h-6 w-6 animate-spin text-violet-500" />
      </div>
    );
  }

  if (firebaseUser && profileLoadError && !profile) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center p-6 bg-[#F8F7FC] dark:bg-[#080C18] text-slate-900 dark:text-slate-100">
        <div className="max-w-sm w-full rounded-3xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 p-6 text-center space-y-4 shadow-xl">
          <img src="/icon.svg" alt="JivanSathi" className="mx-auto h-11 w-11 rounded-2xl shadow-md" />
          <div>
            <h1 className="font-display text-lg font-bold">Connection issue</h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{profileLoadError}</p>
          </div>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => {
                setAuthReady(false);
                loadSignedInProfile(firebaseUser);
              }}
              className="flex-1 min-h-[42px] rounded-xl brand-gradient text-xs font-semibold text-white"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => logoutUser()}
              className="flex-1 min-h-[42px] rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-xs font-semibold"
            >
              Sign out
            </button>
          </div>
        </div>
        <OfflineIndicator />
      </div>
    );
  }

  if (!firebaseUser || !profile) {
    return (
      <>
        <AuthPage
          pendingGoogleUser={firebaseUser && !profile && !registeringBusy ? firebaseUser : null}
          onAuthComplete={(created) => {
            setProfileLoadError(null);
            setProfile(created);
            setViewHistory([]);
            setView({ type: 'tab', tab: 'home' });
          }}
          onCancelPendingGoogle={() => logoutUser()}
          onRegistrationBusy={setRegisteringBusy}
        />
        <OfflineIndicator />
      </>
    );
  }

  const goTab = (tab: MainTab) => {
    if (tab === 'create') setCreateMode('post');
    if (tab === 'search') setSearchSeedQuery('');
    setViewHistory([]);
    setView({ type: 'tab', tab });
  };

  const openProfile = (uid: string) => {
    if (uid === profile.uid) {
      goTab('profile');
    } else {
      setViewHistory((history) => [...history, view]);
      setView({ type: 'profile', uid });
    }
  };

  const openChat = (chatId?: string) => {
    if (view.type === 'messages' && !chatId) return;
    window.scrollTo(0, 0);
    setViewHistory((history) => [...history, view]);
    setView({ type: 'messages', chatId });
  };
  openChatRef.current = openChat;

  const saveNotificationPreference = async (enabled: boolean) => {
    if (!profile?.uid) return;
    await setNotificationPreference(profile.uid, enabled);
    setNotificationsEnabled(enabled);
    setNotificationSettingsError('');
    setNotificationSettingsReady(true);
  };

  const openNotifications = () => {
    setUnreadNotifications(0);
    if (view.type === 'notifications') return;
    setViewHistory((history) => [...history, view]);
    setView({ type: 'notifications' });
  };

  const goBack = () => {
    const previousView = viewHistory[viewHistory.length - 1];
    setView(previousView || { type: 'tab', tab: 'home' });
    setViewHistory((history) => history.slice(0, -1));
  };

  const activeTab: MainTab | null = view.type === 'tab' ? view.tab : null;

  const navTabs: Array<{ id: MainTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'search', label: 'Search', icon: Search },
    { id: 'create', label: 'Create', icon: PlusSquare },
    { id: 'reels', label: 'Reels', icon: Film },
    { id: 'profile', label: 'Profile', icon: UserIcon },
  ];

  const showRightRail = view.type !== 'messages' && activeTab !== 'reels';

  const isMessagesView = view.type === 'messages';
  const mobileViewTitle =
    view.type === 'profile'
      ? 'Profile'
      : view.type === 'messages'
        ? 'Messages'
        : view.type === 'notifications'
          ? 'Activity'
          : '';

  return (
    <div
      className={`bg-[#F8F7FC] dark:bg-[#080C18] text-slate-900 dark:text-slate-100 ${
        isMessagesView ? 'h-[100dvh] overflow-hidden flex flex-col lg:block' : 'min-h-screen'
      }`}
    >
      {pwaUpdateAvailable && (
        <div className="fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] lg:bottom-4 lg:left-auto lg:right-4 z-[80] flex max-w-md items-center gap-3 rounded-2xl border border-violet-300/40 bg-white p-3 shadow-2xl dark:bg-[#151d34]">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold">New update available</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">Refresh to load the latest JivanSathi.</p>
          </div>
          <button
            type="button"
            disabled={updatingPwa}
            onClick={async () => {
              if (!updatePwaRef.current || updatingPwa) return;
              setUpdatingPwa(true);
              try {
                await updatePwaRef.current(true);
              } finally {
                setUpdatingPwa(false);
              }
            }}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-xl brand-gradient px-3 text-xs font-semibold text-white disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${updatingPwa ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      )}
      {/* Mobile Top Bar (< lg) */}
      <header className="lg:hidden sticky top-0 z-30 h-[52px] shrink-0 px-4 flex items-center justify-between bg-[#F8F7FC]/90 dark:bg-[#080C18]/90 backdrop-blur-md border-b border-slate-200 dark:border-white/10 pt-safe">
        {view.type === 'tab' ? (
          <button
            type="button"
            onClick={() => goTab('home')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <img src="/icon.svg" alt="" className="h-7 w-7 rounded-lg" />
            <span className="font-display text-lg font-extrabold tracking-tight">JivanSathi</span>
          </button>
        ) : (
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={goBack}
              aria-label={`Back from ${mobileViewTitle}`}
              className="min-h-[44px] shrink-0 inline-flex items-center gap-1 rounded-xl px-2 text-sm font-semibold text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-white/10"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back</span>
            </button>
            <span className="truncate font-display text-sm font-bold">{mobileViewTitle}</span>
          </div>
        )}

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={openNotifications}
            aria-label="Notifications"
            className="relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-200/60 dark:hover:bg-white/10"
          >
            <Bell className="h-5 w-5" />
            {unreadNotifications > 0 && (
              <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-rose-500" />
            )}
          </button>

          <button
            type="button"
            onClick={() => openChat()}
            aria-label="Messages"
            className="relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-200/60 dark:hover:bg-white/10"
          >
            <MessageSquare className="h-5 w-5" />
            {unreadMessages > 0 && (
              <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full brand-gradient text-[10px] font-mono-nums font-bold text-white flex items-center justify-center">
                {unreadMessages}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Desktop + Mobile Content Layout */}
      <div
        className={`mx-auto max-w-7xl w-full flex ${
          isMessagesView ? 'flex-1 min-h-0 overflow-hidden lg:h-[100dvh]' : ''
        }`}
      >
        {/* Desktop Left Navigation Rail */}
        <aside className="hidden lg:flex flex-col justify-between w-64 shrink-0 sticky top-0 h-screen p-5 border-r border-slate-200 dark:border-white/10">
          <div className="space-y-6">
            <button
              type="button"
              onClick={() => goTab('home')}
              className="flex items-center gap-3 px-2 whitespace-nowrap shrink-0"
            >
              <img src="/icon.svg" alt="" className="h-9 w-9 rounded-xl shadow-md" />
              <span className="font-display text-xl font-extrabold tracking-tight">JivanSathi</span>
            </button>

            <nav aria-label="Main navigation" className="space-y-1">
              {navTabs.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => goTab(item.id)}
                    className={`w-full min-h-[46px] px-3.5 rounded-2xl flex items-center gap-3.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'brand-gradient text-white shadow-md shadow-violet-600/20'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/5'
                    }`}
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => openChat()}
                className={`w-full min-h-[46px] px-3.5 rounded-2xl flex items-center justify-between text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  view.type === 'messages'
                    ? 'brand-gradient text-white shadow-md shadow-violet-600/20'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/5'
                }`}
              >
                <span className="flex items-center gap-3.5">
                  <MessageSquare className="h-5 w-5 shrink-0" />
                  <span>Messages</span>
                </span>
                {unreadMessages > 0 && (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-[11px] font-mono-nums text-white flex items-center justify-center">
                    {unreadMessages}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={openNotifications}
                className={`w-full min-h-[46px] px-3.5 rounded-2xl flex items-center justify-between text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  view.type === 'notifications'
                    ? 'brand-gradient text-white shadow-md shadow-violet-600/20'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/5'
                }`}
              >
                <span className="flex items-center gap-3.5">
                  <Bell className="h-5 w-5 shrink-0" />
                  <span>Notifications</span>
                </span>
                {unreadNotifications > 0 && (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-[11px] font-mono-nums text-white flex items-center justify-center">
                    {unreadNotifications}
                  </span>
                )}
              </button>
            </nav>
          </div>

          <div className="space-y-3">
            <PWAInstallButton />

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-white/10">
              <button
                type="button"
                onClick={() => goTab('profile')}
                className="flex items-center gap-2.5 min-w-0 text-left flex-1"
              >
                <Avatar src={profile.avatarUrl} name={profile.displayName} size="sm" isOnline />
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">{profile.displayName}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    @{profile.username}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Toggle theme"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl hover:bg-slate-200/60 dark:hover:bg-white/10 text-slate-500 dark:text-slate-300"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </aside>

        {/* Center Main Workspace */}
        <main className={`flex-1 min-w-0 ${isMessagesView ? 'min-h-0 h-full overflow-hidden' : ''}`}>
          {view.type === 'tab' && view.tab === 'home' && (
            <HomePage
              currentUser={profile}
              onOpenProfile={openProfile}
              onGoCreateStory={() => {
                setCreateMode('story');
                setViewHistory([]);
                setView({ type: 'tab', tab: 'create' });
              }}
              onGoDiscover={() => goTab('search')}
              onSearchHashtag={(tag) => {
                setSearchSeedQuery(tag);
                setViewHistory([]);
                setView({ type: 'tab', tab: 'search' });
              }}
              onOpenChat={openChat}
              onRefreshSelf={refreshSelfProfile}
            />
          )}

          {view.type === 'tab' && view.tab === 'search' && (
            <SearchPage
              currentUser={profile}
              initialQuery={searchSeedQuery}
              onOpenProfile={openProfile}
              onRefreshSelf={refreshSelfProfile}
            />
          )}

          {view.type === 'tab' && view.tab === 'create' && (
            <CreatePage
              currentUser={profile}
              initialMode={createMode}
              onPublished={async (publishedMode) => {
                await refreshSelfProfile();
                if (publishedMode === 'reel') goTab('reels');
                else goTab('home');
              }}
            />
          )}

          {view.type === 'tab' && view.tab === 'reels' && (
            <ReelsPage
              currentUser={profile}
              onOpenProfile={openProfile}
              onGoCreateReel={() => {
                setCreateMode('reel');
                setViewHistory([]);
                setView({ type: 'tab', tab: 'create' });
              }}
            />
          )}

          {view.type === 'tab' && view.tab === 'profile' && (
            <ProfilePage
              targetUid={profile.uid}
              currentUser={profile}
              userEmail={firebaseUser.email || ''}
              theme={theme}
              onToggleTheme={toggleTheme}
              onRefreshSelf={refreshSelfProfile}
              onOpenProfile={openProfile}
              onOpenChat={(chatId) => openChat(chatId)}
              onStartCall={startCall}
            />
          )}

          {view.type === 'profile' && (
            <ProfilePage
              targetUid={view.uid}
              currentUser={profile}
              userEmail={firebaseUser.email || ''}
              theme={theme}
              onToggleTheme={toggleTheme}
              onRefreshSelf={refreshSelfProfile}
              onOpenProfile={openProfile}
              onOpenChat={(chatId) => openChat(chatId)}
              onStartCall={startCall}
            />
          )}

          {view.type === 'messages' && (
            <MessagesPage
              currentUser={profile}
              initialChatId={view.chatId}
              onOpenProfile={openProfile}
              onStartCall={startCall}
            />
          )}

          {view.type === 'notifications' && (
            <NotificationsPage
              currentUser={profile}
              onOpenProfile={openProfile}
              onOpenChat={(chatId) => openChat(chatId)}
              onRefreshSelf={refreshSelfProfile}
              notificationsEnabled={notificationsEnabled}
              notificationSettingsReady={notificationSettingsReady}
              notificationSettingsError={notificationSettingsError}
              onToggleNotifications={saveNotificationPreference}
            />
          )}
        </main>

        {/* Desktop Right Discovery Rail */}
        {showRightRail && (
          <aside className="hidden xl:block w-80 shrink-0 p-6 space-y-6">
            <div className="rounded-3xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold">People on JivanSathi</h2>
                <button
                  type="button"
                  onClick={() => goTab('search')}
                  className="text-xs font-semibold text-violet-600 dark:text-violet-400 hover:underline"
                >
                  See all
                </button>
              </div>

              {suggestedUsers.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Invite friends or explore Search to discover accounts.
                </p>
              ) : (
                <div className="space-y-3">
                  {suggestedUsers.map((u) => (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={() => openProfile(u.uid)}
                      className="w-full flex items-center gap-3 text-left rounded-xl p-1.5 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                    >
                      <Avatar src={u.avatarUrl} name={u.displayName} size="sm" isOnline={u.isOnline} />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold truncate">{u.displayName}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          @{u.username}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-violet-600 dark:text-violet-400">
                        View
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Mobile Fixed 5-Tab Bottom Navigation Bar (< lg) */}
      <nav
        aria-label="Bottom navigation"
        className={`lg:hidden z-40 bg-[#F8F7FC]/95 dark:bg-[#080C18]/95 backdrop-blur-md border-t border-slate-200 dark:border-white/10 pb-safe ${
          isMessagesView ? 'shrink-0' : 'fixed bottom-0 inset-x-0'
        }`}
      >
        <div className="grid grid-cols-5 h-16 items-center">
          {navTabs.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => goTab(item.id)}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  isActive
                    ? 'text-violet-600 dark:text-violet-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {item.id === 'profile' ? (
                  <span
                    className={`rounded-full p-[1.5px] ${
                      isActive ? 'ring-2 ring-violet-500' : ''
                    }`}
                  >
                    <Avatar src={profile.avatarUrl} name={profile.displayName} size="xs" />
                  </span>
                ) : (
                  <Icon className="h-[22px] w-[22px]" />
                )}
                <span className="text-[10px] font-semibold tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <CallOverlay
        currentUser={profile}
        outgoingTarget={outgoingCall}
        incomingCall={incomingCall}
        acceptedCall={acceptedCall}
        onAcceptCall={(call) => {
          setAcceptedCall(call);
          setIncomingCall(null);
        }}
        onClose={() => {
          setOutgoingCall(null);
          setIncomingCall(null);
          setAcceptedCall(null);
        }}
      />

      <OfflineIndicator />
    </div>
  );
}
