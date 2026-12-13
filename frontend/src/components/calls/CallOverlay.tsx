"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  SlidersHorizontal,
  SwitchCamera,
  Video,
  VideoOff,
  Volume2,
  WifiOff,
} from "lucide-react";
import { DevicePickerPopover } from "@/components/calls/DevicePickerPopover";
import { DraggableSelfPreview } from "@/components/calls/DraggableSelfPreview";
import { VideoSurface } from "@/components/calls/VideoSurface";
import { Avatar } from "@/components/ui/Avatar";
import { useAudioActivity } from "@/hooks/useAudioActivity";
import { useCallControls } from "@/hooks/useCallControls";
import { useWakeLock } from "@/hooks/useWakeLock";
import type { CallSessionView } from "@/hooks/useWebRTC";
import { formatCallDuration } from "@/lib/webrtc";

interface CallOverlayProps {
  call: CallSessionView | null;
  localStream: MediaStream | null;
  remoteAudioStream: MediaStream | null;
  remoteVideoStream: MediaStream | null;
  onAccept: () => void;
  onReject: () => void;
  onEnd: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onReplaceLocalStream: (stream: MediaStream) => void;
  onFrontCameraChange: (isFront: boolean) => void;
  getPeerConnections: () => Iterable<RTCPeerConnection>;
}

export function CallOverlay({
  call,
  localStream,
  remoteAudioStream,
  remoteVideoStream,
  onAccept,
  onReject,
  onEnd,
  onToggleMute,
  onToggleCamera,
  onReplaceLocalStream,
  onFrontCameraChange,
  getPeerConnections,
}: CallOverlayProps) {
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const bgPointerDownRef = useRef<{ id: number; x: number; y: number; dragged: boolean } | null>(
    null
  );
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [swapped, setSwapped] = useState(false);

  const isCallActive = Boolean(call);
  const isConnectedVideo = Boolean(
    call && call.status === "active" && call.hasRemoteVideo && remoteVideoStream
  );
  const canSwap = Boolean(
    isConnectedVideo && call && call.hasLocalVideo && !call.cameraOff && localStream
  );

  useEffect(() => {
    if (!canSwap) {
      setSwapped(false);
    }
  }, [canSwap]);

  useWakeLock(isCallActive && call?.status !== "incoming");

  const controls = useCallControls({
    active: Boolean(call && call.status !== "incoming"),
    canAutoHide: isConnectedVideo,
    muted: call?.muted ?? false,
    cameraOff: call?.cameraOff ?? false,
    hasLocalVideo: call?.hasLocalVideo ?? false,
    isFrontCamera: call?.isFrontCamera ?? true,
    localStream,
    getPeerConnections,
    onStreamReplaced: onReplaceLocalStream,
    onFrontCameraChange,
  });

  const audioSources = useMemo(
    () => [
      { userId: 1, stream: localStream, muted: call?.muted ?? false },
      { userId: 2, stream: remoteAudioStream, muted: false },
    ],
    [localStream, remoteAudioStream, call?.muted]
  );
  const speaking = useAudioActivity(Boolean(call && call.status === "active"), audioSources);

  useEffect(() => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    audioEl.muted = false;
    audioEl.volume = 1;
    if (audioEl.srcObject !== remoteAudioStream) {
      audioEl.srcObject = remoteAudioStream;
    }
    if (remoteAudioStream) {
      void audioEl
        .play()
        .then(() => setAudioBlocked(false))
        .catch(() => setAudioBlocked(true));
    } else {
      setAudioBlocked(false);
    }
  }, [remoteAudioStream]);

  async function handleTapToHear() {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    try {
      audioEl.muted = false;
      audioEl.volume = 1;
      await audioEl.play();
      setAudioBlocked(false);
    } catch {
      // ignore if stream is not attached yet
    }
  }

  if (!call) return null;

  const isIncoming = call.status === "incoming";
  const isOutgoing = call.status === "outgoing";
  const showRemoteVideo = call.hasRemoteVideo && call.status === "active" && remoteVideoStream !== null;
  const showLocalPreview = call.hasLocalVideo && !call.cameraOff && !isIncoming;
  const chromeVisible = isIncoming || !isConnectedVideo || controls.deviceMenuOpen || controls.controlsVisible;

  let statusLabel = call.callType === "video" ? "Video call" : "Voice call";
  if (isIncoming) {
    statusLabel = call.callType === "video" ? "Incoming video call..." : "Incoming voice call...";
  } else if (isOutgoing) {
    statusLabel = "Ringing...";
  } else if (call.status === "connecting") {
    statusLabel = "Connecting...";
  } else if (call.status === "active") {
    statusLabel = formatCallDuration(call.durationSeconds);
  }

  const mainStageStream = swapped && canSwap ? localStream : remoteVideoStream;
  const mainStageMirrored = Boolean(swapped && canSwap && call.isFrontCamera);
  const smallPreviewStream = swapped && canSwap ? remoteVideoStream : localStream;
  const smallPreviewMirrored = swapped && canSwap ? false : call.isFrontCamera;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Call with ${call.peerName}`}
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
        } else if (isConnectedVideo) {
          controls.toggleControls();
        }
      }}
      className="fixed inset-0 h-[100dvh] z-50 flex flex-col justify-between bg-[#0c0e13] text-white pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-7 select-none overflow-hidden"
    >
      <audio ref={remoteAudioRef} data-call-audio="true" autoPlay playsInline />

      {/* Full-screen main stage using object-contain + blurred backdrop so faces never crop */}
      <div
        className={`absolute inset-0 transition-opacity duration-300 ${
          showRemoteVideo ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      >
        <VideoSurface
          stream={mainStageStream}
          mirrored={mainStageMirrored}
          blurredBackdrop
        />
      </div>

      {/* Top status bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative z-20 flex items-center justify-between gap-3 transition-opacity duration-200 ${
          chromeVisible ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      >
        <div className="min-w-0 rounded-2xl bg-black/45 backdrop-blur-md px-3.5 py-2 border border-white/10">
          <p className="text-[11px] font-medium uppercase tracking-wider text-white/70 truncate">
            Relay {call.callType === "video" ? "Video" : "Voice"} · {call.peerName}
          </p>
          <p className="text-sm font-semibold text-white truncate">{statusLabel}</p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {call.reconnecting && (
            <span
              role="status"
              className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/90 text-black px-3 py-1 text-xs font-semibold shadow-md"
            >
              <WifiOff className="h-3.5 w-3.5" />
              <span>Reconnecting</span>
            </span>
          )}
          {audioBlocked && (
            <button
              type="button"
              onClick={() => void handleTapToHear()}
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 rounded-full bg-amber-400 hover:bg-amber-300 text-black px-4 py-2 sm:px-3.5 sm:py-1.5 text-xs font-semibold shadow-md animate-pulse"
            >
              <Volume2 className="h-3.5 w-3.5" />
              <span>Tap to hear</span>
            </button>
          )}
        </div>
      </div>

      {/* Center Peer Card when voice-only or before remote video connects */}
      <div
        className={`relative z-10 flex flex-col items-center justify-center text-center transition-opacity ${
          showRemoteVideo ? "opacity-0 pointer-events-none" : "opacity-100"
        }`}
      >
        <div className="relative">
          <Avatar
            name={call.peerName}
            src={call.peerAvatarUrl}
            size="xl"
            className={`!h-28 !w-28 !text-4xl transition-all ${
              speaking[2] ? "ring-4 ring-emerald-400 shadow-[0_0_24px_rgba(52,211,153,0.5)]" : "ring-4 ring-white/15"
            }`}
          />
          {(isIncoming || isOutgoing) && (
            <span className="absolute -inset-2 rounded-full border-2 border-accent/60 animate-ping pointer-events-none" />
          )}
        </div>
        <h2 className="mt-5 text-2xl font-semibold tracking-tight">{call.peerName}</h2>
        <p className="mt-1.5 text-sm text-white/75">{statusLabel}</p>
      </div>

      {/* Draggable self / swapped preview (mirrored only on front camera) */}
      {showLocalPreview && (
        <DraggableSelfPreview
          stream={smallPreviewStream}
          mirrored={smallPreviewMirrored}
          canSwap={canSwap}
          label={
            canSwap
              ? swapped
                ? `Show ${call.peerName} full screen`
                : "Swap videos"
              : undefined
          }
          onTap={
            canSwap
              ? () => {
                  controls.showControls();
                  setSwapped((prev) => !prev);
                }
              : isConnectedVideo
                ? controls.toggleControls
                : undefined
          }
        />
      )}

      <DevicePickerPopover
        open={controls.deviceMenuOpen}
        devices={controls.devices}
        selectedMicId={controls.selectedMicId}
        selectedCameraId={controls.selectedCameraId}
        selectedSpeakerId={controls.selectedSpeakerId}
        showCameraSelect={call.hasLocalVideo}
        onSelectMic={(id) => void controls.selectMic(id)}
        onSelectCamera={(id) => void controls.selectCamera(id)}
        onSelectSpeaker={(id) => void controls.selectSpeaker(id)}
        onClose={() => controls.setDeviceMenuOpen(false)}
      />

      {/* Bottom Signal-like call controls */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative z-20 flex items-center justify-center gap-3.5 sm:gap-5 pb-2 transition-opacity duration-200 ${
          chromeVisible ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      >
        {isIncoming ? (
          <>
            <button
              type="button"
              onClick={onReject}
              aria-label="Decline call"
              className="flex flex-col items-center gap-1.5 focus-visible:outline-none"
            >
              <span className="h-14 w-14 rounded-full bg-red-600 hover:bg-red-700 flex items-center justify-center shadow-lg transition-colors">
                <PhoneOff className="h-6 w-6 text-white" />
              </span>
              <span className="text-xs text-white/80">Decline</span>
            </button>

            <button
              type="button"
              onClick={onAccept}
              aria-label="Accept call"
              className="flex flex-col items-center gap-1.5 focus-visible:outline-none"
            >
              <span className="h-14 w-14 rounded-full bg-emerald-600 hover:bg-emerald-700 flex items-center justify-center shadow-lg transition-colors">
                {call.callType === "video" ? (
                  <Video className="h-6 w-6 text-white" />
                ) : (
                  <Phone className="h-6 w-6 text-white" />
                )}
              </span>
              <span className="text-xs text-white/80">Accept</span>
            </button>
          </>
        ) : (
          <div className="flex items-center gap-3 sm:gap-4 rounded-full bg-black/55 backdrop-blur-md border border-white/10 px-4 py-2.5 shadow-2xl">
            <button
              type="button"
              onClick={() => {
                controls.showControls();
                onToggleMute();
              }}
              aria-label={call.muted ? "Unmute microphone" : "Mute microphone"}
              aria-pressed={call.muted}
              className={`h-[48px] w-[48px] sm:h-12 sm:w-12 rounded-full flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                call.muted ? "bg-white text-[#111318]" : "bg-white/15 hover:bg-white/25 text-white"
              }`}
            >
              {call.muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>

            {call.hasLocalVideo && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    controls.showControls();
                    onToggleCamera();
                  }}
                  aria-label={call.cameraOff ? "Turn camera on" : "Turn camera off"}
                  aria-pressed={call.cameraOff}
                  className={`h-[48px] w-[48px] sm:h-12 sm:w-12 rounded-full flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                    call.cameraOff
                      ? "bg-white text-[#111318]"
                      : "bg-white/15 hover:bg-white/25 text-white"
                  }`}
                >
                  {call.cameraOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
                </button>

                <button
                  type="button"
                  onClick={() => void controls.flipCamera()}
                  aria-label="Flip camera"
                  title="Flip front/back camera"
                  className="h-[48px] w-[48px] sm:h-12 sm:w-12 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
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
              className={`h-[48px] w-[48px] sm:h-12 sm:w-12 rounded-full flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                controls.deviceMenuOpen
                  ? "bg-accent text-white"
                  : "bg-white/15 hover:bg-white/25 text-white"
              }`}
            >
              <SlidersHorizontal className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={onEnd}
              aria-label="End call"
              className="h-[48px] w-[56px] sm:h-12 sm:w-14 rounded-full bg-red-600 hover:bg-red-700 flex items-center justify-center shadow-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <PhoneOff className="h-5 w-5 text-white" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
