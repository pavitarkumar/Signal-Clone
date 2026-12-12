"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { showToast } from "@/components/ui/Toast";
import { callsApi } from "@/lib/api";
import { signalSocket } from "@/lib/socket";
import { acquireCallMedia, extractCandidateType, stopMediaStream } from "@/lib/webrtc";
import { isTrackFrontCamera } from "@/lib/mediaDevices";
import type { CallStatus, CallType, ConversationItemData, IceServerConfig } from "@/types/chat";

export interface CallSessionView {
  callId: string;
  conversationId: number;
  role: "caller" | "callee";
  status: Exclude<CallStatus, "idle">;
  callType: CallType;
  peerName: string;
  peerAvatarUrl: string | null;
  hasLocalVideo: boolean;
  hasRemoteVideo: boolean;
  muted: boolean;
  cameraOff: boolean;
  isFrontCamera: boolean;
  reconnecting: boolean;
  durationSeconds: number;
}

export function useWebRTC(currentUserId: number | null) {
  const [call, setCall] = useState<CallSessionView | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteAudioStream, setRemoteAudioStream] = useState<MediaStream | null>(null);
  const [remoteVideoStream, setRemoteVideoStream] = useState<MediaStream | null>(null);

  const callRef = useRef<CallSessionView | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioIdsRef = useRef<string>("");
  const remoteVideoIdsRef = useRef<string>("");
  const iceServersRef = useRef<IceServerConfig[]>([{ urls: ["stun:stun.l.google.com:19302"] }]);
  const hasTurnRef = useRef(false);
  const relaySeenRef = useRef(false);
  const iceQueueRef = useRef<RTCIceCandidateInit[]>([]);
  const remoteDescSetRef = useRef(false);
  const acceptedHereRef = useRef(false);
  const iceRestartTriedRef = useRef(false);
  const durationTimerRef = useRef<number | null>(null);
  const disconnectGraceRef = useRef<number | null>(null);

  const syncCall = useCallback((next: CallSessionView | null) => {
    callRef.current = next;
    setCall(next);
  }, []);

  const cleanupCall = useCallback(() => {
    if (durationTimerRef.current !== null) {
      window.clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }
    if (disconnectGraceRef.current !== null) {
      window.clearTimeout(disconnectGraceRef.current);
      disconnectGraceRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.ontrack = null;
      pcRef.current.onicecandidate = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    stopMediaStream(localStreamRef.current);
    stopMediaStream(remoteStreamRef.current);
    localStreamRef.current = null;
    remoteStreamRef.current = null;
    remoteAudioIdsRef.current = "";
    remoteVideoIdsRef.current = "";
    setLocalStream(null);
    setRemoteAudioStream(null);
    setRemoteVideoStream(null);
    iceQueueRef.current = [];
    remoteDescSetRef.current = false;
    acceptedHereRef.current = false;
    iceRestartTriedRef.current = false;
    relaySeenRef.current = false;
    syncCall(null);
  }, [syncCall]);

  const endCall = useCallback(
    (reason = "ended") => {
      const curr = callRef.current;
      if (!curr) return;
      if (curr.callId) {
        signalSocket.send("call.end", { call_id: curr.callId, reason });
      }
      cleanupCall();
    },
    [cleanupCall]
  );

  const flushIceQueue = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc || !remoteDescSetRef.current) return;
    while (iceQueueRef.current.length > 0) {
      const cand = iceQueueRef.current.shift();
      if (!cand) continue;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // ignore stale ICE candidates after renegotiation/close
      }
    }
  }, []);

  const createPeerConnection = useCallback(
    (callId: string, stream: MediaStream, servers: IceServerConfig[]) => {
      const pc = new RTCPeerConnection({ iceServers: servers });
      pcRef.current = pc;
      remoteDescSetRef.current = false;
      iceRestartTriedRef.current = false;
      relaySeenRef.current = false;
      iceQueueRef.current = [];

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      console.info("[WebRTC] PeerConnection created", {
        audioTracks: stream.getAudioTracks().length,
        videoTracks: stream.getVideoTracks().length,
        iceServerCount: servers.length,
        hasTurn: hasTurnRef.current,
      });

      const remote = new MediaStream();
      remoteStreamRef.current = remote;

      const syncRemoteStreams = () => {
        const audioTracks = remote.getAudioTracks();
        const videoTracks = remote.getVideoTracks();
        const audioKey = audioTracks.map((t) => t.id).sort().join(",");
        const videoKey = videoTracks.map((t) => t.id).sort().join(",");

        // Only replace audio stream reference when audio tracks actually change so <audio> never resets on video arrival
        if (audioKey !== remoteAudioIdsRef.current) {
          remoteAudioIdsRef.current = audioKey;
          setRemoteAudioStream(audioTracks.length > 0 ? new MediaStream(audioTracks) : null);
        }
        if (videoKey !== remoteVideoIdsRef.current) {
          remoteVideoIdsRef.current = videoKey;
          setRemoteVideoStream(videoTracks.length > 0 ? new MediaStream(videoTracks) : null);
        }

        const hasVideo = videoTracks.some((t) => t.readyState === "live" && !t.muted);
        if (callRef.current) {
          syncCall({ ...callRef.current, hasRemoteVideo: hasVideo });
        }
      };

      pc.ontrack = (event) => {
        const track = event.track;
        track.enabled = true;
        if (!remote.getTracks().some((t) => t.id === track.id)) {
          remote.addTrack(track);
        }
        console.info("[WebRTC] Remote track received", {
          kind: track.kind,
          readyState: track.readyState,
          muted: track.muted,
        });
        syncRemoteStreams();
        track.onended = syncRemoteStreams;
        track.onmute = syncRemoteStreams;
        track.onunmute = syncRemoteStreams;
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          const candType = extractCandidateType(event.candidate.candidate);
          if (candType === "relay") relaySeenRef.current = true;
          console.info("[WebRTC] Local ICE candidate", { type: candType });
          signalSocket.send("call.ice", {
            call_id: callId,
            candidate: event.candidate.toJSON(),
          });
        } else {
          console.info("[WebRTC] Local ICE gathering complete", {
            relayCandidateSeen: relaySeenRef.current,
          });
        }
      };

      const markConnected = () => {
        if (disconnectGraceRef.current !== null) {
          window.clearTimeout(disconnectGraceRef.current);
          disconnectGraceRef.current = null;
        }
        iceRestartTriedRef.current = false;
        if (callRef.current && (callRef.current.status !== "active" || callRef.current.reconnecting)) {
          syncCall({ ...callRef.current, status: "active", reconnecting: false });
          if (durationTimerRef.current === null) {
            durationTimerRef.current = window.setInterval(() => {
              if (!callRef.current || callRef.current.status !== "active") return;
              syncCall({
                ...callRef.current,
                durationSeconds: callRef.current.durationSeconds + 1,
              });
            }, 1000);
          }
        }
      };

      const handleTemporaryDisconnect = (source: string) => {
        const curr = callRef.current;
        if (!curr) return;
        syncCall({ ...curr, reconnecting: true });
        console.info("[WebRTC] Temporary disconnect detected", { source, role: curr.role });
        if (!iceRestartTriedRef.current && curr.role === "caller") {
          iceRestartTriedRef.current = true;
          showToast("Reconnecting call...", "info");
          if (typeof pc.restartIce === "function") {
            pc.restartIce();
          }
          void (async () => {
            try {
              const offer = await pc.createOffer({ iceRestart: true });
              await pc.setLocalDescription(offer);
              console.info("[WebRTC] Sent ICE restart offer");
              signalSocket.send("call.offer", { call_id: curr.callId, sdp: offer });
            } catch {
              // fallback to grace timeout check below
            }
          })();
        }

        if (disconnectGraceRef.current === null) {
          disconnectGraceRef.current = window.setTimeout(() => {
            disconnectGraceRef.current = null;
            const iceState = pcRef.current?.iceConnectionState;
            const connState = pcRef.current?.connectionState;
            if (iceState === "disconnected" || connState === "disconnected" || connState === "failed") {
              showToast(
                hasTurnRef.current
                  ? "Call dropped due to network loss"
                  : "Connection lost — TURN server may be needed for this network",
                "error"
              );
              endCall("network_drop");
            }
          }, 7000);
        }
      };

      const handleFailure = (source: string) => {
        console.warn("[WebRTC] Connection failed", {
          source,
          hasTurn: hasTurnRef.current,
          relaySeen: relaySeenRef.current,
        });
        showToast(
          hasTurnRef.current
            ? "Call connection failed"
            : "Connection failed — no TURN relay configured for cross-network calls",
          "error"
        );
        endCall("network_drop");
      };

      pc.oniceconnectionstatechange = () => {
        const state = pc.iceConnectionState;
        console.info("[WebRTC] ICE state:", state);
        if (state === "connected" || state === "completed") {
          markConnected();
        } else if (state === "disconnected") {
          handleTemporaryDisconnect("ice");
        } else if (state === "failed") {
          handleFailure("ice");
        }
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        console.info("[WebRTC] Connection state:", state);
        if (state === "connected") {
          markConnected();
        } else if (state === "disconnected") {
          handleTemporaryDisconnect("pc");
        } else if (state === "failed") {
          handleFailure("pc");
        }
      };

      return pc;
    },
    [endCall, syncCall]
  );

  const loadIceServers = useCallback(async (): Promise<IceServerConfig[]> => {
    try {
      const res = await callsApi.getIceServers();
      if (res.ice_servers.length > 0) {
        iceServersRef.current = res.ice_servers;
        hasTurnRef.current = Boolean(res.has_turn ?? res.ice_servers.length > 1);
        console.info("[WebRTC] Loaded ICE config", {
          serverCount: res.ice_servers.length,
          hasTurn: hasTurnRef.current,
        });
        return res.ice_servers;
      }
    } catch {
      // fall back to default STUN server
    }
    return iceServersRef.current;
  }, []);

  const startCall = useCallback(
    async (conv: ConversationItemData, requestedType: CallType) => {
      if (conv.type !== "direct") {
        showToast("Calls are only available in 1-to-1 chats", "info");
        return;
      }
      if (callRef.current) {
        showToast("Finish your current call first", "info");
        return;
      }

      try {
        const { stream, effectiveType, fellBackToVoice } = await acquireCallMedia(requestedType);
        if (fellBackToVoice) {
          showToast("No camera detected — switching to voice call", "info");
        }
        const servers = await loadIceServers();
        const sent = signalSocket.send("call.invite", {
          conversation_id: conv.id,
          call_type: effectiveType,
        });
        if (!sent) {
          stopMediaStream(stream);
          showToast("Connection lost — please wait for reconnect", "error");
          return;
        }

        localStreamRef.current = stream;
        setLocalStream(stream);
        syncCall({
          callId: "",
          conversationId: conv.id,
          role: "caller",
          status: "outgoing",
          callType: effectiveType,
          peerName: conv.title,
          peerAvatarUrl: conv.avatar_url,
          hasLocalVideo: stream.getVideoTracks().length > 0,
          hasRemoteVideo: false,
          muted: false,
          cameraOff: effectiveType === "audio",
          isFrontCamera: isTrackFrontCamera(stream.getVideoTracks()[0], true),
          reconnecting: false,
          durationSeconds: 0,
        });
        iceServersRef.current = servers;
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Could not start call", "error");
      }
    },
    [loadIceServers, syncCall]
  );

  const acceptCall = useCallback(async () => {
    const curr = callRef.current;
    if (!curr || curr.status !== "incoming") return;
    acceptedHereRef.current = true;
    try {
      const { stream, effectiveType, fellBackToVoice } = await acquireCallMedia(curr.callType);
      if (fellBackToVoice) {
        showToast("No camera found — answered with voice only", "info");
      }
      const servers = await loadIceServers();
      localStreamRef.current = stream;
      setLocalStream(stream);
      createPeerConnection(curr.callId, stream, servers);
      syncCall({
        ...curr,
        status: "connecting",
        callType: effectiveType,
        hasLocalVideo: stream.getVideoTracks().length > 0,
        cameraOff: effectiveType === "audio",
        isFrontCamera: isTrackFrontCamera(stream.getVideoTracks()[0], true),
        reconnecting: false,
      });
      signalSocket.send("call.accept", { call_id: curr.callId });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Mic/camera permission denied", "error");
      signalSocket.send("call.reject", { call_id: curr.callId });
      cleanupCall();
    }
  }, [cleanupCall, createPeerConnection, loadIceServers, syncCall]);

  const rejectCall = useCallback(() => {
    const curr = callRef.current;
    if (!curr) return;
    if (curr.role === "callee" && curr.status === "incoming") {
      signalSocket.send("call.reject", { call_id: curr.callId });
    } else {
      endCall("cancelled");
      return;
    }
    cleanupCall();
  }, [cleanupCall, endCall]);

  const toggleMute = useCallback(() => {
    const curr = callRef.current;
    const stream = localStreamRef.current;
    if (!curr || !stream) return;
    const nextMuted = !curr.muted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    syncCall({ ...curr, muted: nextMuted });
  }, [syncCall]);

  const replaceLocalStream = useCallback((nextStream: MediaStream) => {
    localStreamRef.current = nextStream;
    setLocalStream(nextStream);
  }, []);

  const setIsFrontCamera = useCallback(
    (isFrontCamera: boolean) => {
      if (callRef.current) {
        syncCall({ ...callRef.current, isFrontCamera });
      }
    },
    [syncCall]
  );

  const getPeerConnections = useCallback(
    () => (pcRef.current ? [pcRef.current] : []),
    []
  );

  const toggleCamera = useCallback(() => {
    const curr = callRef.current;
    const stream = localStreamRef.current;
    if (!curr || !stream || !curr.hasLocalVideo) return;
    const nextOff = !curr.cameraOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !nextOff;
    });
    syncCall({ ...curr, cameraOff: nextOff });
  }, [syncCall]);

  useEffect(() => {
    if (!currentUserId) {
      cleanupCall();
      return;
    }

    const unsubEvents = signalSocket.subscribe((event) => {
      const curr = callRef.current;

      if (event.type === "call.invite") {
        if (event.data.ack) {
          if (curr?.role === "caller" && curr.status === "outgoing" && curr.conversationId === event.data.conversation_id) {
            syncCall({ ...curr, callId: event.data.call_id });
          }
          return;
        }
        if (event.data.callee_id !== currentUserId) return;
        if (curr) return;
        acceptedHereRef.current = false;
        syncCall({
          callId: event.data.call_id,
          conversationId: event.data.conversation_id,
          role: "callee",
          status: "incoming",
          callType: event.data.call_type,
          peerName: event.data.caller_name,
          peerAvatarUrl: event.data.caller_avatar_url,
          hasLocalVideo: false,
          hasRemoteVideo: false,
          muted: false,
          cameraOff: event.data.call_type === "audio",
          isFrontCamera: true,
          reconnecting: false,
          durationSeconds: 0,
        });
        return;
      }

      if (event.type === "call.accept") {
        if (!curr || curr.callId !== event.data.call_id) return;
        if (curr.role === "callee") {
          if (!acceptedHereRef.current) {
            cleanupCall();
          }
          return;
        }
        const stream = localStreamRef.current;
        if (!stream) {
          endCall("error");
          return;
        }
        const pc = createPeerConnection(curr.callId, stream, iceServersRef.current);
        syncCall({ ...curr, status: "connecting" });
        void (async () => {
          try {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            signalSocket.send("call.offer", { call_id: curr.callId, sdp: offer });
          } catch {
            showToast("Failed to start media negotiation", "error");
            endCall("error");
          }
        })();
        return;
      }

      if (event.type === "call.offer") {
        if (!curr || curr.callId !== event.data.call_id || !pcRef.current) return;
        const pc = pcRef.current;
        void (async () => {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(event.data.sdp));
            remoteDescSetRef.current = true;
            await flushIceQueue();
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            signalSocket.send("call.answer", { call_id: curr.callId, sdp: answer });
          } catch {
            endCall("error");
          }
        })();
        return;
      }

      if (event.type === "call.answer") {
        if (!curr || curr.callId !== event.data.call_id || !pcRef.current) return;
        const pc = pcRef.current;
        void (async () => {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(event.data.sdp));
            remoteDescSetRef.current = true;
            await flushIceQueue();
          } catch {
            endCall("error");
          }
        })();
        return;
      }

      if (event.type === "call.ice") {
        if (!curr || curr.callId !== event.data.call_id) return;
        const candType = extractCandidateType(event.data.candidate?.candidate);
        if (candType === "relay") relaySeenRef.current = true;
        console.info("[WebRTC] Remote ICE candidate", { type: candType });
        const pc = pcRef.current;
        if (pc && remoteDescSetRef.current) {
          void pc.addIceCandidate(new RTCIceCandidate(event.data.candidate)).catch(() => {});
        } else {
          iceQueueRef.current.push(event.data.candidate);
        }
        return;
      }

      if (event.type === "call.reject") {
        if (!curr || curr.callId !== event.data.call_id) return;
        if (curr.role === "caller") showToast("Call declined", "info");
        cleanupCall();
        return;
      }

      if (event.type === "call.busy") {
        if (curr && (!curr.callId || curr.callId === event.data.call_id)) {
          showToast(
            event.data.reason === "caller_busy" ? "You are already on another call" : "User is busy on another call",
            "info"
          );
          cleanupCall();
        }
        return;
      }

      if (event.type === "call.end") {
        if (!curr || (curr.callId && curr.callId !== event.data.call_id)) return;
        const reason = event.data.reason;
        if (reason === "offline") showToast("User is offline", "info");
        else if (reason === "timeout") showToast("No answer", "info");
        else if (reason === "disconnect") showToast("Call ended (connection dropped)", "info");
        cleanupCall();
        return;
      }

      if (event.type === "call.error") {
        showToast(event.data.detail || "Call error", "error");
        if (curr) cleanupCall();
      }
    });

    const unsubStatus = signalSocket.onStatusChange((status) => {
      const curr = callRef.current;
      if (status === "disconnected" && curr) {
        if (curr.status === "outgoing" || curr.status === "incoming") {
          showToast("Signaling disconnected — call ended", "info");
          cleanupCall();
        } else {
          syncCall({ ...curr, reconnecting: true });
        }
      } else if (status === "connected" && curr && curr.reconnecting) {
        const pcState = pcRef.current?.iceConnectionState;
        if (pcState !== "disconnected") {
          syncCall({ ...curr, reconnecting: false });
        }
      }
    });

    const onBeforeUnload = () => {
      if (callRef.current?.callId) {
        signalSocket.send("call.end", { call_id: callRef.current.callId, reason: "disconnect" });
      }
      stopMediaStream(localStreamRef.current);
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("pagehide", onBeforeUnload);
    return () => {
      unsubStatus();
      unsubEvents();
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("pagehide", onBeforeUnload);
      cleanupCall();
    };
  }, [cleanupCall, createPeerConnection, currentUserId, endCall, flushIceQueue, syncCall]);

  return {
    call,
    localStream,
    remoteAudioStream,
    remoteVideoStream,
    startCall,
    acceptCall,
    rejectCall,
    endCall,
    toggleMute,
    toggleCamera,
    replaceLocalStream,
    setIsFrontCamera,
    getPeerConnections,
  };
}
