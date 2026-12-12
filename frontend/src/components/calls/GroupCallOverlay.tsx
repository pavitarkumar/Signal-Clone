"use client";

import { useEffect, useRef, useState } from "react";
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Users,
  Video,
  VideoOff,
  Volume2,
} from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import type { GroupCallSessionView, PeerMediaState } from "@/hooks/useGroupCall";
import { formatCallDuration } from "@/lib/webrtc";
import type { GroupCallParticipantData, GroupCallRingData } from "@/types/chat";

interface GroupCallOverlayProps {
  currentUserId: number;
  incomingRing: GroupCallRingData | null;
  session: GroupCallSessionView | null;
  localStream: MediaStream | null;
  peerMedia: Record<number, PeerMediaState>;
  onAcceptRing: () => void;
  onDeclineRing: () => void;
  onLeave: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
}

function RemoteAudioSink({
  stream,
  onBlocked,
}: {
  stream: MediaStream | null;
  onBlocked: () => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.muted = false;
    el.volume = 1;
    el.srcObject = stream;
    if (stream) {
      void el.play().catch(() => onBlocked());
    }
  }, [stream, onBlocked]);

  return <audio ref={audioRef} autoPlay playsInline className="hidden" />;
}

function ParticipantTile({
  participant,
  isSelf,
  videoStream,
  hasVideo,
  onBlockedAudio,
  audioStream,
}: {
  participant: GroupCallParticipantData;
  isSelf: boolean;
  videoStream: MediaStream | null;
  hasVideo: boolean;
  audioStream: MediaStream | null;
  onBlockedAudio: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = hasVideo ? videoStream : null;
    if (hasVideo && videoStream) {
      void el.play().catch(() => {});
    }
  }, [videoStream, hasVideo]);

  const showVideo = hasVideo && !participant.camera_off && videoStream !== null;

  return (
    <div className="relative rounded-2xl overflow-hidden bg-[#1a1d24] border border-white/10 flex flex-col items-center justify-center min-h-[140px] h-full w-full">
      {!isSelf && <RemoteAudioSink stream={audioStream} onBlocked={onBlockedAudio} />}

      {showVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`h-full w-full object-cover ${isSelf ? "-scale-x-100" : ""}`}
        />
      ) : (
        <div className="flex flex-col items-center justify-center p-3 text-center">
          <Avatar
            name={participant.display_name}
            src={participant.avatar_url}
            size="lg"
            className="!h-16 !w-16 sm:!h-20 sm:!w-20 !text-xl ring-2 ring-white/15"
          />
        </div>
      )}

      <div className="absolute inset-x-0 bottom-0 px-2.5 py-2 bg-gradient-to-t from-black/75 via-black/35 to-transparent flex items-center justify-between gap-1.5">
        <span className="text-xs font-medium text-white truncate">
          {isSelf ? `${participant.display_name} (You)` : participant.display_name}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {participant.muted && (
            <span
              aria-label={`${participant.display_name} muted`}
              className="h-5 w-5 rounded-full bg-red-600/90 flex items-center justify-center text-white"
            >
              <MicOff className="h-3 w-3" />
            </span>
          )}
          {participant.camera_off && (
            <span
              aria-label={`${participant.display_name} camera off`}
              className="h-5 w-5 rounded-full bg-white/20 flex items-center justify-center text-white"
            >
              <VideoOff className="h-3 w-3" />
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

function gridClassForCount(count: number): string {
  if (count <= 1) return "grid-cols-1 max-w-md mx-auto w-full";
  if (count === 2) return "grid-cols-1 sm:grid-cols-2";
  if (count <= 4) return "grid-cols-2";
  return "grid-cols-2 md:grid-cols-3";
}

export function GroupCallOverlay({
  currentUserId,
  incomingRing,
  session,
  localStream,
  peerMedia,
  onAcceptRing,
  onDeclineRing,
  onLeave,
  onToggleMute,
  onToggleCamera,
}: GroupCallOverlayProps) {
  const [audioBlocked, setAudioBlocked] = useState(false);

  if (!session && !incomingRing) return null;

  if (!session && incomingRing) {
    const isVideo = incomingRing.call_type === "video";
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Incoming group call in ${incomingRing.group_title}`}
        className="fixed inset-0 h-[100dvh] z-50 flex flex-col justify-between bg-[#111318] text-white px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:p-8 select-none"
      >
        <div className="text-center sm:text-left">
          <p className="text-xs font-medium uppercase tracking-wider text-white/70">
            Incoming group {isVideo ? "video" : "voice"} call
          </p>
        </div>

        <div className="flex flex-col items-center text-center">
          <div className="relative">
            <Avatar
              name={incomingRing.group_title}
              src={incomingRing.caller_avatar_url}
              size="xl"
              className="!h-28 !w-28 !text-4xl ring-4 ring-white/15"
            />
            <span className="absolute -inset-2 rounded-full border-2 border-emerald-400/60 animate-ping pointer-events-none" />
          </div>
          <h2 className="mt-5 text-2xl font-semibold tracking-tight">{incomingRing.group_title}</h2>
          <p className="mt-1.5 text-sm text-white/75">
            Started by {incomingRing.caller_name}
          </p>
        </div>

        <div className="flex items-center justify-center gap-8 pb-3">
          <button
            type="button"
            onClick={onDeclineRing}
            aria-label="Decline group call"
            className="h-16 w-16 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <PhoneOff className="h-7 w-7" />
          </button>
          <button
            type="button"
            onClick={onAcceptRing}
            aria-label="Join group call"
            className="h-16 w-16 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white flex items-center justify-center shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            {isVideo ? <Video className="h-7 w-7" /> : <Phone className="h-7 w-7" />}
          </button>
        </div>
      </div>
    );
  }

  if (!session) return null;

  const isFull = session.participants.length >= session.maxParticipants;

  async function handleUnblockAudio() {
    const els = document.querySelectorAll<HTMLAudioElement>("audio");
    for (const el of els) {
      try {
        el.muted = false;
        await el.play();
      } catch {
        // ignore
      }
    }
    setAudioBlocked(false);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Group call in ${session.groupTitle}`}
      className="fixed inset-0 h-[100dvh] z-50 flex flex-col bg-[#111318] text-white px-3 pt-[calc(0.875rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] sm:p-6 overflow-hidden select-none"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-3 shrink-0">
        <div className="min-w-0">
          <h2 className="text-base font-semibold truncate">{session.groupTitle}</h2>
          <p className="text-xs text-white/75 flex items-center gap-2">
            <span>{formatCallDuration(session.durationSeconds)}</span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              <Users className="h-3.5 w-3.5" />
              {session.participants.length}/{session.maxParticipants}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isFull && (
            <span className="rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 px-2.5 py-1 text-[11px] font-medium">
              Call is full
            </span>
          )}
          {audioBlocked && (
            <button
              type="button"
              onClick={() => void handleUnblockAudio()}
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 rounded-full bg-amber-400 hover:bg-amber-300 text-black px-3.5 py-1.5 text-xs font-semibold shadow-md animate-pulse"
            >
              <Volume2 className="h-3.5 w-3.5" />
              <span>Tap to hear</span>
            </button>
          )}
        </div>
      </div>

      {/* Mesh participant grid (1..5 participants, mobile-safe inside 100dvh) */}
      <div
        className={`flex-1 min-h-0 grid gap-2.5 sm:gap-3 auto-rows-fr ${gridClassForCount(
          session.participants.length
        )}`}
      >
        {session.participants.map((part) => {
          const isSelf = part.user_id === currentUserId;
          const media = peerMedia[part.user_id];
          return (
            <ParticipantTile
              key={part.user_id}
              participant={
                isSelf
                  ? { ...part, muted: session.muted, camera_off: session.cameraOff }
                  : part
              }
              isSelf={isSelf}
              videoStream={isSelf ? localStream : media?.videoStream ?? null}
              hasVideo={isSelf ? session.hasLocalVideo && !session.cameraOff : media?.hasVideo ?? false}
              audioStream={isSelf ? null : media?.audioStream ?? null}
              onBlockedAudio={() => setAudioBlocked(true)}
            />
          );
        })}
      </div>

      {/* Controls */}
      <div className="flex items-center justify-center gap-5 sm:gap-6 pt-3 shrink-0">
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={session.muted ? "Unmute microphone" : "Mute microphone"}
          aria-pressed={session.muted}
          className={`h-12 w-12 sm:h-14 sm:w-14 rounded-full flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
            session.muted ? "bg-white text-black" : "bg-white/15 hover:bg-white/25 text-white"
          }`}
        >
          {session.muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </button>

        {session.hasLocalVideo && (
          <button
            type="button"
            onClick={onToggleCamera}
            aria-label={session.cameraOff ? "Turn camera on" : "Turn camera off"}
            aria-pressed={session.cameraOff}
            className={`h-12 w-12 sm:h-14 sm:w-14 rounded-full flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
              session.cameraOff ? "bg-white text-black" : "bg-white/15 hover:bg-white/25 text-white"
            }`}
          >
            {session.cameraOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
          </button>
        )}

        <button
          type="button"
          onClick={onLeave}
          aria-label="Leave group call"
          className="h-12 px-5 sm:h-14 sm:px-6 rounded-full bg-red-600 hover:bg-red-700 text-white font-semibold text-sm flex items-center gap-2 shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <PhoneOff className="h-5 w-5" />
          <span>Leave</span>
        </button>
      </div>
    </div>
  );
}
