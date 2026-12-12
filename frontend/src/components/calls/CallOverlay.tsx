"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Phone, PhoneOff, Video, VideoOff, Volume2 } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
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
}: CallOverlayProps) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);

  useEffect(() => {
    const el = localVideoRef.current;
    if (!el) return;
    el.srcObject = localStream;
    if (localStream) {
      void el.play().catch(() => {});
    }
  }, [localStream, call?.cameraOff, call?.status]);

  useEffect(() => {
    const videoEl = remoteVideoRef.current;
    if (!videoEl) return;
    videoEl.srcObject = remoteVideoStream;
    if (remoteVideoStream) {
      void videoEl.play().catch(() => {});
    }
  }, [remoteVideoStream]);

  useEffect(() => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    audioEl.muted = false;
    audioEl.volume = 1;
    audioEl.srcObject = remoteAudioStream;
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
  const showRemoteVideo = call.hasRemoteVideo && call.status === "active";
  const showLocalPreview = call.hasLocalVideo && !call.cameraOff && !isIncoming;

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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Call with ${call.peerName}`}
      className="fixed inset-0 h-[100dvh] z-50 flex flex-col justify-between bg-[#111318] text-white px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:p-8 select-none"
    >
      {/* Dedicated audio element (never muted, independent of video stream updates) */}
      <audio ref={remoteAudioRef} autoPlay playsInline />
      <video
        ref={remoteVideoRef}
        autoPlay
        playsInline
        muted
        className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
          showRemoteVideo ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      />

      {/* Top status bar */}
      <div className="relative z-10 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-white/70">
            Relay {call.callType === "video" ? "Video" : "Voice"}
          </p>
          <p className="text-sm font-medium text-white/90 truncate">{statusLabel}</p>
        </div>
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

      {/* Center Peer Card when audio call or before remote video connects */}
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
            className="!h-28 !w-28 !text-4xl ring-4 ring-white/15"
          />
          {(isIncoming || isOutgoing) && (
            <span className="absolute -inset-2 rounded-full border-2 border-accent/60 animate-ping pointer-events-none" />
          )}
        </div>
        <h2 className="mt-5 text-2xl font-semibold tracking-tight">{call.peerName}</h2>
        <p className="mt-1.5 text-sm text-white/75">{statusLabel}</p>
      </div>

      {/* Picture-in-picture self view */}
      {showLocalPreview && (
        <div className="fixed right-4 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] sm:right-8 sm:bottom-28 z-20 w-24 h-36 sm:w-36 sm:h-48 rounded-2xl overflow-hidden bg-black/60 border border-white/20 shadow-2xl">
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full object-cover -scale-x-100"
          />
        </div>
      )}

      {/* Bottom call controls (fits comfortably on 390px screens) */}
      <div className="relative z-10 flex items-center justify-center gap-5 sm:gap-7 pb-3">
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
          <>
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={call.muted ? "Unmute microphone" : "Mute microphone"}
              aria-pressed={call.muted}
              className={`h-[52px] w-[52px] sm:h-14 sm:w-14 rounded-full flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                call.muted ? "bg-white text-[#111318]" : "bg-white/15 hover:bg-white/25 text-white"
              }`}
            >
              {call.muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>

            {call.hasLocalVideo && (
              <button
                type="button"
                onClick={onToggleCamera}
                aria-label={call.cameraOff ? "Turn camera on" : "Turn camera off"}
                aria-pressed={call.cameraOff}
                className={`h-[52px] w-[52px] sm:h-14 sm:w-14 rounded-full flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                  call.cameraOff
                    ? "bg-white text-[#111318]"
                    : "bg-white/15 hover:bg-white/25 text-white"
                }`}
              >
                {call.cameraOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
              </button>
            )}

            <button
              type="button"
              onClick={onEnd}
              aria-label="End call"
              className="h-[52px] w-[60px] sm:h-14 sm:w-16 rounded-full bg-red-600 hover:bg-red-700 flex items-center justify-center shadow-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <PhoneOff className="h-5 w-5 text-white" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
