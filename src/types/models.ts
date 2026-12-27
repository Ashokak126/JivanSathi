import { Timestamp } from 'firebase/firestore';

export const LIMITS = {
  USERNAME_MIN: 3,
  USERNAME_MAX: 24,
  DISPLAY_NAME_MAX: 50,
  BIO_MAX: 200,
  CAPTION_MAX: 2200,
  STORY_CAPTION_MAX: 300,
  LOCATION_MAX: 100,
  COMMENT_MAX: 500,
  MESSAGE_MAX: 2000,
  HASHTAGS_MAX: 15,
  MEDIA_MAX: 6,
  REPORT_MAX: 500,
} as const;

export const USERNAME_REGEX = /^[a-z0-9_.]+$/;

export type StoryPrivacy = 'everyone' | 'followers' | 'friends';
export type PostType = 'post' | 'reel';
export type MediaKind = 'image' | 'video' | 'carousel';
export type NotificationType =
  | 'like'
  | 'comment'
  | 'follow'
  | 'follow_request'
  | 'friend_request'
  | 'friend_accept'
  | 'message';

export interface UserProfile {
  uid: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
  coverUrl?: string;
  isPrivate: boolean;
  postsCount: number;
  followersCount: number;
  followingCount: number;
  friendsCount: number;
  isOnline: boolean;
  lastSeen: Timestamp | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface UserPrivateAccount {
  uid: string;
  email: string;
  storyPrivacy: StoryPrivacy;
  updatedAt: Timestamp | null;
}

export interface Post {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  authorIsPrivate: boolean;
  type: PostType;
  mediaType: MediaKind;
  mediaUrls: string[];
  caption: string;
  hashtags: string[];
  location: string;
  likesCount: number;
  commentsCount: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PostComment {
  id: string;
  postId: string;
  authorId: string;
  authorUsername: string;
  authorAvatarUrl: string;
  text: string;
  createdAt: Timestamp | null;
}

export interface Story {
  id: string;
  authorId: string;
  authorUsername: string;
  authorAvatarUrl: string;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  caption: string;
  privacy: StoryPrivacy;
  viewsCount: number;
  createdAt: Timestamp | null;
  expiresAt: Timestamp | null;
}

export interface SocialEdge {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  createdAt: Timestamp | null;
}

export interface FollowRequest {
  id: string;
  fromUid: string;
  fromUsername: string;
  fromDisplayName: string;
  fromAvatarUrl: string;
  toUid: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface FriendRequest {
  id: string;
  fromUid: string;
  fromUsername: string;
  fromDisplayName: string;
  fromAvatarUrl: string;
  toUid: string;
  toUsername: string;
  toDisplayName: string;
  toAvatarUrl: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AppNotification {
  id: string;
  recipientId: string;
  actorId: string;
  actorUsername: string;
  actorAvatarUrl: string;
  type: NotificationType;
  targetId: string;
  previewText: string;
  isRead: boolean;
  createdAt: Timestamp | null;
}

export interface ChatParticipantSummary {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
}

export interface ChatThread {
  id: string;
  participantIds: [string, string];
  participants: Record<string, ChatParticipantSummary>;
  lastMessageText: string;
  lastMessageSenderId: string;
  lastMessageAt: Timestamp | null;
  unreadCounts: Record<string, number>;
  typing: Record<string, boolean>;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  senderId: string;
  text: string;
  mediaUrl: string;
  mediaType: 'none' | 'image' | 'video';
  readBy: string[];
  hiddenFor?: string[];
  storyReply?: {
    storyId: string;
    caption: string;
  };
  createdAt: Timestamp | null;
}

export interface ChatSnap {
  id: string;
  chatId: string;
  senderId: string;
  recipientId: string;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  createdAt: Timestamp | null;
  expiresAt: Timestamp | null;
  deliveredAt: Timestamp | null;
  openedAt: Timestamp | null;
}

export interface DailyPromptResponse {
  uid: string;
  dayId: string;
  promptId: string;
  answer: string;
  createdAt: Timestamp | null;
}

export type CallType = 'audio' | 'video';
export type CallStatus = 'ringing' | 'answered' | 'declined' | 'ended';

export interface CallSdpPayload {
  type: 'offer' | 'answer';
  sdp: string;
}

export interface CallSession {
  id: string;
  callerId: string;
  callerUsername: string;
  callerDisplayName: string;
  callerAvatarUrl: string;
  calleeId: string;
  calleeUsername: string;
  calleeDisplayName: string;
  calleeAvatarUrl: string;
  participantIds: [string, string];
  type: CallType;
  status: CallStatus;
  offer: CallSdpPayload;
  answer?: CallSdpPayload;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface IceCandidateRecord {
  candidate: string;
  sdpMid: string;
  sdpMLineIndex: number;
  createdAt: Timestamp | null;
}

export type MainTab = 'home' | 'search' | 'create' | 'reels' | 'profile';
export type AppView =
  | { type: 'tab'; tab: MainTab }
  | { type: 'profile'; uid: string }
  | { type: 'messages'; chatId?: string }
  | { type: 'notifications' };
