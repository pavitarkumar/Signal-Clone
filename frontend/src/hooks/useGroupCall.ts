"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { showToast } from "@/components/ui/Toast";
import { callsApi } from "@/lib/api";
import { signalSocket } from "@/lib/socket";
import { isTrackFrontCamera } from "@/lib/mediaDevices";
import {
  GROUP_INITIAL_VIDEO_CONSTRAINTS,
  acquireCallMedia,
  applyGroupVideoQualityBudget,
  extractCandidateType,
  stopMediaStream,
} from "@/lib/webrtc";
import type {
  CallType,
  ConversationItemData,
  GroupCallParticipantData,
  GroupCallRingData,
  GroupCallStateData,
  IceServerConfig,
} from "@/types/chat";

export interface PeerMediaState {
  audioStream: MediaStream | null;
  videoStream: MediaStream | null;
  hasVideo: boolean;
}

export interface GroupCallSessionView {
  callId: string;
  conversationId: number;
  groupTitle: string;
  callType: CallType;
  participants: GroupCallParticipantData[];
  maxParticipants: number;
  durationSeconds: number;
  muted: boolean;
  cameraOff: boolean;
  hasLocalVideo: boolean;
  isFrontCamera: boolean;
  reconnecting: boolean;
}

function dedupeParticipants(list: GroupCallParticipantData[]): GroupCallParticipantData[] {
  const seen = new Set<number>();
  const out: GroupCallParticipantData[] = [];
  for (const p of list) {
    if (!seen.has(p.user_id)) {
      seen.add(p.user_id);
      out.push(p);
    }
  }
  return out;
}

export function useGroupCall(currentUserId: number | null, isExternalCallBusy: boolean) {
  const [activeCallsByConv, setActiveCallsByConv] = useState<Record<number, GroupCallStateData>>({});
  const [incomingRing, setIncomingRing] = useState<GroupCallRingData | null>(null);
  const [session, setSession] = useState<GroupCallSessionView | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [peerMedia, setPeerMedia] = useState<Record<number, PeerMediaState>>({});
  const [spotlightUserId, setSpotlightUserId] = useState<number | null>(null);

  const sessionRef = useRef<GroupCallSessionView | null>(null);
  const incomingRingRef = useRef<GroupCallRingData | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pendingStreamRef = useRef<MediaStream | null>(null);
  const pendingConvIdRef = useRef<number | null>(null);
  const pendingFallbackVoiceRef = useRef(false);
  const peersRef = useRef<Map<number, RTCPeerConnection>>(new Map());
  const remoteStreamsRef = useRef<Map<number, MediaStream>>(new Map());
  const remoteTrackKeysRef = useRef<Map<number, { audio: string; video: string }>>(new Map());
  const iceQueuesRef = useRef<Map<number, RTCIceCandidateInit[]>>(new Map());
  const remoteDescSetRef = useRef<Map<number, boolean>>(new Map());
  const peerSpotlightsRef = useRef<Map<number, number | null>>(new Map());
  const disconnectedPeersRef = useRef<Set<number>>(new Set());
  const socketDisconnectedRef = useRef(false);
  const iceServersRef = useRef<IceServerConfig[]>([{ urls: ["stun:stun.l.google.com:19302"] }]);
  const durationTimerRef = useRef<number | null>(null);
  const ringTimerRef = useRef<number | null>(null);
  const busyRef = useRef(isExternalCallBusy);
  busyRef.current = isExternalCallBusy;

  const syncSession = useCallback((next: GroupCallSessionView | null) => {
    sessionRef.current = next;
    setSession(next);
  }, []);

  const syncIncomingRing = useCallback((next: GroupCallRingData | null) => {
    incomingRingRef.current = next;
    setIncomingRing(next);
    if (ringTimerRef.current !== null) {
      window.clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    if (next) {
      ringTimerRef.current = window.setTimeout(() => {
        ringTimerRef.current = null;
        if (incomingRingRef.current?.call_id === next.call_id) {
          syncIncomingRing(null);
        }
      }, 30_000);
    }
  }, []);

  const closePeer = useCallback((peerId: number) => {
    const pc = peersRef.current.get(peerId);
    if (pc) {
      pc.ontrack = null;
      pc.onicecandidate = null;
      pc.onconnectionstatechange = null;
      pc.close();
      peersRef.current.delete(peerId);
    }
    stopMediaStream(remoteStreamsRef.current.get(peerId));
    remoteStreamsRef.current.delete(peerId);
    remoteTrackKeysRef.current.delete(peerId);
    iceQueuesRef.current.delete(peerId);
    remoteDescSetRef.current.delete(peerId);
    peerSpotlightsRef.current.delete(peerId);
    disconnectedPeersRef.current.delete(peerId);
    setPeerMedia((prev) => {
      if (!(peerId in prev)) return prev;
      const next = { ...prev };
      delete next[peerId];
      return next;
    });
  }, []);

  const cleanupGroupCall = useCallback(() => {
    if (durationTimerRef.current !== null) {
      window.clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }
    for (const peerId of Array.from(peersRef.current.keys())) {
      closePeer(peerId);
    }
    stopMediaStream(pendingStreamRef.current);
    pendingStreamRef.current = null;
    pendingConvIdRef.current = null;
    pendingFallbackVoiceRef.current = false;
    stopMediaStream(localStreamRef.current);
    localStreamRef.current = null;
    setLocalStream(null);
    setPeerMedia({});
    setSpotlightUserId(null);
    peerSpotlightsRef.current.clear();
    disconnectedPeersRef.current.clear();
    syncSession(null);
  }, [closePeer, syncSession]);

  const reapplyQualityBudget = useCallback(async () => {
    const curr = sessionRef.current;
    if (!curr || !currentUserId) return;
    const spotlighters = new Set<number>();
    for (const [viewerId, targetId] of peerSpotlightsRef.current.entries()) {
      if (targetId === currentUserId) spotlighters.add(viewerId);
    }
    await applyGroupVideoQualityBudget(
      localStreamRef.current,
      peersRef.current.entries(),
      curr.participants.length,
      spotlighters
    );
  }, [currentUserId]);

  const leaveCall = useCallback(() => {
    const curr = sessionRef.current;
    if (curr) {
      signalSocket.send("gcall.leave", { conversation_id: curr.conversationId, call_id: curr.callId });
    }
    cleanupGroupCall();
  }, [cleanupGroupCall]);

  const loadIceServers = useCallback(async () => {
    try {
      const res = await callsApi.getIceServers();
      if (res.ice_servers.length > 0) {
        iceServersRef.current = res.ice_servers;
      }
    } catch {
      // keep default STUN
    }
    return iceServersRef.current;
  }, []);

  const fetchActiveGroupCalls = useCallback(async () => {
    if (!currentUserId) return;
    try {
      const res = await callsApi.getActiveGroupCalls();
      const map: Record<number, GroupCallStateData> = {};
      for (const item of res.active_calls) {
        if (item.active) map[item.conversation_id] = item;
      }
      setActiveCallsByConv(map);
    } catch {
      // non-fatal hydration error
    }
  }, [currentUserId]);

  const flushIceQueue = useCallback(async (peerId: number) => {
    const pc = peersRef.current.get(peerId);
    if (!pc || !remoteDescSetRef.current.get(peerId)) return;
    const queue = iceQueuesRef.current.get(peerId);
    if (!queue || queue.length === 0) return;
    while (queue.length > 0) {
      const cand = queue.shift();
      if (!cand) continue;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // ignore stale ICE
      }
    }
  }, []);

  const createPeerConnection = useCallback(
    (callId: string, peerId: number, stream: MediaStream, callType: CallType) => {
      closePeer(peerId);
      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
      peersRef.current.set(peerId, pc);
      remoteDescSetRef.current.set(peerId, false);
      if (!iceQueuesRef.current.has(peerId)) {
        iceQueuesRef.current.set(peerId, []);
      }

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      // Allow voice-only participant in a group video call to still receive remote video streams
      if (callType === "video" && stream.getVideoTracks().length === 0) {
        try {
          pc.addTransceiver("video", { direction: "recvonly" });
        } catch {
          // ignore if unsupported
        }
      }

      const remote = new MediaStream();
      remoteStreamsRef.current.set(peerId, remote);

      const syncRemotePeerStreams = () => {
        const audioTracks = remote.getAudioTracks();
        const videoTracks = remote.getVideoTracks();
        const audioKey = audioTracks.map((t) => t.id).sort().join(",");
        const videoKey = videoTracks.map((t) => t.id).sort().join(",");
        const prevKeys = remoteTrackKeysRef.current.get(peerId);
        const hasVideo = videoTracks.some((t) => t.readyState === "live" && !t.muted);

        if (!prevKeys || prevKeys.audio !== audioKey || prevKeys.video !== videoKey) {
          remoteTrackKeysRef.current.set(peerId, { audio: audioKey, video: videoKey });
          setPeerMedia((prev) => ({
            ...prev,
            [peerId]: {
              audioStream: audioTracks.length > 0 ? new MediaStream(audioTracks) : null,
              videoStream: videoTracks.length > 0 ? new MediaStream(videoTracks) : null,
              hasVideo,
            },
          }));
        } else {
          setPeerMedia((prev) => {
            const existing = prev[peerId];
            if (!existing || existing.hasVideo === hasVideo) return prev;
            return { ...prev, [peerId]: { ...existing, hasVideo } };
          });
        }
      };

      pc.ontrack = (event) => {
        const track = event.track;
        track.enabled = true;
        if (!remote.getTracks().some((t) => t.id === track.id)) {
          remote.addTrack(track);
        }
        syncRemotePeerStreams();
        track.onended = syncRemotePeerStreams;
        track.onmute = syncRemotePeerStreams;
        track.onunmute = syncRemotePeerStreams;
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        const candType = extractCandidateType(event.candidate.candidate);
        console.info("[GroupWebRTC] Local ICE candidate", { peerId, type: candType });
        signalSocket.send("gcall.ice", {
          call_id: callId,
          to_user_id: peerId,
          candidate: event.candidate.toJSON(),
        });
      };

      const refreshReconnecting = () => {
        const curr = sessionRef.current;
        if (!curr) return;
        const anyReconnecting = socketDisconnectedRef.current || disconnectedPeersRef.current.size > 0;
        if (curr.reconnecting !== anyReconnecting) {
          syncSession({ ...curr, reconnecting: anyReconnecting });
        }
      };

      pc.oniceconnectionstatechange = () => {
        const st = pc.iceConnectionState;
        if (st === "disconnected" || st === "failed") {
          disconnectedPeersRef.current.add(peerId);
        } else if (st === "connected" || st === "completed") {
          disconnectedPeersRef.current.delete(peerId);
        }
        refreshReconnecting();
      };

      pc.onconnectionstatechange = () => {
        const st = pc.connectionState;
        if (st === "disconnected" || st === "failed") {
          disconnectedPeersRef.current.add(peerId);
        } else if (st === "connected") {
          disconnectedPeersRef.current.delete(peerId);
        }
        refreshReconnecting();
      };

      return pc;
    },
    [closePeer, syncSession]
  );

  const prepareAndSend = useCallback(
    async (
      convId: number,
      requestedType: CallType,
      wsEvent: "gcall.start" | "gcall.join"
    ) => {
      if (sessionRef.current || busyRef.current || pendingConvIdRef.current !== null) {
        showToast("Finish your current call first", "info");
        return;
      }
      pendingConvIdRef.current = convId;
      try {
        const videoConstraint =
          requestedType === "video" ? GROUP_INITIAL_VIDEO_CONSTRAINTS : false;
        const { stream, fellBackToVoice } = await acquireCallMedia(requestedType, videoConstraint);
        if (fellBackToVoice) {
          showToast("No camera detected — joining with voice", "info");
        }
        await loadIceServers();
        pendingStreamRef.current = stream;
        pendingFallbackVoiceRef.current = fellBackToVoice;

        const ok = signalSocket.send(wsEvent, {
          conversation_id: convId,
          call_type: fellBackToVoice ? "audio" : requestedType,
        });
        if (!ok) {
          stopMediaStream(stream);
          pendingStreamRef.current = null;
          pendingConvIdRef.current = null;
          showToast("Connection lost — please wait for reconnect", "error");
        }
      } catch (err) {
        pendingConvIdRef.current = null;
        stopMediaStream(pendingStreamRef.current);
        pendingStreamRef.current = null;
        showToast(err instanceof Error ? err.message : "Could not join group call", "error");
      }
    },
    [loadIceServers]
  );

  const startGroupCall = useCallback(
    async (conv: ConversationItemData, callType: CallType) => {
      if (conv.type !== "group" || !conv.is_member) return;
      const existing = activeCallsByConv[conv.id];
      if (existing?.active) {
        if (existing.is_full) {
          showToast("Call is full (maximum 5 participants)", "info");
          return;
        }
        await prepareAndSend(conv.id, callType, "gcall.join");
        return;
      }
      await prepareAndSend(conv.id, callType, "gcall.start");
    },
    [activeCallsByConv, prepareAndSend]
  );

  const joinGroupCall = useCallback(
    async (conversationId: number, callType: CallType) => {
      const existing = activeCallsByConv[conversationId];
      if (existing?.is_full) {
        showToast("Call is full (maximum 5 participants)", "info");
        return;
      }
      syncIncomingRing(null);
      await prepareAndSend(conversationId, callType, "gcall.join");
    },
    [activeCallsByConv, prepareAndSend, syncIncomingRing]
  );

  const declineGroupRing = useCallback(
    (conversationId: number) => {
      syncIncomingRing(null);
      signalSocket.send("gcall.decline", { conversation_id: conversationId });
    },
    [syncIncomingRing]
  );

  const toggleMute = useCallback(() => {
    const curr = sessionRef.current;
    const stream = localStreamRef.current;
    if (!curr || !stream) return;
    const nextMuted = !curr.muted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    syncSession({ ...curr, muted: nextMuted });
    signalSocket.send("gcall.media", {
      call_id: curr.callId,
      muted: nextMuted,
      camera_off: curr.cameraOff,
    });
  }, [syncSession]);

  const replaceLocalStream = useCallback((nextStream: MediaStream) => {
    localStreamRef.current = nextStream;
    setLocalStream(nextStream);
  }, []);

  const setIsFrontCamera = useCallback(
    (isFrontCamera: boolean) => {
      if (sessionRef.current) {
        syncSession({ ...sessionRef.current, isFrontCamera });
      }
    },
    [syncSession]
  );

  const getPeerConnections = useCallback(
    () => Array.from(peersRef.current.values()),
    []
  );

  const selectSpotlight = useCallback((userId: number | null) => {
    setSpotlightUserId((prev) => {
      const next = prev === userId ? null : userId;
      const curr = sessionRef.current;
      if (curr) {
        signalSocket.send("gcall.spotlight", {
          call_id: curr.callId,
          target_user_id: next,
        });
      }
      return next;
    });
  }, []);

  const toggleCamera = useCallback(() => {
    const curr = sessionRef.current;
    const stream = localStreamRef.current;
    if (!curr || !stream || !curr.hasLocalVideo) return;
    const nextOff = !curr.cameraOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !nextOff;
    });
    syncSession({ ...curr, cameraOff: nextOff });
    signalSocket.send("gcall.media", {
      call_id: curr.callId,
      muted: curr.muted,
      camera_off: nextOff,
    });
  }, [syncSession]);

  useEffect(() => {
    if (!currentUserId) {
      cleanupGroupCall();
      syncIncomingRing(null);
      setActiveCallsByConv({});
      return;
    }

    void fetchActiveGroupCalls();
    const unsubReconnect = signalSocket.onReconnect(() => {
      void fetchActiveGroupCalls();
    });

    const unsubEvents = signalSocket.subscribe((event) => {
      if (event.type === "gcall.state") {
        const st = event.data;
        setActiveCallsByConv((prev) => {
          const next = { ...prev };
          if (st.active) next[st.conversation_id] = st;
          else delete next[st.conversation_id];
          return next;
        });
        if (!st.active && incomingRingRef.current?.conversation_id === st.conversation_id) {
          syncIncomingRing(null);
        }
        return;
      }

      if (event.type === "gcall.ring") {
        if (sessionRef.current || busyRef.current) return;
        syncIncomingRing(event.data);
        return;
      }

      if (event.type === "gcall.ring_dismissed") {
        if (incomingRingRef.current?.conversation_id === event.data.conversation_id) {
          syncIncomingRing(null);
        }
        return;
      }

      if (event.type === "gcall.joined") {
        const d = event.data;
        const stream = pendingStreamRef.current;
        pendingStreamRef.current = null;
        pendingConvIdRef.current = null;
        const fellBackVoice = pendingFallbackVoiceRef.current;
        pendingFallbackVoiceRef.current = false;

        if (!stream) {
          signalSocket.send("gcall.leave", { conversation_id: d.conversation_id, call_id: d.call_id });
          return;
        }
        localStreamRef.current = stream;
        setLocalStream(stream);
        syncIncomingRing(null);

        const hasLocalVideo = stream.getVideoTracks().length > 0;
        const cameraOff = d.call_type === "audio" || !hasLocalVideo || fellBackVoice;
        const uniqueParticipants = dedupeParticipants(d.participants);
        const nextSession: GroupCallSessionView = {
          callId: d.call_id,
          conversationId: d.conversation_id,
          groupTitle: d.group_title,
          callType: d.call_type,
          participants: uniqueParticipants,
          maxParticipants: d.max_participants,
          durationSeconds: 0,
          muted: false,
          cameraOff,
          hasLocalVideo,
          isFrontCamera: isTrackFrontCamera(stream.getVideoTracks()[0], true),
          reconnecting: socketDisconnectedRef.current,
        };
        syncSession(nextSession);

        if (durationTimerRef.current !== null) {
          window.clearInterval(durationTimerRef.current);
        }
        durationTimerRef.current = window.setInterval(() => {
          if (!sessionRef.current) return;
          syncSession({
            ...sessionRef.current,
            durationSeconds: sessionRef.current.durationSeconds + 1,
          });
        }, 1000);

        if (fellBackVoice && d.call_type === "video") {
          signalSocket.send("gcall.media", {
            call_id: d.call_id,
            muted: false,
            camera_off: true,
          });
        }

        // Glare-free mesh: ONLY the newest joiner creates offers to each existing peer
        void (async () => {
          for (const peer of d.existing_peers) {
            if (peer.user_id === currentUserId) continue;
            const pc = createPeerConnection(d.call_id, peer.user_id, stream, d.call_type);
            try {
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              signalSocket.send("gcall.offer", {
                call_id: d.call_id,
                to_user_id: peer.user_id,
                sdp: offer,
              });
            } catch {
              closePeer(peer.user_id);
            }
          }
          await reapplyQualityBudget();
        })();
        return;
      }

      if (event.type === "gcall.peer_joined") {
        const curr = sessionRef.current;
        if (!curr || curr.callId !== event.data.call_id) return;
        syncSession({ ...curr, participants: dedupeParticipants(event.data.participants) });
        void reapplyQualityBudget();
        return;
      }

      if (event.type === "gcall.offer") {
        const d = event.data;
        const curr = sessionRef.current;
        const stream = localStreamRef.current;
        if (!curr || !stream || curr.callId !== d.call_id) return;
        const pc =
          peersRef.current.get(d.from_user_id) ??
          createPeerConnection(d.call_id, d.from_user_id, stream, curr.callType);
        void (async () => {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(d.sdp));
            remoteDescSetRef.current.set(d.from_user_id, true);
            await flushIceQueue(d.from_user_id);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            signalSocket.send("gcall.answer", {
              call_id: d.call_id,
              to_user_id: d.from_user_id,
              sdp: answer,
            });
            await reapplyQualityBudget();
          } catch {
            closePeer(d.from_user_id);
          }
        })();
        return;
      }

      if (event.type === "gcall.answer") {
        const d = event.data;
        const curr = sessionRef.current;
        const pc = peersRef.current.get(d.from_user_id);
        if (!curr || !pc || curr.callId !== d.call_id) return;
        void (async () => {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(d.sdp));
            remoteDescSetRef.current.set(d.from_user_id, true);
            await flushIceQueue(d.from_user_id);
          } catch {
            closePeer(d.from_user_id);
          }
        })();
        return;
      }

      if (event.type === "gcall.ice") {
        const d = event.data;
        const curr = sessionRef.current;
        if (!curr || curr.callId !== d.call_id) return;
        const pc = peersRef.current.get(d.from_user_id);
        if (pc && remoteDescSetRef.current.get(d.from_user_id)) {
          void pc.addIceCandidate(new RTCIceCandidate(d.candidate)).catch(() => {});
        } else {
          const list = iceQueuesRef.current.get(d.from_user_id) ?? [];
          list.push(d.candidate);
          iceQueuesRef.current.set(d.from_user_id, list);
        }
        return;
      }

      if (event.type === "gcall.media") {
        const d = event.data;
        const curr = sessionRef.current;
        if (!curr || curr.callId !== d.call_id) return;
        syncSession({
          ...curr,
          participants: curr.participants.map((p) =>
            p.user_id === d.user_id ? { ...p, muted: d.muted, camera_off: d.camera_off } : p
          ),
        });
        return;
      }

      if (event.type === "gcall.spotlight") {
        const d = event.data;
        const curr = sessionRef.current;
        if (!curr || curr.callId !== d.call_id) return;
        peerSpotlightsRef.current.set(d.viewer_user_id, d.target_user_id);
        void reapplyQualityBudget();
        return;
      }

      if (event.type === "gcall.peer_left") {
        const d = event.data;
        const curr = sessionRef.current;
        if (!curr || curr.callId !== d.call_id) return;
        closePeer(d.user_id);
        const deduped = dedupeParticipants(d.participants);
        setSpotlightUserId((prev) => (prev === d.user_id ? null : prev));
        syncSession({
          ...curr,
          participants: deduped,
          reconnecting: socketDisconnectedRef.current || disconnectedPeersRef.current.size > 0,
        });
        void reapplyQualityBudget();
        return;
      }

      if (event.type === "gcall.removed") {
        const d = event.data;
        if (incomingRingRef.current?.conversation_id === d.conversation_id) {
          syncIncomingRing(null);
        }
        if (sessionRef.current?.callId === d.call_id) {
          showToast("You were removed from the group", "info");
          cleanupGroupCall();
        }
        return;
      }

      if (event.type === "gcall.error") {
        if (pendingConvIdRef.current !== null && !sessionRef.current) {
          stopMediaStream(pendingStreamRef.current);
          pendingStreamRef.current = null;
          pendingConvIdRef.current = null;
        }
        showToast(event.data.detail || "Group call error", "info");
      }
    });

    const unsubStatus = signalSocket.onStatusChange((st) => {
      socketDisconnectedRef.current = st === "disconnected";
      const curr = sessionRef.current;
      if (!curr) return;
      const reconnecting = socketDisconnectedRef.current || disconnectedPeersRef.current.size > 0;
      if (curr.reconnecting !== reconnecting) {
        syncSession({ ...curr, reconnecting });
      }
    });

    const onBeforeUnload = () => {
      if (sessionRef.current) {
        signalSocket.send("gcall.leave", {
          conversation_id: sessionRef.current.conversationId,
          call_id: sessionRef.current.callId,
        });
      }
      stopMediaStream(localStreamRef.current);
      stopMediaStream(pendingStreamRef.current);
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("pagehide", onBeforeUnload);
    return () => {
      unsubStatus();
      unsubReconnect();
      unsubEvents();
      if (ringTimerRef.current !== null) {
        window.clearTimeout(ringTimerRef.current);
        ringTimerRef.current = null;
      }
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("pagehide", onBeforeUnload);
      cleanupGroupCall();
    };
  }, [
    cleanupGroupCall,
    closePeer,
    createPeerConnection,
    currentUserId,
    fetchActiveGroupCalls,
    flushIceQueue,
    reapplyQualityBudget,
    syncIncomingRing,
    syncSession,
  ]);

  return {
    activeCallsByConv,
    incomingRing,
    session,
    localStream,
    peerMedia,
    spotlightUserId,
    selectSpotlight,
    startGroupCall,
    joinGroupCall,
    declineGroupRing,
    leaveCall,
    toggleMute,
    toggleCamera,
    replaceLocalStream,
    setIsFrontCamera,
    getPeerConnections,
    reapplyQualityBudget,
  };
}
