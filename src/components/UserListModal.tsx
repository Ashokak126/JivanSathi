import React, { useEffect, useState } from 'react';
import { Loader2, Users, X } from 'lucide-react';
import { getSocialEdgeList } from '../services/socialService';
import { SocialEdge } from '../types/models';
import { Avatar } from './Avatar';

interface UserListModalProps {
  uid: string;
  listType: 'followers' | 'following' | 'friends';
  onClose: () => void;
  onSelectUser: (uid: string) => void;
}

export const UserListModal: React.FC<UserListModalProps> = ({
  uid,
  listType,
  onClose,
  onSelectUser,
}) => {
  const [users, setUsers] = useState<SocialEdge[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    getSocialEdgeList(uid, listType)
      .then(setUsers)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load list.'))
      .finally(() => setLoading(false));
  }, [uid, listType]);

  const title =
    listType === 'followers' ? 'Followers' : listType === 'following' ? 'Following' : 'Friends';

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm sm:p-4">
      <div className="w-full sm:max-w-md max-h-[80vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#10172B] border border-slate-200 dark:border-white/10 shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
          <h3 className="font-display text-base font-bold">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
            aria-label={`Close ${title} list`}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3">
          {loading ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-violet-500" />
            </div>
          ) : error ? (
            <p className="py-10 text-center text-xs text-rose-500 px-4">{error}</p>
          ) : users.length === 0 ? (
            <div className="py-12 text-center">
              <Users className="mx-auto h-8 w-8 text-slate-400 mb-2" />
              <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
                No {title.toLowerCase()} yet
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/5">
              {users.map((u) => (
                <button
                  key={u.uid}
                  type="button"
                  onClick={() => {
                    onClose();
                    onSelectUser(u.uid);
                  }}
                  className="w-full min-h-[56px] flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-white/5 text-left transition-colors"
                >
                  <Avatar src={u.avatarUrl} name={u.displayName} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{u.displayName}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">@{u.username}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
