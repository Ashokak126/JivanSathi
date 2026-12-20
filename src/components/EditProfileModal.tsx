import React, { useEffect, useState } from 'react';
import { Camera, Loader2, Lock, ShieldAlert, UserCheck, X } from 'lucide-react';
import {
  getBlockedUsers,
  getPrivateAccount,
  unblockUser,
  updateOwnProfile,
} from '../services/socialService';
import { sanitizeFileName, uploadMediaFile } from '../services/storageService';
import { LIMITS, StoryPrivacy, UserProfile } from '../types/models';
import { Avatar } from './Avatar';

interface EditProfileModalProps {
  profile: UserProfile;
  userEmail: string;
  onClose: () => void;
  onSaved: () => void;
}

export const EditProfileModal: React.FC<EditProfileModalProps> = ({
  profile,
  userEmail,
  onClose,
  onSaved,
}) => {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [bio, setBio] = useState(profile.bio);
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl);
  const [coverUrl, setCoverUrl] = useState(profile.coverUrl || '');
  const [isPrivate, setIsPrivate] = useState(profile.isPrivate);
  const [storyPrivacy, setStoryPrivacy] = useState<StoryPrivacy>('everyone');
  const [blockedUsers, setBlockedUsers] = useState<Array<{ uid: string; username: string }>>([]);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getPrivateAccount(profile.uid)
      .then((priv) => {
        if (priv?.storyPrivacy) setStoryPrivacy(priv.storyPrivacy);
      })
      .catch(() => {});
    getBlockedUsers(profile.uid)
      .then(setBlockedUsers)
      .catch(() => {});
  }, [profile.uid]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    setError('');
    try {
      const path = `avatars/${profile.uid}/${Date.now()}_${sanitizeFileName(file.name)}`;
      const url = await uploadMediaFile(path, file);
      setAvatarUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload avatar.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCover(true);
    setError('');
    try {
      const path = `avatars/${profile.uid}/cover_${Date.now()}_${sanitizeFileName(file.name)}`;
      const url = await uploadMediaFile(path, file);
      setCoverUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload cover photo.');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleUnblock = async (uid: string) => {
    try {
      await unblockUser(profile.uid, uid);
      setBlockedUsers((prev) => prev.filter((u) => u.uid !== uid));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to unblock user.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setError('Display name cannot be empty.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await updateOwnProfile(
        profile.uid,
        {
          displayName,
          bio,
          avatarUrl,
          coverUrl,
          isPrivate,
          storyPrivacy,
        },
        userEmail,
      );
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4">
      <div className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 bg-white/95 dark:bg-[#10172B]/95 backdrop-blur-md border-b border-slate-200 dark:border-white/10">
          <h3 className="font-display text-base font-bold">Edit Profile &amp; Privacy</h3>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
            aria-label="Close edit profile"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5">
          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-xs font-medium text-rose-600 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Cover & Avatar Uploads */}
          <div className="space-y-3">
            <div className="relative h-28 rounded-2xl overflow-hidden bg-gradient-to-r from-[#141B33] via-violet-900/60 to-sky-900/50 border border-slate-200 dark:border-white/10">
              {coverUrl && (
                <img
                  src={coverUrl}
                  alt="Cover preview"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              )}
              <label className="absolute right-3 bottom-3 cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-black/60 hover:bg-black/75 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm">
                {uploadingCover ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
                <span>Change Cover</span>
                <input type="file" accept="image/*" onChange={handleCoverUpload} className="hidden" />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <Avatar src={avatarUrl} name={displayName || profile.username} size="lg" />
              <label className="cursor-pointer inline-flex items-center gap-2 rounded-xl bg-slate-100 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 px-3.5 py-2 text-xs font-semibold hover:bg-slate-200 dark:hover:bg-white/10">
                {uploadingAvatar ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                <span>Upload Profile Photo</span>
                <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="url"
                maxLength={1000}
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                placeholder="Or paste avatar https:// URL"
                className="w-full min-h-[38px] rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 px-3 text-xs outline-none focus:border-violet-500"
              />
              <input
                type="url"
                maxLength={1000}
                value={coverUrl}
                onChange={(e) => setCoverUrl(e.target.value)}
                placeholder="Or paste cover https:// URL"
                className="w-full min-h-[38px] rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 px-3 text-xs outline-none focus:border-violet-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Display Name
            </label>
            <input
              type="text"
              required
              maxLength={LIMITS.DISPLAY_NAME_MAX}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 px-3.5 text-sm outline-none focus:border-violet-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Bio</label>
              <span className="text-[11px] font-mono-nums text-slate-400">
                {bio.length}/{LIMITS.BIO_MAX}
              </span>
            </div>
            <textarea
              rows={3}
              maxLength={LIMITS.BIO_MAX}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Tell people a bit about yourself..."
              className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 p-3 text-sm outline-none focus:border-violet-500 resize-none"
            />
          </div>

          {/* Account Privacy */}
          <label className="flex items-center justify-between rounded-2xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 p-3.5 cursor-pointer">
            <div className="flex items-center gap-3">
              <Lock className="h-4 w-4 text-violet-500 shrink-0" />
              <div>
                <p className="text-sm font-semibold">Private Account</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Require follow approval before others view your posts
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={isPrivate}
              onChange={(e) => setIsPrivate(e.target.checked)}
              className="h-4 w-4 accent-violet-600"
            />
          </label>

          {/* Default Story Privacy */}
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Default Story Audience
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['everyone', 'followers', 'friends'] as StoryPrivacy[]).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setStoryPrivacy(opt)}
                  className={`min-h-[40px] rounded-xl text-xs font-semibold capitalize border transition-colors ${
                    storyPrivacy === opt
                      ? 'border-violet-500 bg-violet-600/15 text-violet-600 dark:text-violet-300'
                      : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          {/* Blocked Accounts */}
          <div className="pt-2 border-t border-slate-200 dark:border-white/10">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
              <ShieldAlert className="h-4 w-4 text-rose-500" />
              <span>Blocked Accounts ({blockedUsers.length})</span>
            </div>
            {blockedUsers.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                You haven&apos;t blocked anyone.
              </p>
            ) : (
              <div className="space-y-2 max-h-36 overflow-y-auto">
                {blockedUsers.map((b) => (
                  <div
                    key={b.uid}
                    className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-[#0B1020] px-3 py-2 text-xs"
                  >
                    <span className="font-medium">@{b.username}</span>
                    <button
                      type="button"
                      onClick={() => handleUnblock(b.uid)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-200 dark:bg-white/10 px-2.5 py-1 font-semibold hover:bg-slate-300 dark:hover:bg-white/20"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      Unblock
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-white/10 text-sm font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || uploadingAvatar || uploadingCover}
              className="min-h-[44px] px-5 rounded-xl brand-gradient text-sm font-semibold text-white inline-flex items-center gap-2 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Save Changes</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
