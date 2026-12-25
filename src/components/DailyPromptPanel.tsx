import React, { useEffect, useState } from 'react';
import { Loader2, Send, Sparkles } from 'lucide-react';
import { DailyPromptResponse } from '../types/models';
import {
  submitDailyPromptResponse,
  subscribeToDailyPromptResponse,
} from '../services/chatFeatureService';
import { getDailyPrompt, getUtcDayId } from '../utils/dailyPrompt';

interface DailyPromptPanelProps {
  chatId: string;
  currentUid: string;
  currentName: string;
  peerUid: string;
  peerName: string;
}

export const DailyPromptPanel: React.FC<DailyPromptPanelProps> = ({
  chatId,
  currentUid,
  currentName,
  peerUid,
  peerName,
}) => {
  const [dayId, setDayId] = useState(getUtcDayId);
  const [myResponse, setMyResponse] = useState<DailyPromptResponse | null>(null);
  const [peerResponse, setPeerResponse] = useState<DailyPromptResponse | null>(null);
  const [answer, setAnswer] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const timer = window.setInterval(() => setDayId(getUtcDayId()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const prompt = getDailyPrompt(chatId, dayId);

  useEffect(() => {
    setLoading(true);
    setMyResponse(null);
    setPeerResponse(null);
    setAnswer('');
    setError('');

    let peerUnsubscribe: (() => void) | null = null;
    const unsubscribe = subscribeToDailyPromptResponse(
      chatId,
      dayId,
      currentUid,
      (response) => {
        setMyResponse(response);
        setLoading(false);
        if (response && !peerUnsubscribe) {
          peerUnsubscribe = subscribeToDailyPromptResponse(
            chatId,
            dayId,
            peerUid,
            setPeerResponse,
            (loadError) => {
              console.error('Could not load the other daily prompt response:', loadError);
              setError('Could not reveal the shared prompt. Please try again.');
            },
          );
        } else if (!response && peerUnsubscribe) {
          peerUnsubscribe();
          peerUnsubscribe = null;
          setPeerResponse(null);
        }
      },
      (loadError) => {
        console.error('Could not load your daily prompt response:', loadError);
        setError('Could not load today’s prompt. Please try again.');
        setLoading(false);
      },
    );

    return () => {
      unsubscribe();
      peerUnsubscribe?.();
    };
  }, [chatId, dayId, currentUid, peerUid]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!answer.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      await submitDailyPromptResponse({
        chatId,
        dayId,
        uid: currentUid,
        promptId: prompt.id,
        answer,
      });
    } catch (submitError) {
      setError(
        submitError instanceof Error ? submitError.message : 'Could not save your response.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mx-3 mt-3 rounded-2xl border border-violet-300/40 bg-violet-500/5 p-4 dark:border-violet-400/20">
      <div className="flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-violet-500" />
        <h3 className="text-sm font-bold">Daily Mutual Prompt</h3>
        <span className="ml-auto text-[10px] text-slate-500 dark:text-slate-400">Today</span>
      </div>
      <p className="mt-2 text-sm font-medium">{prompt.text}</p>

      {loading ? (
        <div className="mt-3 flex justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-violet-500" />
        </div>
      ) : !myResponse ? (
        <form onSubmit={handleSubmit} className="mt-3 space-y-2">
          <textarea
            value={answer}
            onChange={(event) => setAnswer(event.target.value.slice(0, 300))}
            maxLength={300}
            rows={2}
            placeholder="Your answer is private until you both respond..."
            className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-violet-500 dark:border-white/10 dark:bg-[#0B1020]"
          />
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Your friend can’t see it until they answer too.
            </p>
            <button
              type="submit"
              disabled={!answer.trim() || saving}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl brand-gradient px-3 text-xs font-semibold text-white disabled:opacity-40"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              <span>Answer</span>
            </button>
          </div>
        </form>
      ) : peerResponse ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <div className="rounded-xl bg-white/80 p-3 dark:bg-white/5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-violet-500">
              {currentName}
            </p>
            <p className="mt-1 break-words text-sm">{myResponse.answer}</p>
          </div>
          <div className="rounded-xl bg-white/80 p-3 dark:bg-white/5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-sky-500">
              {peerName}
            </p>
            <p className="mt-1 break-words text-sm">{peerResponse.answer}</p>
          </div>
        </div>
      ) : (
        <div className="mt-3 rounded-xl bg-white/80 p-3 dark:bg-white/5">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-violet-500">
            Your answer
          </p>
          <p className="mt-1 break-words text-sm">{myResponse.answer}</p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Waiting for {peerName} to answer before either response is revealed.
          </p>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-2 text-xs text-rose-500">
          {error}
        </p>
      )}
    </section>
  );
};
