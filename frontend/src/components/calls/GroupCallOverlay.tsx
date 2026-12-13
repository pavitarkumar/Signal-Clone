"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutGrid,
  Link2,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  SlidersHorizontal,
  SwitchCamera,
  UserMinus,
  Users,
  Video,
  VideoOff,
  Volume2,
  WifiOff,
} from "lucide-react";
import { DevicePickerPopover } from "@/components/calls/DevicePickerPopover";
import { VideoSurface } from "@/components/calls/VideoSurface";
import { Avatar } from "@/components/ui/Avatar";
import { useAudioActivity } from "@/hooks/useAudioActivity";
import { useCallControls } from "@/hooks/useCallControls";
import type { GroupCallSessionView, PeerMediaState } from "@/hooks/useGroupCall";
import { useWakeLock } from "@/hooks/useWakeLock";
import { formatCallDuration, GROUP_INITIAL_VIDEO_CONSTRAINTS } from "@/lib/webrtc";
import type { GroupCallParticipantData, GroupCallRingData } from "@/types/chat";

interface GroupCallOverlayProps {
  currentUserId: number;
  incomingRing: GroupCallRingData | null;
  session: GroupCallSessionView | null;
  localStream: MediaStream | null;
  peerMedia: Record<number, PeerMediaState>;
  spotlightUserId: number | null;
  onSelectSpotlight: (userId: number | null) => void;
  onAcceptRing: () => void;
  onDeclineRing: () => void;
  onLeave: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onReplaceLocalStream: (stream: MediaStream) => void;
  onFrontCameraChange: (isFront: boolean) => void;
  getPeerConnections: () => Iterable<RTCPeerConnection>;
  onAfterCameraSwitch: () => Promise<void>;
  onRemoveParticipant?: (userId: number) => void;
  onCopyLink?: () => void;
}

const RemoteAudioSink = memo(function RemoteAudioSink({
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
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    if (stream) {
      void el.play().catch(() => onBlocked());
    }
  }, [stream, onBlocked]);

  return <audio ref={audioRef} data-call-audio="true" autoPlay playsInline className="hidden" />;
});

function tilePlacementClass(
  index: number,
  total: number,
  isSpotlightMode: boolean,
  isSpotlightTarget: boolean
): string {
  if (isSpotlightMode) {
    if (isSpotlightTarget) {
      return "fixed inset-0 h-[100dvh] w-full z-0 !rounded-none !border-0 pointer-events-auto";
    }
    return "relative z-20 w-24 h-28 sm:w-28 sm:h-36 landscape:w-28 landscape:h-20 shrink-0 shadow-xl pointer-events-auto";
  }

  if (total === 3) {
    if (index === 0) return "col-span-1 row-span-1 landscape:row-span-2";
    if (index === 2) return "col-span-2 row-span-1 landscape:col-span-1";
    return "col-span-1 row-span-1";
  }

  if (total === 5) {
    if (index < 3) return "col-span-3 row-span-1 landscape:col-span-2";
    if (index === 3) return "col-span-3 row-span-1 landscape:col-span-3";
    return "col-span-6 row-span-1 landscape:col-span-3";
  }

  return "";
}

function gridContainerClass(total: number, isSpotlightMode: boolean): string {
  if (isSpotlightMode) {
    return "absolute inset-0 z-10 flex items-end gap-2.5 overflow-x-auto touch-pan-x pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-[calc(5.25rem+env(safe-area-inset-bottom))] sm:px-5 sm:pb-24 landscape:pb-[calc(4.75rem+env(safe-area-inset-bottom))] pointer-events-none";
  }
  if (total <= 1) {
    return "flex-1 min-h-0 grid grid-cols-1 grid-rows-1 max-w-2xl mx-auto w-full gap-2.5";
  }
  if (total === 2) {
    return "flex-1 min-h-0 grid grid-cols-1 grid-rows-2 landscape:grid-cols-2 landscape:grid-rows-1 gap-2.5 w-full";
  }
  if (total === 3) {
    return "flex-1 min-h-0 grid grid-cols-2 grid-rows-2 gap-2.5 w-full";
  }
  if (total === 4) {
    return "flex-1 min-h-0 grid grid-cols-2 grid-rows-2 gap-2.5 w-full";
  }
  return "flex-1 min-h-0 grid grid-cols-6 grid-rows-3 landscape:grid-rows-2 gap-2.5 w-full";
}

const ParticipantTile = memo(function ParticipantTile({
  userId,
  label,
  avatarUrl,
  muted,
  cameraOff,
  speaking,
  isSelf,
  mirrored,
  videoStream,
  hasVideo,
  audioStream,
  spotlighted,
  blurredBackdrop,
  className,
  onTapUser,
  onBlockedAudio,
  onRemoveUser,
}: {
  userId: number;
  label: string;
  avatarUrl: string | null;
  muted: boolean;
  cameraOff: boolean;
  speaking: boolean;
  isSelf: boolean;
  mirrored: boolean;
  videoStream: MediaStream | null;
  hasVideo: boolean;
  audioStream: MediaStream | null;
  spotlighted: boolean;
  blurredBackdrop: boolean;
  className: string;
  onTapUser: (userId: number) => void;
  onBlockedAudio: () => void;
  onRemoveUser?: (userId: number) => void;
}) {
  const pointerDownRef = useRef<{ id: number; x: number; y: number; dragged: boolean } | null>(null);
  const showVideo = hasVideo && !cameraOff && videoStream !== null;

  return (
    <div
      role="button"
      tabIndex={0}
      onPointerDown={(e) => {
        pointerDownRef.current = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          dragged: false,
        };
      }}
      onPointerMove={(e) => {
        const down = pointerDownRef.current;
        if (!down || down.id !== e.pointerId) return;
        if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) {
          down.dragged = true;
        }
      }}
      onPointerCancel={() => {
        pointerDownRef.current = null;
      }}
      onClick={(e) => {
        e.stopPropagation();
        const wasDragged = pointerDownRef.current?.dragged;
        pointerDownRef.current = null;
        if (wasDragged) return;
        onTapUser(userId);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          onTapUser(userId);
        }
      }}
      aria-label={spotlighted ? `Return ${label} to grid` : `Spotlight ${label}`}
      className={`relative rounded-2xl overflow-hidden bg-[#13161f] flex flex-col items-center justify-center cursor-pointer transition-[border-color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
        spotlighted
          ? speaking
            ? "ring-2 ring-inset ring-emerald-400"
            : ""
          : speaking
            ? "border-2 border-emerald-400 shadow-[0_0_18px_rgba(52,211,153,0.45)]"
            : "border border-white/12"
      } ${className}`}
    >
      {!isSelf && <RemoteAudioSink stream={audioStream} onBlocked={onBlockedAudio} />}

      {hasVideo && (
        <div
          className={`absolute inset-0 transition-opacity duration-200 ${
            showVideo ? "opacity-100" : "opacity-0 pointer-events-none"
          }`}
        >
          <VideoSurface
            stream={videoStream}
            mirrored={mirrored}
            blurredBackdrop={blurredBackdrop}
          />
        </div>
      )}
      {!showVideo && (
        <div className="relative z-10 flex flex-col items-center justify-center p-2 text-center">
          <Avatar
            name={label}
            src={avatarUrl}
            size="lg"
            className={`${spotlighted ? "!h-24 !w-24 sm:!h-28 sm:!w-28 !text-2xl" : "!h-14 !w-14 sm:!h-20 sm:!w-20 !text-lg"} ring-2 ring-white/15`}
          />
        </div>
      )}

      {spotlighted && (
        <span className="absolute top-[calc(4.25rem+env(safe-area-inset-top))] sm:top-[4.75rem] left-[max(0.75rem,env(safe-area-inset-left))] sm:left-5 z-20 inline-flex items-center gap-1 rounded-full bg-black/60 backdrop-blur-sm px-3 py-1 text-[11px] font-medium text-white/95 border border-white/15 pointer-events-none">
          <LayoutGrid className="h-3 w-3" />
          <span>Tap for grid</span>
        </span>
      )}

      {onRemoveUser && !isSelf && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onRemoveUser(userId);
          }}
          aria-label={`Remove ${label} from call`}
          title={`Remove ${label}`}
          className={`absolute z-30 h-9 w-9 sm:h-8 sm:w-8 rounded-full bg-red-600/85 hover:bg-red-500 text-white flex items-center justify-center shadow-md border border-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
            spotlighted
              ? "top-[calc(4.25rem+env(safe-area-inset-top))] sm:top-[4.75rem] right-[max(0.75rem,env(safe-area-inset-right))] sm:right-5"
              : "top-2.5 right-2.5"
          }`}
        >
          <UserMinus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
        </button>
      )}

      <div
        className={
          spotlighted
            ? "pointer-events-none absolute left-[max(0.75rem,env(safe-area-inset-left))] sm:left-5 bottom-[calc(12.75rem+env(safe-area-inset-bottom))] sm:bottom-[15.75rem] landscape:bottom-[10.25rem] z-20 inline-flex items-center gap-2 rounded-full bg-black/60 backdrop-blur-sm border border-white/10 px-3 py-1 max-w-[calc(100%-1.5rem)]"
            : "absolute inset-x-0 bottom-0 z-20 px-2.5 py-1.5 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex items-center justify-between gap-1.5"
        }
      >
        <span className="text-xs font-medium text-white truncate">{label}</span>
        <span className="flex items-center gap-1 shrink-0">
          {muted && (
            <span
              aria-label={`${label} muted`}
              className="h-5 w-5 rounded-full bg-red-600/90 flex items-center justify-center text-white"
            >
              <MicOff className="h-3 w-3" />
            </span>
          )}
          {cameraOff && (
            <span
              aria-label={`${label} camera off`}
              className="h-5 w-5 rounded-full bg-white/20 flex items-center justify-center text-white"
            >
              <VideoOff className="h-3 w-3" />
            </span>
          )}
        </span>
      </div>
    </div>
  );
});

export function GroupCallOverlay({
  currentUserId,
  incomingRing,
  session,
  localStream,
  peerMedia,
  spotlightUserId,
  onSelectSpotlight,
  onAcceptRing,
  onDeclineRing,
  onLeave,
  onToggleMute,
  onToggleCamera,
  onReplaceLocalStream,
  onFrontCameraChange,
  getPeerConnections,
  onAfterCameraSwitch,
  onRemoveParticipant,
  onCopyLink,
}: GroupCallOverlayProps) {
  const [audioBlocked, setAudioBlocked] = useState(false);
  const bgPointerDownRef = useRef<{ id: number; x: number; y: number; dragged: boolean } | null>(
    null
  );

  const hasAnyVideo = Boolean(
    session &&
      session.callType === "video" &&
      (session.participants.some((p) => !p.camera_off) || !session.cameraOff)
  );

  useWakeLock(Boolean(session));

  const controls = useCallControls({
    active: Boolean(session),
    canAutoHide: hasAnyVideo,
    muted: session?.muted ?? false,
    cameraOff: session?.cameraOff ?? false,
    hasLocalVideo: session?.hasLocalVideo ?? false,
    isFrontCamera: session?.isFrontCamera ?? true,
    localStream,
    getPeerConnections,
    onStreamReplaced: onReplaceLocalStream,
    onFrontCameraChange,
    videoConstraints: GROUP_INITIAL_VIDEO_CONSTRAINTS,
    afterVideoSwitch: onAfterCameraSwitch,
  });

  const participants = session?.participants;
  const sessionMuted = session?.muted ?? false;

  const audioSources = useMemo(() => {
    if (!participants) return [];
    return participants.map((p) => ({
      userId: p.user_id,
      stream: p.user_id === currentUserId ? localStream : peerMedia[p.user_id]?.audioStream ?? null,
      muted: p.user_id === currentUserId ? sessionMuted : p.muted,
    }));
  }, [participants, sessionMuted, currentUserId, localStream, peerMedia]);

  const speaking = useAudioActivity(Boolean(session), audioSources);

  // Disambiguate colliding display names cleanly without mutating server names
  const nameCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (!participants) return counts;
    for (const p of participants) {
      const key = p.display_name.trim().toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [participants]);

  const showControls = controls.showControls;
  const participantCount = participants?.length ?? 0;

  const handleTileTap = useCallback(
    (uid: number) => {
      showControls();
      if (participantCount > 1) {
        onSelectSpotlight(uid);
      }
    },
    [showControls, participantCount, onSelectSpotlight]
  );

  const handleBlockedAudio = useCallback(() => {
    setAudioBlocked(true);
  }, []);

  function participantLabel(p: GroupCallParticipantData): string {
    if (p.user_id === currentUserId) return `${p.display_name} (You)`;
    const count = nameCounts.get(p.display_name.trim().toLowerCase()) ?? 1;
    if (count > 1 && p.username) {
      return `${p.display_name} (@${p.username})`;
    }
    return p.display_name;
  }

  if (!session && !incomingRing) return null;

  if (!session && incomingRing) {
    const isVideo = incomingRing.call_type === "video";
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Incoming group call in ${incomingRing.group_title}`}
        className="fixed inset-0 h-[100dvh] z-50 flex flex-col justify-between bg-[#0c0e13] text-white px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:p-8 select-none"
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
          <p className="mt-1.5 text-sm text-white/75">Started by {incomingRing.caller_name}</p>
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
  const effectiveSpotlightId =
    session.participants.length > 1 &&
    spotlightUserId !== null &&
    session.participants.some((p) => p.user_id === spotlightUserId)
      ? spotlightUserId
      : null;
  const isSpotlightMode = effectiveSpotlightId !== null;
  const chromeVisible = !hasAnyVideo || isSpotlightMode || controls.deviceMenuOpen || controls.controlsVisible;

  async function handleUnblockAudio() {
    const els = document.querySelectorAll<HTMLAudioElement>('audio[data-call-audio="true"]');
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
      onPointerDown={(e) => {
        bgPointerDownRef.current = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          dragged: false,
        };
      }}
      onPointerMove={(e) => {
        const down = bgPointerDownRef.current;
        if (!down || down.id !== e.pointerId) return;
        if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) {
          down.dragged = true;
        }
      }}
      onPointerCancel={() => {
        bgPointerDownRef.current = null;
      }}
      onClick={() => {
        const wasDragged = bgPointerDownRef.current?.dragged;
        bgPointerDownRef.current = null;
        if (wasDragged) return;
        if (controls.deviceMenuOpen) {
          controls.setDeviceMenuOpen(false);
        } else if (hasAnyVideo && !isSpotlightMode) {
          controls.toggleControls();
        }
      }}
      className={`fixed inset-0 h-[100dvh] z-50 flex flex-col bg-[#0c0e13] text-white overflow-hidden select-none ${
        isSpotlightMode
          ? "p-0"
          : "pl-[max(0.625rem,env(safe-area-inset-left))] pr-[max(0.625rem,env(safe-area-inset-right))] pt-[calc(0.75rem+env(safe-area-inset-top))] pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:p-5"
      }`}
    >
      {/* Header */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className={`flex items-center justify-between gap-2 shrink-0 transition-opacity duration-200 ${
          isSpotlightMode
            ? "absolute inset-x-0 top-0 z-30 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pt-[calc(0.75rem+env(safe-area-inset-top))] pb-6 sm:px-5 sm:pt-5 bg-gradient-to-b from-black/75 via-black/35 to-transparent"
            : "pb-2.5"
        } ${chromeVisible ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"}`}
      >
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

        <div className="flex items-center gap-1.5 shrink-0">
          {onCopyLink && (
            <button
              type="button"
              onClick={onCopyLink}
              className="inline-flex items-center gap-1.5 min-h-[36px] rounded-full bg-white/12 hover:bg-white/20 text-white px-3 py-1 text-xs font-medium border border-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Copy link</span>
            </button>
          )}
          {session.reconnecting && (
            <span
              role="status"
              className="inline-flex items-center gap-1 rounded-full bg-amber-500 text-black px-2.5 py-1 text-[11px] font-semibold"
            >
              <WifiOff className="h-3 w-3" />
              <span>Reconnecting</span>
            </span>
          )}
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

      {/* Stable single-parent participant grid/spotlight container */}
      <div className={gridContainerClass(session.participants.length, isSpotlightMode)}>
        {session.participants.map((part, idx) => {
          const isSelf = part.user_id === currentUserId;
          const media = peerMedia[part.user_id];
          const isSpotlightTarget = isSpotlightMode && part.user_id === effectiveSpotlightId;
          return (
            <ParticipantTile
              key={part.user_id}
              userId={part.user_id}
              label={participantLabel(part)}
              avatarUrl={part.avatar_url}
              muted={isSelf ? session.muted : part.muted}
              cameraOff={isSelf ? session.cameraOff : part.camera_off}
              speaking={Boolean(speaking[part.user_id])}
              isSelf={isSelf}
              mirrored={isSelf && session.isFrontCamera}
              videoStream={isSelf ? localStream : media?.videoStream ?? null}
              hasVideo={isSelf ? session.hasLocalVideo : media?.hasVideo ?? false}
              audioStream={isSelf ? null : media?.audioStream ?? null}
              spotlighted={isSpotlightTarget}
              blurredBackdrop={isSpotlightTarget || session.participants.length <= 2}
              className={tilePlacementClass(
                idx,
                session.participants.length,
                isSpotlightMode,
                isSpotlightTarget
              )}
              onTapUser={handleTileTap}
              onBlockedAudio={handleBlockedAudio}
              onRemoveUser={!isSelf ? onRemoveParticipant : undefined}
            />
          );
        })}
      </div>

      <DevicePickerPopover
        open={controls.deviceMenuOpen}
        devices={controls.devices}
        selectedMicId={controls.selectedMicId}
        selectedCameraId={controls.selectedCameraId}
        selectedSpeakerId={controls.selectedSpeakerId}
        showCameraSelect={session.hasLocalVideo}
        onSelectMic={(id) => void controls.selectMic(id)}
        onSelectCamera={(id) => void controls.selectCamera(id)}
        onSelectSpeaker={(id) => void controls.selectSpeaker(id)}
        onClose={() => controls.setDeviceMenuOpen(false)}
      />

      {/* Controls */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className={`flex items-center justify-center shrink-0 transition-opacity duration-200 ${
          isSpotlightMode
            ? "absolute inset-x-0 bottom-0 z-30 px-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] pt-2 sm:pb-5"
            : "pt-2.5"
        } ${chromeVisible ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"}`}
      >
        <div className="flex items-center gap-2.5 sm:gap-4 rounded-full bg-black/55 backdrop-blur-md border border-white/10 px-3.5 py-2 shadow-2xl">
          <button
            type="button"
            onClick={() => {
              controls.showControls();
              onToggleMute();
            }}
            aria-label={session.muted ? "Unmute microphone" : "Mute microphone"}
            aria-pressed={session.muted}
            className={`h-11 w-11 sm:h-12 sm:w-12 rounded-full flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
              session.muted ? "bg-white text-black" : "bg-white/15 hover:bg-white/25 text-white"
            }`}
          >
            {session.muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          </button>

          {session.hasLocalVideo && (
            <>
              <button
                type="button"
                onClick={() => {
                  controls.showControls();
                  onToggleCamera();
                }}
                aria-label={session.cameraOff ? "Turn camera on" : "Turn camera off"}
                aria-pressed={session.cameraOff}
                className={`h-11 w-11 sm:h-12 sm:w-12 rounded-full flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                  session.cameraOff ? "bg-white text-black" : "bg-white/15 hover:bg-white/25 text-white"
                }`}
              >
                {session.cameraOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
              </button>

              <button
                type="button"
                onClick={() => void controls.flipCamera()}
                aria-label="Flip camera"
                title="Flip front/back camera"
                className="h-11 w-11 sm:h-12 sm:w-12 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <SwitchCamera className="h-5 w-5" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => controls.setDeviceMenuOpen((v) => !v)}
            aria-label="Audio and camera devices"
            aria-expanded={controls.deviceMenuOpen}
            title="Select microphone, camera, or speaker"
            className={`h-11 w-11 sm:h-12 sm:w-12 rounded-full flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
              controls.deviceMenuOpen
                ? "bg-accent text-white"
                : "bg-white/15 hover:bg-white/25 text-white"
            }`}
          >
            <SlidersHorizontal className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={onLeave}
            aria-label="Leave group call"
            className="h-11 px-4 sm:h-12 sm:px-5 rounded-full bg-red-600 hover:bg-red-700 text-white font-semibold text-sm flex items-center gap-2 shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <PhoneOff className="h-5 w-5" />
            <span>Leave</span>
          </button>
        </div>
      </div>
    </div>
  );
}
