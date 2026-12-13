"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Link2,
  Loader2,
  Mic,
  MicOff,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  SwitchCamera,
  Users,
  Video,
  VideoOff,
} from "lucide-react";
import { VideoSurface } from "@/components/calls/VideoSurface";

const GroupCallOverlay = dynamic(
  () => import("@/components/calls/GroupCallOverlay").then((m) => m.GroupCallOverlay),
  { ssr: false }
);
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { RelayLogo } from "@/components/ui/RelayLogo";
import { showToast } from "@/components/ui/Toast";
import { useLinkCall } from "@/hooks/useLinkCall";
import { callLinksApi } from "@/lib/api";
import { flipCameraTrack, isTrackFrontCamera } from "@/lib/mediaDevices";
import { savePostLoginRedirect } from "@/lib/redirect";
import { signalSocket } from "@/lib/socket";
import {
  GROUP_INITIAL_VIDEO_CONSTRAINTS,
  acquireCallMedia,
  isPermissionError,
  stopMediaStream,
} from "@/lib/webrtc";
import { useAuthStore } from "@/store/auth";
import type { CallLinkResolve } from "@/types/callLink";

function formatExpiry(iso: string): string {
  const diffMs = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return "Expired";
  const mins = Math.ceil(diffMs / 60_000);
  if (mins < 60) return `Expires in ${mins}m`;
  return `Expires in ${Math.round(mins / 60)}h`;
}

export default function CallLinkPage() {
  const params = useParams<{ token: string }>();
  const rawToken = typeof params?.token === "string" ? params.token : "";
  const router = useRouter();

  const { user, token: authToken, hydrated, sessionError, hydrate, retryHydrate } = useAuthStore();

  const [resolved, setResolved] = useState<CallLinkResolve | null>(null);
  const [resolveLoading, setResolveLoading] = useState(true);
  const [resolveError, setResolveError] = useState<string | null>(null);

  const [previewStream, setPreviewStream] = useState<MediaStream | null>(null);
  const [previewMuted, setPreviewMuted] = useState(false);
  const [previewCameraOff, setPreviewCameraOff] = useState(false);
  const [isFrontCamera, setIsFrontCamera] = useState(true);
  const [mediaWarning, setMediaWarning] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const previewStreamRef = useRef<MediaStream | null>(null);
  const linkCall = useLinkCall(user?.id ?? null);
  const cleanupRef = useRef(linkCall.cleanupCall);
  cleanupRef.current = linkCall.cleanupCall;

  useEffect(() => {
    return () => {
      cleanupRef.current(true);
    };
  }, []);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Redirect unauthenticated users to login with safe local return URL
  useEffect(() => {
    if (!hydrated || user) return;
    if (authToken && sessionError) return;
    const targetPath = `/call/${encodeURIComponent(rawToken)}`;
    savePostLoginRedirect(targetPath);
    router.replace(`/login?next=${encodeURIComponent(targetPath)}`);
  }, [hydrated, user, authToken, sessionError, rawToken, router]);

  const currentUserId = user?.id ?? null;

  // Ensure WebSocket connects for signed-in visitors opening /call/{token} directly
  useEffect(() => {
    if (currentUserId && authToken) {
      signalSocket.connect(authToken);
    }
  }, [currentUserId, authToken]);

  const fetchLinkMetadata = useCallback(async () => {
    if (!rawToken || !currentUserId) return;
    setResolveLoading(true);
    setResolveError(null);
    try {
      const info = await callLinksApi.resolve(rawToken);
      setResolved(info);
      setPreviewCameraOff(info.call_type === "audio");
    } catch (err) {
      setResolved(null);
      setResolveError(err instanceof Error ? err.message : "Invalid or expired call link");
    } finally {
      setResolveLoading(false);
    }
  }, [rawToken, currentUserId]);

  useEffect(() => {
    if (currentUserId && rawToken) {
      void fetchLinkMetadata();
    }
  }, [currentUserId, rawToken, fetchLinkMetadata]);

  // Acquire local preview tracks cleanly on preview screen
  useEffect(() => {
    if (!currentUserId || !resolved || resolveError || linkCall.session) return;
    let cancelled = false;

    async function initPreview() {
      try {
        const res = await acquireCallMedia(
          resolved?.call_type === "audio" ? "audio" : "video",
          GROUP_INITIAL_VIDEO_CONSTRAINTS
        );
        if (cancelled) {
          stopMediaStream(res.stream);
          return;
        }
        setMediaError(null);
        setMediaWarning(
          res.fellBackToVoice ? "Camera unavailable — you can still join with audio." : null
        );
        const hasVideo = res.stream.getVideoTracks().length > 0;
        if (!hasVideo) {
          setPreviewCameraOff(true);
        }
        setIsFrontCamera(isTrackFrontCamera(res.stream.getVideoTracks()[0]));
        previewStreamRef.current = res.stream;
        setPreviewStream(res.stream);
      } catch (err) {
        if (cancelled) return;
        const msg = isPermissionError(err)
          ? "Camera/microphone permission denied. Allow access in browser settings."
          : err instanceof Error
            ? err.message
            : "Camera/microphone unavailable";
        setMediaError(msg);
        setMediaWarning(null);
        previewStreamRef.current = null;
        setPreviewStream(null);
      }
    }

    void initPreview();
    return () => {
      cancelled = true;
      if (previewStreamRef.current) {
        stopMediaStream(previewStreamRef.current);
        previewStreamRef.current = null;
        setPreviewStream(null);
      }
    };
  }, [currentUserId, resolved?.link_id, resolved?.call_type, resolveError, Boolean(linkCall.session)]); // eslint-disable-line react-hooks/exhaustive-deps

  function togglePreviewMic() {
    const nextMuted = !previewMuted;
    setPreviewMuted(nextMuted);
    previewStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
  }

  function togglePreviewCamera() {
    if (!previewStreamRef.current?.getVideoTracks().length) return;
    const nextOff = !previewCameraOff;
    setPreviewCameraOff(nextOff);
    previewStreamRef.current.getVideoTracks().forEach((t) => {
      t.enabled = !nextOff;
    });
  }

  async function flipPreviewCamera() {
    if (!previewStreamRef.current?.getVideoTracks().length || previewCameraOff) return;
    try {
      const res = await flipCameraTrack({
        currentStream: previewStreamRef.current,
        peerConnections: [],
        currentIsFront: isFrontCamera,
        cameraOff: previewCameraOff,
        videoConstraints: GROUP_INITIAL_VIDEO_CONSTRAINTS,
      });
      previewStreamRef.current = res.stream;
      setPreviewStream(res.stream);
      setIsFrontCamera(res.isFrontCamera);
    } catch {
      showToast("No alternate camera available", "info");
    }
  }

  async function handleJoinCall() {
    if (!resolved || resolved.is_full) return;
    // Hand over stream ownership from preview to active call hook so unmount doesn't stop it
    const handedStream = previewStreamRef.current;
    previewStreamRef.current = null;
    setPreviewStream(null);

    await linkCall.joinWithToken(
      rawToken,
      resolved.call_type,
      previewMuted,
      previewCameraOff,
      handedStream
    );
  }

  function handleLeaveActiveCall() {
    linkCall.leaveCall();
    void fetchLinkMetadata();
  }

  async function handleCopyCurrentUrl() {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      showToast("Call link copied", "success");
    } catch {
      showToast("Could not copy link", "error");
    }
  }

  // Wake-up retry screen (when token exists locally but backend timed out / waking up)
  if (!user && hydrated && authToken && sessionError) {
    return (
      <main className="min-h-[100dvh] flex items-center justify-center bg-bg-window p-6">
        <div className="w-full max-w-sm rounded-2xl border border-divider bg-bg-sidebar p-6 text-center space-y-4 shadow-lg">
          <div className="flex items-center justify-center gap-2">
            <RelayLogo size="sm" />
            <span className="text-base font-bold text-text-primary">Relay</span>
          </div>
          <h1 className="text-base font-semibold text-text-primary">Reconnecting to server</h1>
          <p className="text-xs text-text-secondary">{sessionError}</p>
          <Button pill onClick={() => void retryHydrate()} className="w-full justify-center">
            <RefreshCw className="h-4 w-4" />
            <span>Retry</span>
          </Button>
        </div>
      </main>
    );
  }

  if (!hydrated || !user) {
    return (
      <main className="min-h-[100dvh] flex flex-col items-center justify-center gap-4 bg-[#0c0e13] text-white px-4 text-center">
        <RelayLogo size="lg" />
        <span
          role="status"
          aria-label="Connecting to Relay..."
          className="h-10 w-10 rounded-full border-4 border-white/20 border-t-accent animate-spin"
        />
        <p className="text-sm text-white/75">Connecting to Relay...</p>
      </main>
    );
  }

  if (linkCall.session) {
    return (
      <GroupCallOverlay
        currentUserId={user.id}
        incomingRing={null}
        session={linkCall.session}
        localStream={linkCall.localStream}
        peerMedia={linkCall.peerMedia}
        spotlightUserId={linkCall.spotlightUserId}
        onSelectSpotlight={linkCall.selectSpotlight}
        onAcceptRing={() => {}}
        onDeclineRing={() => {}}
        onLeave={handleLeaveActiveCall}
        onToggleMute={linkCall.toggleMute}
        onToggleCamera={linkCall.toggleCamera}
        onReplaceLocalStream={linkCall.replaceLocalStream}
        onFrontCameraChange={linkCall.setFrontCamera}
        getPeerConnections={linkCall.getPeerConnections}
        onAfterCameraSwitch={linkCall.rebalanceBitrates}
        onRemoveParticipant={
          linkCall.session.isCreator ? linkCall.removeParticipant : undefined
        }
        onCopyLink={() => void handleCopyCurrentUrl()}
      />
    );
  }

  const hasPreviewVideo = Boolean(
    previewStream && previewStream.getVideoTracks().length > 0 && !previewCameraOff
  );
  const displayTerminalOrError = linkCall.terminalReason ?? resolveError;

  return (
    <main className="min-h-[100dvh] flex flex-col bg-[#0c0e13] text-white px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6">
      {/* Top nav bar */}
      <header className="max-w-3xl w-full mx-auto flex items-center justify-between gap-3 pb-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (previewStreamRef.current) {
                stopMediaStream(previewStreamRef.current);
                previewStreamRef.current = null;
              }
              router.push("/chats?tab=calls");
            }}
            className="inline-flex items-center gap-2 min-h-[44px] px-3 -ml-3 rounded-full text-sm font-medium text-white/85 hover:text-white hover:bg-white/10 shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Calls</span>
          </button>
          <div className="flex items-center gap-2">
            <RelayLogo size="xs" />
            <span className="text-sm font-semibold text-white">Relay</span>
          </div>
        </div>

        {resolved && !displayTerminalOrError && (
          <div className="flex items-center gap-2 text-xs text-white/75">
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1">
              <Clock className="h-3.5 w-3.5" />
              {formatExpiry(resolved.expires_at)}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium ${
                resolved.is_full
                  ? "bg-amber-500/20 text-amber-200 border border-amber-400/40"
                  : "bg-white/10 text-white/90"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              {resolved.is_full
                ? "Call is full"
                : `${resolved.participant_count}/${resolved.max_participants} in call`}
            </span>
          </div>
        )}
      </header>

      <div className="flex-1 flex flex-col items-center justify-center max-w-xl w-full mx-auto">
        {resolveLoading ? (
          <div className="flex flex-col items-center gap-3 py-12">
            <Loader2 className="h-8 w-8 animate-spin text-accent" />
            <p className="text-sm text-white/75">Checking call link...</p>
          </div>
        ) : displayTerminalOrError ? (
          <div className="w-full rounded-3xl bg-[#13161f] border border-white/10 p-6 sm:p-8 text-center space-y-4 shadow-2xl">
            <div className="h-12 w-12 rounded-full bg-red-500/15 text-red-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-semibold">Unable to join call</h1>
              <p className="text-sm text-white/75">{displayTerminalOrError}</p>
            </div>
            <div className="flex items-center justify-center gap-2.5 pt-2">
              <Button
                type="button"
                variant="secondary"
                pill
                onClick={() => router.push("/chats?tab=calls")}
              >
                Back to Calls
              </Button>
              {!resolveError && (
                <Button
                  type="button"
                  pill
                  onClick={() => {
                    void fetchLinkMetadata();
                  }}
                >
                  Open Preview
                </Button>
              )}
            </div>
          </div>
        ) : resolved ? (
          <div className="w-full space-y-5">
            <div className="text-center space-y-1">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/85 mb-1">
                <Link2 className="h-3.5 w-3.5 text-accent" />
                <span>{resolved.call_type === "audio" ? "Voice call link" : "Video call link"}</span>
              </div>
              <h1 className="text-xl sm:text-2xl font-semibold truncate">
                {resolved.name || "Relay Call Link"}
              </h1>
              <p className="text-xs text-white/70">
                Joining as {user.display_name || user.username}
              </p>
            </div>

            {/* Preview surface */}
            <div className="relative aspect-[4/3] sm:aspect-video w-full rounded-3xl overflow-hidden bg-[#13161f] border border-white/12 flex items-center justify-center shadow-2xl">
              {hasPreviewVideo ? (
                <VideoSurface
                  stream={previewStream}
                  mirrored={isFrontCamera}
                  blurredBackdrop
                />
              ) : (
                <div className="flex flex-col items-center gap-3 p-6 text-center">
                  <Avatar
                    name={user.display_name || user.username || "Relay User"}
                    src={user.avatar_url}
                    size="xl"
                    className="!h-20 !w-20 !text-2xl ring-2 ring-white/15"
                  />
                  <span className="text-xs text-white/70">
                    {mediaError
                      ? "Camera/mic unavailable"
                      : previewCameraOff
                        ? "Camera is off"
                        : "Starting preview..."}
                  </span>
                </div>
              )}

              {/* Bottom-left live status badges */}
              <div className="absolute bottom-3 left-3 flex items-center gap-2 z-20">
                {previewMuted && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-red-600/90 px-2.5 py-1 text-[11px] font-medium">
                    <MicOff className="h-3 w-3" />
                    <span>Muted</span>
                  </span>
                )}
              </div>
            </div>

            {(mediaError || mediaWarning || linkCall.joinError) && (
              <div className="rounded-xl border border-amber-400/35 bg-amber-500/15 px-3.5 py-2.5 text-xs text-amber-100 text-center">
                {linkCall.joinError ?? mediaError ?? mediaWarning}
              </div>
            )}

            {/* Preview controls + Join call CTA */}
            <div className="flex items-center justify-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={togglePreviewMic}
                aria-label={previewMuted ? "Unmute microphone" : "Mute microphone"}
                className={`h-12 w-12 rounded-full flex items-center justify-center border transition ${
                  previewMuted
                    ? "bg-white text-black border-white"
                    : "bg-white/12 text-white border-white/15 hover:bg-white/20"
                }`}
              >
                {previewMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              </button>

              <button
                type="button"
                onClick={togglePreviewCamera}
                disabled={!previewStream?.getVideoTracks().length}
                aria-label={previewCameraOff ? "Turn camera on" : "Turn camera off"}
                className={`h-12 w-12 rounded-full flex items-center justify-center border transition disabled:opacity-40 ${
                  previewCameraOff
                    ? "bg-white text-black border-white"
                    : "bg-white/12 text-white border-white/15 hover:bg-white/20"
                }`}
              >
                {previewCameraOff ? (
                  <VideoOff className="h-5 w-5" />
                ) : (
                  <Video className="h-5 w-5" />
                )}
              </button>

              {previewStream && previewStream.getVideoTracks().length > 0 && !previewCameraOff && (
                <button
                  type="button"
                  onClick={() => void flipPreviewCamera()}
                  aria-label="Flip camera"
                  className="h-12 w-12 rounded-full flex items-center justify-center border border-white/15 bg-white/12 text-white hover:bg-white/20 transition"
                >
                  <SwitchCamera className="h-5 w-5" />
                </button>
              )}

              <button
                type="button"
                disabled={resolved.is_full || linkCall.joining}
                onClick={() => void handleJoinCall()}
                className="min-h-[48px] px-7 rounded-full inline-flex items-center justify-center gap-2 text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg disabled:opacity-50 disabled:bg-zinc-600 transition"
              >
                {linkCall.joining ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <PhoneCall className="h-4 w-4" />
                )}
                <span>
                  {resolved.is_full
                    ? "Call is full"
                    : linkCall.joining
                      ? "Joining..."
                      : "Join call"}
                </span>
              </button>
            </div>

            <p className="flex items-center justify-center gap-1.5 text-[11px] text-white/55 text-center">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>
                Only your display name and photo are shared in this call — never your phone number or chats.
              </span>
            </p>
          </div>
        ) : null}
      </div>
    </main>
  );
}
