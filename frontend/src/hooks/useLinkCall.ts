"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { showToast } from "@/components/ui/Toast";
import type { GroupCallSessionView, PeerMediaState } from "@/hooks/useGroupCall";
import { callLinksApi, callsApi } from "@/lib/api";
import { isTrackFrontCamera } from "@/lib/mediaDevices";
import { signalSocket } from "@/lib/socket";
import {
  GROUP_INITIAL_VIDEO_CONSTRAINTS,
  acquireCallMedia,
  applyGroupVideoQualityBudget,
  extractCandidateType,
  isPermissionError,
  stopMediaStream,
} from "@/lib/webrtc";
import type { CallType, GroupCallParticipantData, IceServerConfig, WsServerEvent } from "@/types/chat";

interface LinkPeerEntry {
  pc: RTCPeerConnection;
  pendingIce: RTCIceCandidateInit[];
  remoteStream: MediaStream;
  audioStream: MediaStream | null;
  videoStream: MediaStream | null;
  makingOffer: boolean;
}

export interface LinkCallState extends GroupCallSessionView {
  linkId: number;
  isCreator: boolean;
}

export function useLinkCall(currentUserId: number | null) {
  const [session, setSession] = useState<LinkCallState | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [peerMedia, setPeerMedia] = useState<Record<number, PeerMediaState>>({});
  const [spotlightUserId, setSpotlightUserId] = useState<number | null>(null);
  const [joining, setJoining] = useState(false);
  const [terminalReason, setTerminalReason] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const sessionRef = useRef<LinkCallState | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<number, LinkPeerEntry>>(new Map());
  const iceServersRef = useRef<IceServerConfig[]>([{ urls: "stun:stun.l.google.com:19302" }]);
  const seqRef = useRef(0);

  const spotlightRef = useRef<number | null>(null);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    localStreamRef.current = localStream;
  }, [localStream]);

  useEffect(() => {
    spotlightRef.current = spotlightUserId;
  }, [spotlightUserId]);

  const syncPeerMedia = useCallback(() => {
    const next: Record<number, PeerMediaState> = {};
    for (const [uid, entry] of peersRef.current.entries()) {
      const hasVideo = entry.remoteStream
        .getVideoTracks()
        .some((t) => t.readyState !== "ended");
      next[uid] = {
        audioStream: entry.audioStream,
        videoStream: hasVideo ? entry.videoStream : null,
        hasVideo,
      };
    }
    setPeerMedia(next);
  }, []);

  const updateReconnectingState = useCallback(() => {
    let reconnecting = false;
    for (const entry of peersRef.current.values()) {
      const state = entry.pc.iceConnectionState;
      if (state === "disconnected" || state === "failed") {
        reconnecting = true;
        break;
      }
    }
    setSession((prev) => (prev ? { ...prev, reconnecting } : prev));
  }, []);

  const rebalanceBitrates = useCallback(async () => {
    const count = Math.max(1, sessionRef.current?.participants.length ?? 1);
    const peerTuples: Array<[number, RTCPeerConnection]> = Array.from(
      peersRef.current.entries()
    ).map(([uid, entry]) => [uid, entry.pc]);
    const spotlightSet =
      spotlightRef.current !== null ? new Set([spotlightRef.current]) : undefined;
    await applyGroupVideoQualityBudget(
      localStreamRef.current,
      peerTuples,
      count,
      spotlightSet
    );
  }, []);

  const closePeer = useCallback(
    (peerUserId: number) => {
      const entry = peersRef.current.get(peerUserId);
      if (!entry) return;
      peersRef.current.delete(peerUserId);
      try {
        entry.pc.onicecandidate = null;
        entry.pc.ontrack = null;
        entry.pc.oniceconnectionstatechange = null;
        entry.pc.close();
      } catch {
        // ignore
      }
      syncPeerMedia();
      updateReconnectingState();
    },
    [syncPeerMedia, updateReconnectingState]
  );

  const cleanupCall = useCallback(
    (stopLocal = true) => {
      for (const uid of Array.from(peersRef.current.keys())) {
        closePeer(uid);
      }
      peersRef.current.clear();
      setPeerMedia({});
      setSpotlightUserId(null);
      if (stopLocal && localStreamRef.current) {
        stopMediaStream(localStreamRef.current);
        localStreamRef.current = null;
        setLocalStream(null);
      }
      sessionRef.current = null;
      setSession(null);
      setJoining(false);
    },
    [closePeer]
  );

  const loadIceServers = useCallback(async () => {
    try {
      const res = await callsApi.getIceServers();
      if (Array.isArray(res.ice_servers) && res.ice_servers.length > 0) {
        iceServersRef.current = res.ice_servers;
      }
    } catch {
      // keep default STUN
    }
  }, []);

  const getOrCreatePeer = useCallback(
    (linkId: number, peerUserId: number): LinkPeerEntry => {
      const existing = peersRef.current.get(peerUserId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
      const remoteStream = new MediaStream();
      const entry: LinkPeerEntry = {
        pc,
        pendingIce: [],
        remoteStream,
        audioStream: null,
        videoStream: null,
        makingOffer: false,
      };

      const stream = localStreamRef.current;
      if (stream) {
        for (const track of stream.getTracks()) {
          pc.addTrack(track, stream);
        }
      }

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        extractCandidateType(event.candidate.candidate);
        signalSocket.send("lcall.ice", {
          link_id: linkId,
          to_user_id: peerUserId,
          candidate: event.candidate.toJSON(),
        });
      };

      pc.ontrack = (event) => {
        const track = event.track;
        if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
          remoteStream.addTrack(track);
        }
        if (track.kind === "audio") {
          entry.audioStream = new MediaStream([track]);
        } else if (track.kind === "video") {
          entry.videoStream = new MediaStream([track]);
        }
        track.onended = () => syncPeerMedia();
        syncPeerMedia();
      };

      pc.oniceconnectionstatechange = () => {
        updateReconnectingState();
        if (pc.iceConnectionState === "failed") {
          try {
            pc.restartIce();
          } catch {
            // ignore
          }
        }
      };

      peersRef.current.set(peerUserId, entry);
      return entry;
    },
    [syncPeerMedia, updateReconnectingState]
  );

  const sendOfferToPeer = useCallback(
    async (linkId: number, peerUserId: number) => {
      const entry = getOrCreatePeer(linkId, peerUserId);
      if (entry.makingOffer) return;
      entry.makingOffer = true;
      try {
        const offer = await entry.pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: true,
        });
        await entry.pc.setLocalDescription(offer);
        const peerTuples: Array<[number, RTCPeerConnection]> = [[peerUserId, entry.pc]];
        await applyGroupVideoQualityBudget(
          localStreamRef.current,
          peerTuples,
          Math.max(1, sessionRef.current?.participants.length ?? 2),
          spotlightRef.current !== null ? new Set([spotlightRef.current]) : undefined
        );
        signalSocket.send("lcall.offer", {
          link_id: linkId,
          to_user_id: peerUserId,
          sdp: entry.pc.localDescription?.toJSON() ?? offer,
        });
      } catch {
        // ignore transient errors
      } finally {
        entry.makingOffer = false;
      }
    },
    [getOrCreatePeer]
  );

  const flushPendingIce = useCallback(async (entry: LinkPeerEntry) => {
    while (entry.pendingIce.length > 0 && entry.pc.remoteDescription) {
      const candidate = entry.pendingIce.shift();
      if (!candidate) continue;
      try {
        await entry.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    const timer = window.setInterval(() => {
      setSession((prev) =>
        prev ? { ...prev, durationSeconds: prev.durationSeconds + 1 } : prev
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, [Boolean(session?.linkId)]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const unsub = signalSocket.subscribe((event: WsServerEvent) => {
      if (event.type === "lcall.error") {
        setJoining(false);
        const msg = event.data.message || "Call link error";
        setJoinError(msg);
        showToast(msg, "error");
        return;
      }

      if (event.type === "lcall.joined") {
        const d = event.data;
        setJoining(false);
        setJoinError(null);
        setTerminalReason(null);

        const stream = localStreamRef.current;
        const hasLocalVideo = Boolean(stream && stream.getVideoTracks().length > 0);
        const selfPart = d.participants.find((p) => p.user_id === currentUserId);
        const mappedParticipants: GroupCallParticipantData[] = d.participants.map((p) => {
          seqRef.current += 1;
          return {
            user_id: p.user_id,
            display_name: p.display_name,
            username: null,
            avatar_url: p.avatar_url,
            muted: p.muted,
            camera_off: p.camera_off,
            joined_seq: seqRef.current,
          };
        });

        const nextSession: LinkCallState = {
          callId: `link-${d.link_id}`,
          conversationId: d.link_id,
          linkId: d.link_id,
          isCreator: d.is_creator,
          groupTitle: d.title,
          callType: d.call_type,
          participants: mappedParticipants,
          maxParticipants: d.max_participants,
          durationSeconds: 0,
          muted: selfPart?.muted ?? false,
          cameraOff: selfPart?.camera_off ?? !hasLocalVideo,
          hasLocalVideo,
          isFrontCamera: stream ? isTrackFrontCamera(stream.getVideoTracks()[0]) : true,
          reconnecting: false,
        };
        sessionRef.current = nextSession;
        setSession(nextSession);
        setSpotlightUserId(d.spotlight_user_id);

        for (const peerUid of d.existing_peers) {
          void sendOfferToPeer(d.link_id, peerUid);
        }
        return;
      }

      const active = sessionRef.current;
      if (!active) return;

      if (event.type === "lcall.peer_joined" && event.data.link_id === active.linkId) {
        const p = event.data.participant;
        setSession((prev) => {
          if (!prev || prev.participants.some((m) => m.user_id === p.user_id)) return prev;
          seqRef.current += 1;
          return {
            ...prev,
            participants: [
              ...prev.participants,
              {
                user_id: p.user_id,
                display_name: p.display_name,
                username: null,
                avatar_url: p.avatar_url,
                muted: p.muted,
                camera_off: p.camera_off,
                joined_seq: seqRef.current,
              },
            ],
          };
        });
        getOrCreatePeer(active.linkId, p.user_id);
        void rebalanceBitrates();
        return;
      }

      if (event.type === "lcall.peer_left" && event.data.link_id === active.linkId) {
        const uid = event.data.user_id;
        closePeer(uid);
        setSpotlightUserId((prev) => (prev === uid ? null : prev));
        setSession((prev) =>
          prev
            ? {
                ...prev,
                participants: prev.participants.filter((p) => p.user_id !== uid),
              }
            : prev
        );
        void rebalanceBitrates();
        return;
      }

      if (event.type === "lcall.media" && event.data.link_id === active.linkId) {
        const { user_id, muted, camera_off } = event.data;
        setSession((prev) =>
          prev
            ? {
                ...prev,
                participants: prev.participants.map((p) =>
                  p.user_id === user_id ? { ...p, muted, camera_off } : p
                ),
              }
            : prev
        );
        return;
      }

      if (event.type === "lcall.spotlight" && event.data.link_id === active.linkId) {
        setSpotlightUserId(event.data.target_user_id);
        return;
      }

      if (event.type === "lcall.removed" && event.data.link_id === active.linkId) {
        const msg = event.data.reason || "You were removed from the call.";
        cleanupCall(true);
        setTerminalReason(msg);
        showToast(msg, "info");
        return;
      }

      if (event.type === "lcall.ended" && event.data.link_id === active.linkId) {
        const msg =
          event.data.reason === "link_expired"
            ? "This call link has expired."
            : "The creator deleted this call link.";
        cleanupCall(true);
        setTerminalReason(msg);
        showToast(msg, "info");
        return;
      }

      if (event.type === "lcall.offer" && event.data.link_id === active.linkId) {
        const { from_user_id, sdp } = event.data;
        const entry = getOrCreatePeer(active.linkId, from_user_id);
        void (async () => {
          try {
            await entry.pc.setRemoteDescription(new RTCSessionDescription(sdp));
            await flushPendingIce(entry);
            const answer = await entry.pc.createAnswer();
            await entry.pc.setLocalDescription(answer);
            const peerTuples: Array<[number, RTCPeerConnection]> = [[from_user_id, entry.pc]];
            await applyGroupVideoQualityBudget(
              localStreamRef.current,
              peerTuples,
              Math.max(1, sessionRef.current?.participants.length ?? 2),
              spotlightRef.current !== null ? new Set([spotlightRef.current]) : undefined
            );
            signalSocket.send("lcall.answer", {
              link_id: active.linkId,
              to_user_id: from_user_id,
              sdp: entry.pc.localDescription?.toJSON() ?? answer,
            });
          } catch {
            // ignore
          }
        })();
        return;
      }

      if (event.type === "lcall.answer" && event.data.link_id === active.linkId) {
        const { from_user_id, sdp } = event.data;
        const entry = peersRef.current.get(from_user_id);
        if (!entry) return;
        void (async () => {
          try {
            await entry.pc.setRemoteDescription(new RTCSessionDescription(sdp));
            await flushPendingIce(entry);
          } catch {
            // ignore
          }
        })();
        return;
      }

      if (event.type === "lcall.ice" && event.data.link_id === active.linkId) {
        const { from_user_id, candidate } = event.data;
        const entry = getOrCreatePeer(active.linkId, from_user_id);
        if (entry.pc.remoteDescription) {
          void entry.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
        } else {
          entry.pendingIce.push(candidate);
        }
      }
    });
    return unsub;
  }, [
    cleanupCall,
    closePeer,
    currentUserId,
    flushPendingIce,
    getOrCreatePeer,
    rebalanceBitrates,
    sendOfferToPeer,
  ]);

  const joinWithToken = useCallback(
    async (
      token: string,
      preferredCallType: CallType,
      initialMuted: boolean,
      initialCameraOff: boolean,
      existingPreviewStream: MediaStream | null
    ) => {
      setJoining(true);
      setJoinError(null);
      setTerminalReason(null);

      let stream = existingPreviewStream;
      if (!stream) {
        try {
          const res = await acquireCallMedia(
            preferredCallType === "video" && !initialCameraOff ? "video" : "audio",
            GROUP_INITIAL_VIDEO_CONSTRAINTS
          );
          stream = res.stream;
          if (res.fellBackToVoice) {
            showToast("Camera unavailable — joined with voice only", "info");
          }
        } catch (err) {
          const msg = isPermissionError(err)
            ? "Microphone or camera permission denied."
            : err instanceof Error
              ? err.message
              : "Could not access microphone or camera.";
          setJoining(false);
          setJoinError(msg);
          showToast(msg, "error");
          return;
        }
      }

      if (stream) {
        stream.getAudioTracks().forEach((t) => {
          t.enabled = !initialMuted;
        });
        stream.getVideoTracks().forEach((t) => {
          t.enabled = !initialCameraOff;
        });
        localStreamRef.current = stream;
        setLocalStream(stream);
      }

      await loadIceServers();
      const sent = signalSocket.send("lcall.join", {
        token,
        muted: initialMuted,
        camera_off: initialCameraOff || !stream?.getVideoTracks().length,
      });
      if (!sent) {
        setJoining(false);
        const msg = "WebSocket is still connecting. Wait a moment and try again.";
        setJoinError(msg);
        showToast(msg, "error");
      }
    },
    [loadIceServers]
  );

  const leaveCall = useCallback(() => {
    const active = sessionRef.current;
    if (active) {
      signalSocket.send("lcall.leave", { link_id: active.linkId });
    }
    cleanupCall(true);
  }, [cleanupCall]);

  const toggleMute = useCallback(() => {
    const active = sessionRef.current;
    const stream = localStreamRef.current;
    if (!active || !stream) return;
    const nextMuted = !active.muted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setSession((prev) =>
      prev
        ? {
            ...prev,
            muted: nextMuted,
            participants: prev.participants.map((p) =>
              p.user_id === currentUserId ? { ...p, muted: nextMuted } : p
            ),
          }
        : prev
    );
    signalSocket.send("lcall.media", {
      link_id: active.linkId,
      muted: nextMuted,
    });
  }, [currentUserId]);

  const toggleCamera = useCallback(() => {
    const active = sessionRef.current;
    const stream = localStreamRef.current;
    if (!active || !stream || !active.hasLocalVideo) return;
    const nextOff = !active.cameraOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !nextOff;
    });
    setSession((prev) =>
      prev
        ? {
            ...prev,
            cameraOff: nextOff,
            participants: prev.participants.map((p) =>
              p.user_id === currentUserId ? { ...p, camera_off: nextOff } : p
            ),
          }
        : prev
    );
    signalSocket.send("lcall.media", {
      link_id: active.linkId,
      camera_off: nextOff,
    });
  }, [currentUserId]);

  const selectSpotlight = useCallback((userId: number | null) => {
    const active = sessionRef.current;
    if (!active) return;
    setSpotlightUserId((prev) => {
      const next = prev === userId ? null : userId;
      signalSocket.send("lcall.spotlight", {
        link_id: active.linkId,
        target_user_id: next,
      });
      return next;
    });
  }, []);

  const removeParticipant = useCallback((targetUserId: number) => {
    const active = sessionRef.current;
    if (!active || !active.isCreator) return;
    void callLinksApi.removeParticipant(active.linkId, targetUserId).catch((err) => {
      showToast(err instanceof Error ? err.message : "Could not remove participant", "error");
    });
  }, []);

  const replaceLocalStream = useCallback((nextStream: MediaStream) => {
    localStreamRef.current = nextStream;
    setLocalStream(nextStream);
    setSession((prev) =>
      prev
        ? {
            ...prev,
            hasLocalVideo: nextStream.getVideoTracks().length > 0,
            isFrontCamera: isTrackFrontCamera(nextStream.getVideoTracks()[0]),
          }
        : prev
    );
  }, []);

  const setFrontCamera = useCallback((isFront: boolean) => {
    setSession((prev) => (prev ? { ...prev, isFrontCamera: isFront } : prev));
  }, []);

  const getPeerConnections = useCallback(
    () => Array.from(peersRef.current.values()).map((entry) => entry.pc),
    []
  );

  return {
    session,
    localStream,
    peerMedia,
    spotlightUserId,
    joining,
    joinError,
    terminalReason,
    joinWithToken,
    leaveCall,
    toggleMute,
    toggleCamera,
    selectSpotlight,
    removeParticipant,
    replaceLocalStream,
    setFrontCamera,
    getPeerConnections,
    rebalanceBitrates,
    cleanupCall,
  };
}
