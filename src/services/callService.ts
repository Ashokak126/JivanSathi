import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { CallSession, CallType, LIMITS, UserProfile } from '../types/models';
import { db } from './firebase';
import { sendEmailNotification } from './notificationService';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
  iceCandidatePoolSize: 10,
};

export interface ActiveCallController {
  callId: string;
  peerConnection: RTCPeerConnection;
  localStream: MediaStream;
  cleanup: (deleteDocs?: boolean) => Promise<void>;
}

function safeDisplayName(user: { displayName?: string; username: string }): string {
  return (user.displayName || user.username || 'Member').trim().slice(0, LIMITS.DISPLAY_NAME_MAX) || 'Member';
}

function safeUsername(raw?: string): string {
  const cleaned = (raw || 'member').toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 24);
  if (cleaned.length >= 3) return cleaned;
  return cleaned.padEnd(3, '0');
}

function safeAvatarUrl(raw?: string): string {
  if (!raw || raw.startsWith('data:')) return '';
  return raw.slice(0, 1000);
}

export function subscribeToIncomingCalls(
  uid: string,
  onIncoming: (calls: CallSession[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  // Filter only by calleeId on the server (avoids composite index requirements)
  // and check status === 'ringing' on the client.
  const q = query(
    collection(db, 'calls'),
    where('calleeId', '==', uid),
    limit(10),
  );
  return onSnapshot(
    q,
    (snap) => {
      const now = Date.now();
      const fresh = snap.docs
        .map((d) => d.data() as CallSession)
        .filter((c) => {
          if (c.status !== 'ringing') return false;
          // Guard against very old leftover docs without dropping calls due to small device clock skew
          const createdMs = c.createdAt?.toMillis?.();
          if (typeof createdMs !== 'number') return true;
          const ageMs = now - createdMs;
          return ageMs < 600_000;
        })
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      onIncoming(fresh);
    },
    (err) => {
      console.error('Incoming call listener error:', err);
      onError?.(err);
    },
  );
}

export async function getLocalMediaStream(
  type: CallType,
  facingMode: 'user' | 'environment' = 'user',
): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Your browser does not support audio/video calling.');
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video:
        type === 'video'
          ? {
              facingMode,
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : false,
    });
  } catch (err) {
    const name = (err as { name?: string })?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      throw new Error(
        type === 'video'
          ? 'Camera or microphone permission was denied. Allow Camera & Microphone in your browser site settings (lock/camera icon in the address bar) and reload, or open the app in its own browser tab.'
          : 'Microphone permission was denied. Allow Microphone in your browser site settings (lock icon in the address bar) and reload, or open the app in its own browser tab.',
      );
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      throw new Error(
        type === 'video'
          ? 'No camera or microphone was detected on this device.'
          : 'No microphone was detected on this device.',
      );
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      throw new Error('Your camera or microphone is already in use by another app or tab.');
    }
    throw new Error('Could not access microphone/camera for this call.');
  }
}

export async function cleanupCallDocuments(callId: string): Promise<void> {
  try {
    const [callerSnap, calleeSnap] = await Promise.all([
      getDocs(collection(db, 'calls', callId, 'callerCandidates')).catch(() => null),
      getDocs(collection(db, 'calls', callId, 'calleeCandidates')).catch(() => null),
    ]);

    const batch = writeBatch(db);
    let hasWrites = false;
    callerSnap?.docs.forEach((d) => {
      batch.delete(d.ref);
      hasWrites = true;
    });
    calleeSnap?.docs.forEach((d) => {
      batch.delete(d.ref);
      hasWrites = true;
    });
    if (hasWrites) {
      await batch.commit().catch(() => {});
    }
    await deleteDoc(doc(db, 'calls', callId)).catch(() => {});
  } catch {
    // Best-effort cleanup of ephemeral signaling records
  }
}

export async function declineIncomingCall(callId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'calls', callId), {
      status: 'declined',
      updatedAt: serverTimestamp(),
    });
    setTimeout(() => {
      cleanupCallDocuments(callId);
    }, 1500);
  } catch {
    await cleanupCallDocuments(callId);
  }
}

export async function startOutgoingCall(params: {
  caller: UserProfile;
  callee: Pick<UserProfile, 'uid' | 'username' | 'displayName' | 'avatarUrl'>;
  type: CallType;
  onRemoteStream: (stream: MediaStream) => void;
  onStatusChange: (status: 'ringing' | 'connecting' | 'connected' | 'declined' | 'ended') => void;
  onError: (msg: string) => void;
}): Promise<ActiveCallController> {
  const localStream = await getLocalMediaStream(params.type);
  const pc = new RTCPeerConnection(RTC_CONFIG);
  const remoteStream = new MediaStream();

  localStream.getTracks().forEach((track) => {
    pc.addTrack(track, localStream);
  });

  pc.ontrack = (event) => {
    event.streams[0]?.getTracks().forEach((track) => {
      remoteStream.addTrack(track);
    });
    params.onRemoteStream(remoteStream);
  };

  const callRef = doc(collection(db, 'calls'));
  const callId = callRef.id;
  const callerCandidatesRef = collection(db, 'calls', callId, 'callerCandidates');
  const calleeCandidatesRef = collection(db, 'calls', callId, 'calleeCandidates');

  const pendingIce: RTCIceCandidateInit[] = [];
  const outgoingIceBuffer: Array<{ candidate: string; sdpMid: string; sdpMLineIndex: number }> = [];
  let callDocCreated = false;
  let remoteDescSet = false;
  let cleaned = false;
  let disconnectTimer: number | null = null;
  let unsubCall: Unsubscribe | null = null;
  let unsubCandidates: Unsubscribe | null = null;

  const clearDisconnectTimer = () => {
    if (disconnectTimer !== null) {
      window.clearTimeout(disconnectTimer);
      disconnectTimer = null;
    }
  };

  const cleanup = async (deleteDocs = true) => {
    if (cleaned) return;
    cleaned = true;
    clearDisconnectTimer();
    unsubCall?.();
    unsubCandidates?.();
    localStream.getTracks().forEach((t) => t.stop());
    try {
      pc.close();
    } catch {
      // Ignore already-closed PC
    }
    if (deleteDocs && callDocCreated) {
      await updateDoc(callRef, {
        status: 'ended',
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      setTimeout(() => {
        cleanupCallDocuments(callId);
      }, 1500);
    }
  };

  const writeCallerCandidate = (payload: { candidate: string; sdpMid: string; sdpMLineIndex: number }) => {
    addDoc(callerCandidatesRef, {
      ...payload,
      createdAt: serverTimestamp(),
    }).catch((err) => {
      console.warn('Failed to publish caller ICE candidate:', err);
    });
  };

  pc.onicecandidate = (event) => {
    if (!event.candidate || cleaned) return;
    const payload = {
      candidate: event.candidate.candidate.slice(0, 2000),
      sdpMid: (event.candidate.sdpMid || '').slice(0, 64),
      sdpMLineIndex: Math.min(100, Math.max(0, event.candidate.sdpMLineIndex ?? 0)),
    };
    if (callDocCreated) {
      writeCallerCandidate(payload);
    } else {
      outgoingIceBuffer.push(payload);
    }
  };

  const handleState = (state: RTCPeerConnectionState | RTCIceConnectionState) => {
    if (cleaned) return;
    if (state === 'connected' || state === 'completed') {
      clearDisconnectTimer();
      params.onStatusChange('connected');
    } else if (state === 'connecting' || state === 'checking') {
      clearDisconnectTimer();
      if (remoteDescSet) params.onStatusChange('connecting');
    } else if (state === 'disconnected') {
      // Brief network hiccups happen often on Wi-Fi/mobile; wait before tearing down
      clearDisconnectTimer();
      disconnectTimer = window.setTimeout(() => {
        if (!cleaned && (pc.connectionState === 'disconnected' || pc.iceConnectionState === 'disconnected')) {
          params.onStatusChange('ended');
          cleanup(true);
        }
      }, 6000);
    } else if (state === 'failed') {
      clearDisconnectTimer();
      params.onError('Could not connect audio/video directly between both networks.');
      cleanup(true);
    }
  };

  pc.onconnectionstatechange = () => handleState(pc.connectionState);
  pc.oniceconnectionstatechange = () => handleState(pc.iceConnectionState);

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);

  try {
    await setDoc(callRef, {
      id: callId,
      callerId: params.caller.uid,
      callerUsername: safeUsername(params.caller.username),
      callerDisplayName: safeDisplayName(params.caller),
      callerAvatarUrl: safeAvatarUrl(params.caller.avatarUrl),
      calleeId: params.callee.uid,
      calleeUsername: safeUsername(params.callee.username),
      calleeDisplayName: safeDisplayName(params.callee),
      calleeAvatarUrl: safeAvatarUrl(params.callee.avatarUrl),
      participantIds: [params.caller.uid, params.callee.uid],
      type: params.type,
      status: 'ringing',
      offer: {
        type: 'offer',
        sdp: (offer.sdp || '').slice(0, 32000),
      },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    localStream.getTracks().forEach((t) => t.stop());
    try {
      pc.close();
    } catch {
      // Ignore
    }
    const msg = err instanceof Error && err.message.includes('permission')
      ? 'Call could not be placed. Make sure neither account has blocked the other and try again.'
      : 'Could not reach the call server. Please check your connection and try again.';
    throw new Error(msg);
  }

  callDocCreated = true;
  void sendEmailNotification({ type: 'call', callId });
  for (const buffered of outgoingIceBuffer.splice(0)) {
    writeCallerCandidate(buffered);
  }

  params.onStatusChange('ringing');

  unsubCall = onSnapshot(
    callRef,
    async (snap) => {
      if (cleaned) return;
      if (!snap.exists()) {
        params.onStatusChange('ended');
        await cleanup(false);
        return;
      }
      const data = snap.data() as CallSession;
      if (data.status === 'declined') {
        params.onStatusChange('declined');
        await cleanup(false);
        return;
      }
      if (data.status === 'ended') {
        params.onStatusChange('ended');
        await cleanup(false);
        return;
      }
      if (!remoteDescSet && data.answer?.sdp) {
        try {
          remoteDescSet = true;
          params.onStatusChange('connecting');
          await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
          for (const cand of pendingIce.splice(0)) {
            await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          }
        } catch {
          params.onError('Could not establish audio/video connection.');
        }
      }
    },
    () => {
      if (!cleaned) params.onError('Call signaling connection lost.');
    },
  );

  unsubCandidates = onSnapshot(
    calleeCandidatesRef,
    (snap) => {
      if (cleaned) return;
      snap.docChanges().forEach((change) => {
        if (change.type === 'added') {
          const c = change.doc.data();
          const ice: RTCIceCandidateInit = {
            candidate: c.candidate,
            sdpMid: c.sdpMid || null,
            sdpMLineIndex: typeof c.sdpMLineIndex === 'number' ? c.sdpMLineIndex : null,
          };
          if (remoteDescSet) {
            pc.addIceCandidate(new RTCIceCandidate(ice)).catch(() => {});
          } else {
            pendingIce.push(ice);
          }
        }
      });
    },
    () => {},
  );

  return {
    callId,
    peerConnection: pc,
    localStream,
    cleanup,
  };
}

export async function answerIncomingCall(params: {
  call: CallSession;
  onRemoteStream: (stream: MediaStream) => void;
  onStatusChange: (status: 'connecting' | 'connected' | 'ended') => void;
  onError: (msg: string) => void;
}): Promise<ActiveCallController> {
  const localStream = await getLocalMediaStream(params.call.type);
  const pc = new RTCPeerConnection(RTC_CONFIG);
  const remoteStream = new MediaStream();

  localStream.getTracks().forEach((track) => {
    pc.addTrack(track, localStream);
  });

  pc.ontrack = (event) => {
    event.streams[0]?.getTracks().forEach((track) => {
      remoteStream.addTrack(track);
    });
    params.onRemoteStream(remoteStream);
  };

  const callId = params.call.id;
  const callRef = doc(db, 'calls', callId);
  const callerCandidatesRef = collection(db, 'calls', callId, 'callerCandidates');
  const calleeCandidatesRef = collection(db, 'calls', callId, 'calleeCandidates');

  let cleaned = false;
  let disconnectTimer: number | null = null;
  let unsubCall: Unsubscribe | null = null;
  let unsubCandidates: Unsubscribe | null = null;
  const pendingIce: RTCIceCandidateInit[] = [];
  let remoteDescSet = false;

  const clearDisconnectTimer = () => {
    if (disconnectTimer !== null) {
      window.clearTimeout(disconnectTimer);
      disconnectTimer = null;
    }
  };

  const cleanup = async (deleteDocs = true) => {
    if (cleaned) return;
    cleaned = true;
    clearDisconnectTimer();
    unsubCall?.();
    unsubCandidates?.();
    localStream.getTracks().forEach((t) => t.stop());
    try {
      pc.close();
    } catch {
      // Ignore
    }
    if (deleteDocs) {
      await updateDoc(callRef, {
        status: 'ended',
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      setTimeout(() => {
        cleanupCallDocuments(callId);
      }, 1500);
    }
  };

  pc.onicecandidate = (event) => {
    if (!event.candidate || cleaned) return;
    addDoc(calleeCandidatesRef, {
      candidate: event.candidate.candidate.slice(0, 2000),
      sdpMid: (event.candidate.sdpMid || '').slice(0, 64),
      sdpMLineIndex: Math.min(100, Math.max(0, event.candidate.sdpMLineIndex ?? 0)),
      createdAt: serverTimestamp(),
    }).catch((err) => {
      console.warn('Failed to publish callee ICE candidate:', err);
    });
  };

  const handleState = (state: RTCPeerConnectionState | RTCIceConnectionState) => {
    if (cleaned) return;
    if (state === 'connected' || state === 'completed') {
      clearDisconnectTimer();
      params.onStatusChange('connected');
    } else if (state === 'connecting' || state === 'checking') {
      clearDisconnectTimer();
      params.onStatusChange('connecting');
    } else if (state === 'disconnected') {
      clearDisconnectTimer();
      disconnectTimer = window.setTimeout(() => {
        if (!cleaned && (pc.connectionState === 'disconnected' || pc.iceConnectionState === 'disconnected')) {
          params.onStatusChange('ended');
          cleanup(true);
        }
      }, 6000);
    } else if (state === 'failed') {
      clearDisconnectTimer();
      params.onError('Could not connect audio/video directly between both networks.');
      cleanup(true);
    }
  };

  pc.onconnectionstatechange = () => handleState(pc.connectionState);
  pc.oniceconnectionstatechange = () => handleState(pc.iceConnectionState);

  // Confirm the caller hasn't already hung up while the permission prompt was open
  const latestSnap = await getDoc(callRef).catch(() => null);
  if (!latestSnap || !latestSnap.exists()) {
    await cleanup(false);
    throw new Error('The caller ended this call before it could be answered.');
  }
  const latestData = latestSnap.data() as CallSession;
  if (latestData.status === 'ended' || latestData.status === 'declined') {
    await cleanup(false);
    throw new Error('The caller already ended this call.');
  }

  params.onStatusChange('connecting');
  await pc.setRemoteDescription(new RTCSessionDescription(latestData.offer));
  remoteDescSet = true;

  for (const cand of pendingIce.splice(0)) {
    await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
  }

  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);

  await updateDoc(callRef, {
    status: 'answered',
    answer: {
      type: 'answer',
      sdp: (answer.sdp || '').slice(0, 32000),
    },
    updatedAt: serverTimestamp(),
  });

  unsubCandidates = onSnapshot(
    callerCandidatesRef,
    (snap) => {
      if (cleaned) return;
      snap.docChanges().forEach((change) => {
        if (change.type === 'added') {
          const c = change.doc.data();
          const ice: RTCIceCandidateInit = {
            candidate: c.candidate,
            sdpMid: c.sdpMid || null,
            sdpMLineIndex: typeof c.sdpMLineIndex === 'number' ? c.sdpMLineIndex : null,
          };
          if (remoteDescSet) {
            pc.addIceCandidate(new RTCIceCandidate(ice)).catch(() => {});
          } else {
            pendingIce.push(ice);
          }
        }
      });
    },
    () => {},
  );

  unsubCall = onSnapshot(
    callRef,
    async (snap) => {
      if (cleaned) return;
      if (!snap.exists() || (snap.data() as CallSession).status === 'ended') {
        params.onStatusChange('ended');
        await cleanup(false);
      }
    },
    () => {
      if (!cleaned) params.onError('Call signaling connection lost.');
    },
  );

  return {
    callId,
    peerConnection: pc,
    localStream,
    cleanup,
  };
}

/** Plays a soft gentle ringtone pulse using Web Audio API (no external audio assets needed). */
export function startRingtone(mode: 'incoming' | 'outgoing'): () => void {
  let ctx: AudioContext | null = null;
  let timer: number | null = null;
  let stopped = false;

  const playPulse = () => {
    if (stopped) return;
    try {
      if (!ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        ctx = new AudioCtx();
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      if (mode === 'incoming') {
        osc.frequency.setValueAtTime(523.25, now); // C5
        osc.frequency.setValueAtTime(659.25, now + 0.18); // E5
      } else {
        osc.frequency.setValueAtTime(440, now);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.05, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.48);
    } catch {
      // Ignore browser autoplay restrictions silently
    }
  };

  playPulse();
  timer = window.setInterval(playPulse, mode === 'incoming' ? 2200 : 2800);

  return () => {
    stopped = true;
    if (timer !== null) window.clearInterval(timer);
    if (ctx) {
      ctx.close().catch(() => {});
    }
  };
}
