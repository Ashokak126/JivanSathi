import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  SwitchCamera,
  Video,
  VideoOff,
} from 'lucide-react';
import { CallSession, CallType, UserProfile } from '../types/models';
import {
  ActiveCallController,
  answerIncomingCall,
  declineIncomingCall,
  startOutgoingCall,
  startRingtone,
} from '../services/callService';
import { Avatar } from './Avatar';

export interface OutgoingCallTarget {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  type: CallType;
}

interface CallOverlayProps {
  currentUser: UserProfile;
  outgoingTarget: OutgoingCallTarget | null;
  incomingCall: CallSession | null;
  acceptedCall: CallSession | null;
  onAcceptCall: (call: CallSession) => void;
  onClose: () => void;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const CallOverlay: React.FC<CallOverlayProps> = ({
  currentUser,
  outgoingTarget,
  incomingCall,
  acceptedCall,
  onAcceptCall,
  onClose,
}) => {
  const [phase, setPhase] = useState<
    'idle' | 'incoming' | 'ringing' | 'connecting' | 'connected' | 'declined' | 'ended' | 'error'
  >('idle');
  const [callType, setCallType] = useState<CallType>('audio');
  const [errorMsg, setErrorMsg] = useState('');
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [elapsed, setElapsed] = useState(0);
  const [retryCount, setRetryCount] = useState(0);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const controllerRef = useRef<ActiveCallController | null>(null);
  const stopToneRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<number | null>(null);
  const noAnswerTimerRef = useRef<number | null>(null);

  const activeIncoming = acceptedCall || incomingCall;

  const peer = outgoingTarget
    ? outgoingTarget
    : activeIncoming
      ? {
          uid: activeIncoming.callerId,
          username: activeIncoming.callerUsername,
          displayName: activeIncoming.callerDisplayName,
          avatarUrl: activeIncoming.callerAvatarUrl,
        }
      : null;

  const stopRing = () => {
    stopToneRef.current?.();
    stopToneRef.current = null;
  };

  const clearNoAnswerTimer = () => {
    if (noAnswerTimerRef.current !== null) {
      window.clearTimeout(noAnswerTimerRef.current);
      noAnswerTimerRef.current = null;
    }
  };

  const attachLocalStream = (stream: MediaStream) => {
    localStreamRef.current = stream;
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
      localVideoRef.current.play().catch(() => {});
    }
  };

  const attachRemoteStream = (stream: MediaStream) => {
    remoteStreamRef.current = stream;
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = stream;
      remoteVideoRef.current.play().catch(() => {});
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = stream;
      remoteAudioRef.current.play().catch(() => {});
    }
  };

  // Re-attach live streams whenever media elements mount/change across call phases
  useEffect(() => {
    if (localStreamRef.current && localVideoRef.current && localVideoRef.current.srcObject !== localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
      localVideoRef.current.play().catch(() => {});
    }
    if (remoteStreamRef.current && remoteVideoRef.current && remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
      remoteVideoRef.current.play().catch(() => {});
    }
    if (remoteStreamRef.current && remoteAudioRef.current && remoteAudioRef.current.srcObject !== remoteStreamRef.current) {
      remoteAudioRef.current.srcObject = remoteStreamRef.current;
      remoteAudioRef.current.play().catch(() => {});
    }
  }, [phase, callType]);

  // Start outgoing call automatically when outgoingTarget is provided.
  // Deferring via setTimeout(..., 0) prevents React StrictMode from creating a phantom duplicate call.
  useEffect(() => {
    if (!outgoingTarget) return;
    let cancelled = false;
    setCallType(outgoingTarget.type);
    setMuted(false);
    setCameraOff(false);
    setElapsed(0);
    setErrorMsg('');
    setPhase('ringing');

    const kickOffTimer = window.setTimeout(() => {
      if (cancelled) return;
      stopToneRef.current = startRingtone('outgoing');
      noAnswerTimerRef.current = window.setTimeout(() => {
        if (cancelled) return;
        stopRing();
        setErrorMsg(`${outgoingTarget.displayName} did not answer.`);
        setPhase('error');
        controllerRef.current?.cleanup(true);
        controllerRef.current = null;
      }, 45_000);

      startOutgoingCall({
        caller: currentUser,
        callee: outgoingTarget,
        type: outgoingTarget.type,
        onRemoteStream: attachRemoteStream,
        onStatusChange: (status) => {
          if (cancelled) return;
          if (status === 'connecting' || status === 'connected' || status === 'declined' || status === 'ended') {
            stopRing();
            clearNoAnswerTimer();
          }
          setPhase(status);
          if (status === 'declined' || status === 'ended') {
            setTimeout(() => {
              if (!cancelled) onClose();
            }, 1200);
          }
        },
        onError: (msg) => {
          if (cancelled) return;
          stopRing();
          clearNoAnswerTimer();
          setErrorMsg(msg);
          setPhase('error');
        },
      })
        .then((ctrl) => {
          if (cancelled) {
            ctrl.cleanup(true);
            return;
          }
          controllerRef.current = ctrl;
          attachLocalStream(ctrl.localStream);
        })
        .catch((err) => {
          if (cancelled) return;
          stopRing();
          clearNoAnswerTimer();
          setErrorMsg(err instanceof Error ? err.message : 'Unable to start call.');
          setPhase('error');
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(kickOffTimer);
      stopRing();
      clearNoAnswerTimer();
      controllerRef.current?.cleanup(true);
      controllerRef.current = null;
    };
  }, [outgoingTarget?.uid, outgoingTarget?.type, retryCount]);

  // Incoming call prompt (only while ringing and NOT yet accepted)
  useEffect(() => {
    if (!incomingCall || acceptedCall || outgoingTarget) return;
    setCallType(incomingCall.type);
    setMuted(false);
    setCameraOff(false);
    setElapsed(0);
    setErrorMsg('');
    setPhase('incoming');
    stopToneRef.current = startRingtone('incoming');

    return () => {
      stopRing();
    };
  }, [incomingCall?.id, Boolean(acceptedCall), Boolean(outgoingTarget)]);

  // Cleanup when the overlay is completely dismissed (no outgoing, incoming, or accepted call)
  useEffect(() => {
    if (!outgoingTarget && !incomingCall && !acceptedCall) {
      stopRing();
      clearNoAnswerTimer();
      controllerRef.current?.cleanup(false);
      controllerRef.current = null;
      localStreamRef.current = null;
      remoteStreamRef.current = null;
      setPhase('idle');
    }
  }, [Boolean(outgoingTarget), Boolean(incomingCall), Boolean(acceptedCall)]);

  // Live duration counter while connected
  useEffect(() => {
    if (phase === 'connected') {
      timerRef.current = window.setInterval(() => setElapsed((s) => s + 1), 1000);
    } else if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [phase]);

  const handleAcceptIncoming = async () => {
    const targetCall = acceptedCall || incomingCall;
    if (!targetCall) return;
    stopRing();
    onAcceptCall(targetCall);
    setCallType(targetCall.type);
    setMuted(false);
    setCameraOff(false);
    setElapsed(0);
    setErrorMsg('');
    setPhase('connecting');
    try {
      const ctrl = await answerIncomingCall({
        call: targetCall,
        onRemoteStream: attachRemoteStream,
        onStatusChange: (status) => {
          setPhase(status);
          if (status === 'ended') {
            setTimeout(() => onClose(), 1000);
          }
        },
        onError: (msg) => {
          setErrorMsg(msg);
          setPhase('error');
        },
      });
      controllerRef.current = ctrl;
      attachLocalStream(ctrl.localStream);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to answer call.');
      setPhase('error');
    }
  };

  const handleDeclineIncoming = async () => {
    stopRing();
    if (incomingCall) {
      await declineIncomingCall(incomingCall.id);
    }
    onClose();
  };

  const handleHangup = async () => {
    stopRing();
    clearNoAnswerTimer();
    const ctrl = controllerRef.current;
    controllerRef.current = null;
    if (ctrl) {
      await ctrl.cleanup(true);
    } else if (acceptedCall) {
      await declineIncomingCall(acceptedCall.id);
    } else if (incomingCall && phase === 'incoming') {
      await declineIncomingCall(incomingCall.id);
    }
    onClose();
  };

  const toggleMute = () => {
    const stream = controllerRef.current?.localStream;
    if (!stream) return;
    const next = !muted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMuted(next);
  };

  const toggleCamera = () => {
    const stream = controllerRef.current?.localStream;
    if (!stream) return;
    const next = !cameraOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    setCameraOff(next);
  };

  const handleSwitchCamera = async () => {
    const ctrl = controllerRef.current;
    if (!ctrl || callType !== 'video') return;
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextMode },
      });
      const newVideoTrack = nextStream.getVideoTracks()[0];
      if (!newVideoTrack) return;
      const sender = ctrl.peerConnection
        .getSenders()
        .find((s) => s.track && s.track.kind === 'video');
      if (sender) {
        await sender.replaceTrack(newVideoTrack);
      }
      ctrl.localStream.getVideoTracks().forEach((old) => {
        ctrl.localStream.removeTrack(old);
        old.stop();
      });
      ctrl.localStream.addTrack(newVideoTrack);
      attachLocalStream(ctrl.localStream);
      setFacingMode(nextMode);
      setCameraOff(false);
    } catch {
      // Device likely has only one camera
    }
  };

  if (!peer || phase === 'idle') return null;

  // Compact incoming call modal banner
  if (phase === 'incoming') {
    return (
      <div className="fixed inset-x-0 top-4 z-[80] px-4 flex justify-center pointer-events-none">
        <div className="pointer-events-auto w-full max-w-sm rounded-3xl bg-[#0D1326]/95 backdrop-blur-xl border border-violet-500/35 shadow-2xl shadow-violet-950/60 p-4 text-white">
          <div className="flex items-center gap-3.5">
            <div className="relative">
              <span className="absolute inset-0 rounded-full bg-violet-500/40 animate-ping" />
              <Avatar src={peer.avatarUrl} name={peer.displayName} size="md" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-violet-300 uppercase tracking-wider">
                Incoming {callType === 'video' ? 'Video' : 'Audio'} Call
              </p>
              <p className="font-display text-base font-bold truncate">{peer.displayName}</p>
              <p className="text-xs text-slate-400 truncate">@{peer.username}</p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleDeclineIncoming}
              className="min-h-[46px] rounded-2xl bg-rose-600 hover:bg-rose-500 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <PhoneOff className="h-4 w-4" />
              <span>Decline</span>
            </button>
            <button
              type="button"
              onClick={handleAcceptIncoming}
              className="min-h-[46px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              {callType === 'video' ? <Video className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
              <span>Accept</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const statusLabel =
    phase === 'ringing'
      ? 'Ringing...'
      : phase === 'connecting'
        ? 'Connecting...'
        : phase === 'connected'
          ? formatDuration(elapsed)
          : phase === 'declined'
            ? 'Call declined'
            : phase === 'ended'
              ? 'Call ended'
              : 'Call unavailable';

  return (
    <div className="fixed inset-0 z-[80] bg-[#060913] text-white flex flex-col justify-between overflow-hidden">
      {/* Hidden audio element ensures remote audio plays reliably for audio calls */}
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {callType === 'video' ? (
        <>
          {/* Full-screen remote video */}
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
              phase === 'connected' ? 'opacity-100' : 'opacity-25'
            }`}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-transparent to-black/80 pointer-events-none" />

          {/* Local PiP preview */}
          <div className="absolute top-20 right-4 z-20 w-28 sm:w-36 aspect-[3/4] rounded-2xl overflow-hidden bg-slate-900 border border-white/20 shadow-2xl">
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className={`h-full w-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''} ${
                cameraOff ? 'opacity-0' : 'opacity-100'
              }`}
            />
            {cameraOff && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-900 text-slate-400">
                <VideoOff className="h-6 w-6" />
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(124,58,237,0.32),_rgba(8,12,24,0.98)_60%)] pointer-events-none" />
      )}

      {/* Top identity bar */}
      <header className="relative z-10 px-6 pt-10 pb-4 text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">
          JivanSathi {callType === 'video' ? 'Video' : 'Voice'}
        </p>
        <h2 className="mt-1 font-display text-2xl font-bold">{peer.displayName}</h2>
        <p className="mt-1 text-sm font-mono-nums text-slate-300">{statusLabel}</p>
      </header>

      {/* Center avatar for audio calls or pre-connect states */}
      {(callType === 'audio' || phase !== 'connected') && (
        <div className="relative z-10 flex flex-col items-center justify-center flex-1 px-6">
          <div className="relative flex items-center justify-center">
            {(phase === 'ringing' || phase === 'connecting') && (
              <>
                <span className="absolute h-44 w-44 rounded-full border border-violet-400/35 animate-ping" />
                <span className="absolute h-36 w-36 rounded-full bg-violet-500/20 animate-pulse" />
              </>
            )}
            <div className="relative rounded-full p-1.5 bg-gradient-to-tr from-violet-500 to-sky-400 shadow-2xl shadow-violet-900/50">
              <Avatar src={peer.avatarUrl} name={peer.displayName} size="xl" />
            </div>
          </div>

          {phase === 'error' && errorMsg && (
            <div className="mt-6 max-w-sm rounded-2xl bg-rose-500/15 border border-rose-500/35 px-4 py-3.5 text-center space-y-3">
              <p className="text-xs text-rose-200 leading-relaxed">{errorMsg}</p>
              <div className="flex items-center justify-center gap-2">
                {outgoingTarget && (
                  <button
                    type="button"
                    onClick={() => setRetryCount((c) => c + 1)}
                    className="min-h-[38px] px-4 rounded-xl bg-white text-slate-900 text-xs font-semibold hover:bg-slate-100"
                  >
                    Try Again
                  </button>
                )}
                {activeIncoming && !outgoingTarget && (
                  <button
                    type="button"
                    onClick={handleAcceptIncoming}
                    className="min-h-[38px] px-4 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500"
                  >
                    Retry Answer
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Controls dock */}
      <footer className="relative z-10 px-6 pb-10 pt-4 pb-safe flex items-center justify-center gap-4">
        {phase !== 'error' && (
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
            className={`h-14 w-14 rounded-full flex items-center justify-center transition-colors backdrop-blur-md border ${
              muted
                ? 'bg-white text-slate-900 border-white'
                : 'bg-white/15 hover:bg-white/25 text-white border-white/20'
            }`}
          >
            {muted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
          </button>
        )}

        {callType === 'video' && phase !== 'error' && (
          <>
            <button
              type="button"
              onClick={toggleCamera}
              aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}
              className={`h-14 w-14 rounded-full flex items-center justify-center transition-colors backdrop-blur-md border ${
                cameraOff
                  ? 'bg-white text-slate-900 border-white'
                  : 'bg-white/15 hover:bg-white/25 text-white border-white/20'
              }`}
            >
              {cameraOff ? <VideoOff className="h-6 w-6" /> : <Video className="h-6 w-6" />}
            </button>
            <button
              type="button"
              onClick={handleSwitchCamera}
              aria-label="Switch camera"
              className="h-14 w-14 rounded-full bg-white/15 hover:bg-white/25 text-white border border-white/20 flex items-center justify-center backdrop-blur-md transition-colors"
            >
              <SwitchCamera className="h-6 w-6" />
            </button>
          </>
        )}

        <button
          type="button"
          onClick={handleHangup}
          aria-label="End call"
          className="h-14 w-16 rounded-full bg-rose-600 hover:bg-rose-500 text-white shadow-xl shadow-rose-900/50 flex items-center justify-center transition-colors"
        >
          <PhoneOff className="h-6 w-6" />
        </button>
      </footer>
    </div>
  );
};
