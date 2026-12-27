import React, { useEffect, useState } from 'react';
import { HeartHandshake } from 'lucide-react';
import { getUtcDayId } from '../utils/dailyPrompt';
import { doSyncChoicesMatch } from '../utils/chatFeatures';
import { subscribeToSyncChoice, submitSyncChoice, SYNC_CHOICES, SyncChoice } from '../services/chatFeatureService';

export const SathiSyncPanel: React.FC<{ chatId: string; uid: string; peerUid: string; peerName: string }> = ({ chatId, uid, peerUid, peerName }) => {
  const [day, setDay] = useState(getUtcDayId);
  const [mine, setMine] = useState<SyncChoice | null>(null);
  const [theirs, setTheirs] = useState<SyncChoice | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { const timer = window.setInterval(() => setDay(getUtcDayId()), 60_000); return () => window.clearInterval(timer); }, []);
  useEffect(() => {
    setMine(null); setTheirs(null);
    let stopPeer: (() => void) | undefined;
    const stopMine = subscribeToSyncChoice(chatId, day, uid, (choice) => {
      setMine(choice);
      if (choice && !stopPeer) stopPeer = subscribeToSyncChoice(chatId, day, peerUid, setTheirs, (e) => setError(e.message));
    }, (e) => setError(e.message));
    return () => { stopMine(); stopPeer?.(); };
  }, [chatId, day, uid, peerUid]);
  const pick = async (choice: string) => { try { await submitSyncChoice(chatId, day, uid, choice); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save your choice.'); } };
  return <section className="mx-3 my-2 rounded-2xl border border-rose-300/40 bg-rose-500/5 p-3">
    <h3 className="flex items-center gap-2 text-sm font-bold"><HeartHandshake className="h-4 w-4 text-rose-500"/>Sathi Sync <span className="ml-auto text-[10px] text-slate-500">Daily duo pick</span></h3>
    {!mine ? <><p className="my-2 text-xs text-slate-500">Secretly pick a plan. See if you and {peerName} are in sync.</p><div className="flex flex-wrap gap-2">{SYNC_CHOICES.map((choice) => <button type="button" key={choice} onClick={() => void pick(choice)} className="min-h-9 rounded-xl border border-rose-300/40 px-3 text-xs font-semibold hover:bg-rose-500/10">{choice}</button>)}</div></> : theirs ? <p className="mt-2 text-sm font-semibold">{doSyncChoicesMatch(mine.choice, theirs.choice) ? `You both picked ${mine.choice} — in sync! 💞` : `You picked ${mine.choice}; ${peerName} picked ${theirs.choice}. Try again tomorrow!`}</p> : <p className="mt-2 text-xs text-slate-500">Your pick is locked. Waiting for {peerName} to choose before revealing both.</p>}
    {error && <p role="alert" className="mt-2 text-xs text-rose-500">{error}</p>}
  </section>;
};
