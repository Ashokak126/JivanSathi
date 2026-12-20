import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Clock,
  Film,
  Hash,
  ImagePlus,
  Link as LinkIcon,
  Loader2,
  Lock,
  MapPin,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { createPost, createStory, extractHashtags } from '../services/feedService';
import { sanitizeFileName, uploadMediaFile } from '../services/storageService';
import { LIMITS, StoryPrivacy, UserProfile } from '../types/models';

type PhotoFilter = 'original' | 'warm' | 'vivid' | 'mono' | 'cool';

const PHOTO_FILTERS: { id: PhotoFilter; label: string; css: string }[] = [
  { id: 'original', label: 'Original', css: 'none' },
  { id: 'warm', label: 'Warm', css: 'sepia(.22) saturate(1.15)' },
  { id: 'vivid', label: 'Vivid', css: 'saturate(1.35) contrast(1.06)' },
  { id: 'mono', label: 'Mono', css: 'grayscale(1)' },
  { id: 'cool', label: 'Cool', css: 'saturate(.92) hue-rotate(12deg)' },
];

async function applyPhotoFilter(file: File, filter: PhotoFilter): Promise<File> {
  const cssFilter = PHOTO_FILTERS.find((item) => item.id === filter)?.css || 'none';
  if (cssFilter === 'none' || !file.type.startsWith('image/')) return file;

  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Photo editing is unavailable in this browser.');

    context.filter = cssFilter;
    context.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error('Could not export the edited photo.'))),
        file.type,
      );
    });
    return new File([blob], file.name, { type: blob.type || file.type, lastModified: file.lastModified });
  } finally {
    bitmap.close();
  }
}

interface CreatePageProps {
  currentUser: UserProfile;
  initialMode?: 'post' | 'reel' | 'story';
  onPublished: (mode: 'post' | 'reel' | 'story') => void;
}

export const CreatePage: React.FC<CreatePageProps> = ({
  currentUser,
  initialMode = 'post',
  onPublished,
}) => {
  const [mode, setMode] = useState<'post' | 'reel' | 'story'>(initialMode);
  const [mediaSource, setMediaSource] = useState<'upload' | 'url'>('upload');
  const [mediaUrlInput, setMediaUrlInput] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<Array<{ url: string; isVideo: boolean }>>([]);
  const [caption, setCaption] = useState('');
  const [extraTags, setExtraTags] = useState('');
  const [location, setLocation] = useState('');
  const [storyPrivacy, setStoryPrivacy] = useState<StoryPrivacy>('everyone');
  const [photoFilter, setPhotoFilter] = useState<PhotoFilter>('original');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState('');
  const previewsRef = useRef(previews);
  previewsRef.current = previews;

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    return () => {
      previewsRef.current.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, []);

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>, append = false) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    if (picked.length === 0) return;

    const keepExisting = append && mode === 'post';
    const existingFiles = keepExisting ? files : [];
    const existingPreviews = keepExisting ? previews : [];
    const maxFiles = mode === 'post' ? LIMITS.MEDIA_MAX : 1;
    const availableSlots = Math.max(0, maxFiles - existingFiles.length);
    const selected = [...existingFiles, ...picked.slice(0, availableSlots)];
    if (!keepExisting) previews.forEach((p) => URL.revokeObjectURL(p.url));
    setFiles(selected);
    setPreviews(
      keepExisting
        ? [
            ...existingPreviews,
            ...picked.slice(0, availableSlots).map((f) => ({
              url: URL.createObjectURL(f),
              isVideo: f.type.startsWith('video/'),
            })),
          ]
        : selected.map((f) => ({
            url: URL.createObjectURL(f),
            isVideo: f.type.startsWith('video/'),
          })),
    );
    setError(picked.length > availableSlots ? `You can select up to ${maxFiles} items.` : '');
  };

  const removeFile = (idx: number) => {
    const target = previews[idx];
    if (target) URL.revokeObjectURL(target.url);
    setFiles((prev) => prev.filter((_, i) => i !== idx));
    setPreviews((prev) => prev.filter((_, i) => i !== idx));
  };

  const parsedUrls = mediaUrlInput
    .split(/[\n,]+/)
    .map((u) => u.trim())
    .filter((u) => /^https?:\/\//i.test(u))
    .slice(0, mode === 'post' ? LIMITS.MEDIA_MAX : 1);

  const hasReadyMedia = mediaSource === 'upload' ? files.length > 0 : parsedUrls.length > 0;
  const photoFilterCss = PHOTO_FILTERS.find((filter) => filter.id === photoFilter)?.css || 'none';

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasReadyMedia) {
      setError(
        mediaSource === 'upload'
          ? 'Please select at least one photo or video to upload.'
          : 'Please enter at least one valid https:// image or video URL.',
      );
      return;
    }

    setPublishing(true);
    setUploadProgress(5);
    setError('');

    try {
      if (mode === 'story') {
        let mediaUrl = '';
        let isVideo = false;
        if (mediaSource === 'url') {
          mediaUrl = parsedUrls[0].slice(0, 1000);
          isVideo = /\.(mp4|webm|mov)(\?|$)/i.test(mediaUrl);
          setUploadProgress(80);
        } else {
          const file = await applyPhotoFilter(files[0], photoFilter);
          const storyId = `story_${Date.now()}`;
          const path = `stories/${currentUser.uid}/${storyId}/${sanitizeFileName(file.name)}`;
          mediaUrl = await uploadMediaFile(path, file, setUploadProgress);
          isVideo = file.type.startsWith('video/');
        }
        await createStory({
          author: currentUser,
          mediaUrl,
          mediaType: isVideo ? 'video' : 'image',
          caption,
          privacy: storyPrivacy,
        });
      } else {
        let uploadedUrls: string[] = [];
        let hasVideo = false;

        if (mediaSource === 'url') {
          uploadedUrls = parsedUrls.map((u) => u.slice(0, 1000));
          hasVideo =
            mode === 'reel' || uploadedUrls.some((u) => /\.(mp4|webm|mov)(\?|$)/i.test(u));
          setUploadProgress(80);
        } else {
          const postFolder = `draft_${Date.now()}`;
          for (let i = 0; i < files.length; i++) {
            const f = await applyPhotoFilter(files[i], photoFilter);
            const path = `posts/${currentUser.uid}/${postFolder}/${i}_${sanitizeFileName(f.name)}`;
            const url = await uploadMediaFile(path, f, (pct) => {
              const overall = Math.round(((i + pct / 100) / files.length) * 100);
              setUploadProgress(overall);
            });
            uploadedUrls.push(url);
          }
          hasVideo = files.some((f) => f.type.startsWith('video/'));
        }

        const mediaType =
          mode === 'reel' || hasVideo
            ? 'video'
            : uploadedUrls.length > 1
              ? 'carousel'
              : 'image';

        const hashtags = extractHashtags(
          caption,
          extraTags
            .split(/[\s,]+/)
            .map((t) => t.trim())
            .filter(Boolean),
        );

        await createPost({
          author: currentUser,
          type: mode === 'reel' ? 'reel' : 'post',
          mediaType,
          mediaUrls: uploadedUrls,
          caption,
          hashtags,
          location: mode === 'reel' ? '' : location,
        });
      }

      previews.forEach((p) => URL.revokeObjectURL(p.url));
      setFiles([]);
      setPreviews([]);
      setMediaUrlInput('');
      setCaption('');
      setExtraTags('');
      setLocation('');
      setPhotoFilter('original');
      setUploadProgress(0);
      onPublished(mode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Publishing failed. Please try again.');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-5 pb-24 lg:pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold">Create</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Share photos, multi-image carousels, vertical reels, or 24-hour stories.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10">
          {(['post', 'reel', 'story'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                previews.forEach((p) => URL.revokeObjectURL(p.url));
                setFiles([]);
                setPreviews([]);
                setPhotoFilter('original');
                setError('');
              }}
              className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold capitalize transition-colors whitespace-nowrap shrink-0 ${
                mode === m
                  ? 'brand-gradient text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={handlePublish}
        className="rounded-3xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 p-5 sm:p-6 space-y-5"
      >
        {error && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-4 py-3 text-xs font-medium text-rose-600 dark:text-rose-300">
            {error}
          </div>
        )}

        {/* Media picker */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              {mode === 'post'
                ? `Select up to ${LIMITS.MEDIA_MAX} images or a video`
                : mode === 'reel'
                  ? 'Select a vertical video'
                  : 'Select a photo or video for your 24h story'}
            </label>
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#0B1020] p-0.5 border border-slate-200 dark:border-white/10">
              <button
                type="button"
                onClick={() => {
                  setMediaSource('upload');
                  setError('');
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                  mediaSource === 'upload'
                    ? 'bg-white dark:bg-[#18213B] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Upload file
              </button>
              <button
                type="button"
                onClick={() => {
                  setMediaSource('url');
                  setError('');
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                  mediaSource === 'url'
                    ? 'bg-white dark:bg-[#18213B] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Use URL
              </button>
            </div>
            <label
              className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-white/10 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:border-violet-500"
              title="Capture media with your device camera"
              onClick={() => setMediaSource('upload')}
              aria-disabled={mode === 'post' && files.length >= LIMITS.MEDIA_MAX}
            >
              <Camera className="h-3.5 w-3.5" />
              <span>Camera</span>
              <input
                type="file"
                accept={mode === 'reel' ? 'video/*' : 'image/*,video/*'}
                capture="environment"
                disabled={mode === 'post' && files.length >= LIMITS.MEDIA_MAX}
                onChange={(e) => handleFilePick(e, mode === 'post')}
                className="hidden"
              />
            </label>
          </div>

          {mediaSource === 'url' ? (
            <div className="space-y-2">
              <div className="relative">
                <LinkIcon className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                <textarea
                  rows={mode === 'post' ? 2 : 1}
                  value={mediaUrlInput}
                  onChange={(e) => setMediaUrlInput(e.target.value)}
                  placeholder={
                    mode === 'post'
                      ? 'Paste an https:// image or video URL (separate multiple URLs with commas or new lines)'
                      : 'Paste a direct https:// media URL'
                  }
                  className="w-full rounded-2xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 pl-10 pr-3.5 py-3 text-sm outline-none focus:border-violet-500 resize-none"
                />
              </div>
              {parsedUrls.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {parsedUrls.map((u, idx) => (
                    <div
                      key={idx}
                      className="relative aspect-square max-h-48 rounded-xl overflow-hidden bg-black border border-slate-200 dark:border-white/10"
                    >
                      {/\.(mp4|webm|mov)(\?|$)/i.test(u) || mode === 'reel' ? (
                        <video src={u} controls className="h-full w-full object-contain" />
                      ) : (
                        <img
                          src={u}
                          alt={`Media preview ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : previews.length === 0 ? (
            <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-[#0B1020] py-12 px-4 cursor-pointer hover:border-violet-500 transition-colors">
              <div className="h-12 w-12 rounded-2xl bg-violet-500/15 text-violet-500 flex items-center justify-center mb-3">
                {mode === 'reel' ? <Film className="h-6 w-6" /> : <ImagePlus className="h-6 w-6" />}
              </div>
              <p className="text-sm font-semibold">Tap to choose media</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {mode === 'reel'
                  ? 'MP4, WebM, or MOV video'
                  : mode === 'story'
                    ? 'JPG, PNG, WebP, or MP4'
                    : 'JPG, PNG, WebP (multiple) or MP4 video'}
              </p>
              <input
                type="file"
                accept={mode === 'reel' ? 'video/*' : 'image/*,video/*'}
                multiple={mode === 'post'}
                onChange={handleFilePick}
                className="hidden"
              />
            </label>
          ) : (
            <div className="space-y-3">
              <div
                className={`grid gap-2.5 ${
                  previews.length === 1 ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3'
                }`}
              >
                {previews.map((item, idx) => (
                  <div
                    key={idx}
                    className="relative aspect-square max-h-72 w-full rounded-2xl overflow-hidden bg-black border border-slate-200 dark:border-white/10"
                  >
                    {item.isVideo ? (
                      <video src={item.url} controls className="h-full w-full object-contain" />
                    ) : (
                      <img
                        src={item.url}
                        alt={`Selected ${idx + 1}`}
                        className="h-full w-full object-cover"
                        style={{ filter: photoFilterCss }}
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => removeFile(idx)}
                      aria-label="Remove media"
                      className="absolute top-2 right-2 h-8 w-8 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
              {mode === 'post' && files.length < LIMITS.MEDIA_MAX && (
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-violet-600 dark:text-violet-400 cursor-pointer hover:underline">
                  <ImagePlus className="h-4 w-4" />
                  <span>Replace selection</span>
                  <input
                    type="file"
                    accept="image/*,video/*"
                    multiple
                    onChange={handleFilePick}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          )}
        </div>

        {mediaSource === 'upload' &&
          mode !== 'reel' &&
          files.some((file) => file.type.startsWith('image/')) && (
            <section aria-label="Photo filters" className="space-y-2">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Photo filter <span className="font-normal text-slate-400">(applied when published)</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {PHOTO_FILTERS.map((filter) => (
                  <button
                    key={filter.id}
                    type="button"
                    aria-pressed={photoFilter === filter.id}
                    onClick={() => setPhotoFilter(filter.id)}
                    className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold transition-colors ${
                      photoFilter === filter.id
                        ? 'border-violet-500 bg-violet-500/10 text-violet-600 dark:text-violet-300'
                        : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>
            </section>
          )}

        {/* Caption */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Caption
            </label>
            <span className="text-[11px] font-mono-nums text-slate-400">
              {caption.length}/{mode === 'story' ? LIMITS.STORY_CAPTION_MAX : LIMITS.CAPTION_MAX}
            </span>
          </div>
          <textarea
            rows={3}
            maxLength={mode === 'story' ? LIMITS.STORY_CAPTION_MAX : LIMITS.CAPTION_MAX}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder={
              mode === 'story'
                ? 'Add a quick note to your story...'
                : 'Write a caption... include #hashtags to help people discover it.'
            }
            className="w-full rounded-2xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 p-3.5 text-sm outline-none focus:border-violet-500 resize-none"
          />
        </div>

        {mode !== 'story' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                <Hash className="h-3.5 w-3.5 text-violet-500" />
                <span>Hashtags (space or comma separated)</span>
              </label>
              <input
                type="text"
                value={extraTags}
                onChange={(e) => setExtraTags(e.target.value)}
                placeholder="photography, nightcity, minimal"
                className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 px-3.5 text-sm outline-none focus:border-violet-500"
              />
            </div>

            {mode === 'post' && (
              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  <MapPin className="h-3.5 w-3.5 text-sky-400" />
                  <span>Location (optional)</span>
                </label>
                <input
                  type="text"
                  maxLength={LIMITS.LOCATION_MAX}
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Bengaluru, India"
                  className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-[#0B1020] border border-slate-200 dark:border-white/10 px-3.5 text-sm outline-none focus:border-violet-500"
                />
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                <Lock className="h-3.5 w-3.5 text-violet-500" />
                <span>Who can view this story?</span>
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['everyone', 'followers', 'friends'] as StoryPrivacy[]).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setStoryPrivacy(opt)}
                    className={`min-h-[42px] rounded-xl text-xs font-semibold capitalize border transition-colors ${
                      storyPrivacy === opt
                        ? 'border-violet-500 bg-violet-600/15 text-violet-600 dark:text-violet-300'
                        : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Clock className="h-3.5 w-3.5" />
              <span>Stories automatically expire after 24 hours.</span>
            </div>
          </div>
        )}

        {publishing && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-medium">
              <span>Uploading media...</span>
              <span className="font-mono-nums">{uploadProgress}%</span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
              <div
                className="h-full brand-gradient transition-[width] duration-150"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={publishing || !hasReadyMedia}
          className="w-full min-h-[48px] rounded-xl brand-gradient text-sm font-semibold text-white inline-flex items-center justify-center gap-2 shadow-lg shadow-violet-600/20 disabled:opacity-50"
        >
          {publishing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : mode === 'story' ? (
            <Sparkles className="h-4 w-4" />
          ) : (
            <UploadCloud className="h-4 w-4" />
          )}
          <span>
            {publishing
              ? 'Publishing...'
              : mode === 'post'
                ? 'Publish Post'
                : mode === 'reel'
                  ? 'Publish Reel'
                  : 'Share to Story'}
          </span>
        </button>
      </form>
    </div>
  );
};
