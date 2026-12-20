import React, { useState } from 'react';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  hasStory?: boolean;
  isOnline?: boolean;
  onClick?: () => void;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-7 w-7 text-[11px]',
  sm: 'h-9 w-9 text-xs',
  md: 'h-11 w-11 text-sm',
  lg: 'h-16 w-16 text-lg',
  xl: 'h-22 w-22 text-2xl',
};

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 'md',
  hasStory = false,
  isOnline = false,
  onClick,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const initials = (name || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'U';

  const inner = (
    <div
      className={`relative overflow-hidden rounded-full flex items-center justify-center font-bold text-white select-none bg-gradient-to-br from-violet-700 via-indigo-700 to-sky-600 ${SIZE_CLASSES[size]}`}
    >
      {src && !imgFailed ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span>{initials}</span>
      )}
    </div>
  );

  const wrapped = hasStory ? (
    <div className="story-ring p-[2px] rounded-full inline-flex">{inner}</div>
  ) : (
    inner
  );

  const content = (
    <span className="relative inline-flex shrink-0">
      {wrapped}
      {isOnline && (
        <span
          title="Active now"
          className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#080C18]"
        />
      )}
    </span>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="inline-flex shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
      >
        {content}
      </button>
    );
  }

  return content;
};
