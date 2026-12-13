"use client";

export interface EnumeratedCallDevices {
  audioInputs: MediaDeviceInfo[];
  videoInputs: MediaDeviceInfo[];
  audioOutputs: MediaDeviceInfo[];
  supportsSinkId: boolean;
}

const AUDIO_BASE_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

export function supportsAudioSinkId(): boolean {
  if (typeof HTMLMediaElement === "undefined") return false;
  return "setSinkId" in HTMLMediaElement.prototype;
}

export async function enumerateCallDevices(): Promise<EnumeratedCallDevices> {
  const supportsSinkId = supportsAudioSinkId();
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
    return { audioInputs: [], videoInputs: [], audioOutputs: [], supportsSinkId };
  }
  const all = await navigator.mediaDevices.enumerateDevices();
  return {
    audioInputs: all.filter((d) => d.kind === "audioinput"),
    videoInputs: all.filter((d) => d.kind === "videoinput"),
    audioOutputs: supportsSinkId ? all.filter((d) => d.kind === "audiooutput") : [],
    supportsSinkId,
  };
}

export async function applySinkIdToCallAudio(sinkId: string): Promise<void> {
  if (!supportsAudioSinkId() || typeof document === "undefined") return;
  const elements = document.querySelectorAll<
    HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }
  >('audio[data-call-audio="true"]');
  for (const el of elements) {
    if (typeof el.setSinkId === "function") {
      try {
        await el.setSinkId(sinkId);
      } catch {
        // ignore unsupported sink switching failures
      }
    }
  }
}

export function isTrackFrontCamera(track: MediaStreamTrack | null | undefined, fallback = true): boolean {
  if (!track) return fallback;
  try {
    const facing = track.getSettings?.().facingMode;
    if (facing === "environment") return false;
    if (facing === "user") return true;
    const label = track.label.toLowerCase();
    if (label.includes("back") || label.includes("rear") || label.includes("environment")) {
      return false;
    }
    if (label.includes("front") || label.includes("user")) {
      return true;
    }
  } catch {
    // ignore capability errors
  }
  return fallback;
}

export async function replaceTrackInStreamAndPeers(
  currentStream: MediaStream | null,
  newTrack: MediaStreamTrack,
  peerConnections: Iterable<RTCPeerConnection>,
  kind: "audio" | "video"
): Promise<MediaStream> {
  for (const pc of peerConnections) {
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind === kind || (!sender.track && kind === "video")) {
        try {
          await sender.replaceTrack(newTrack);
        } catch {
          // ignore closed/inactive peer senders
        }
      }
    }
  }

  const remaining = currentStream
    ? currentStream.getTracks().filter((t) => {
        if (t.kind === kind) {
          try {
            t.stop();
          } catch {
            // ignore
          }
          return false;
        }
        return true;
      })
    : [];

  return new MediaStream([...remaining, newTrack]);
}

export async function switchAudioInputDevice(
  deviceId: string | undefined,
  currentStream: MediaStream | null,
  peerConnections: Iterable<RTCPeerConnection>,
  muted: boolean
): Promise<MediaStream> {
  const constraints: MediaTrackConstraints = deviceId
    ? { ...AUDIO_BASE_CONSTRAINTS, deviceId: { exact: deviceId } }
    : AUDIO_BASE_CONSTRAINTS;
  const fresh = await navigator.mediaDevices.getUserMedia({ audio: constraints, video: false });
  const track = fresh.getAudioTracks()[0];
  if (!track) {
    throw new Error("Selected microphone unavailable");
  }
  track.enabled = !muted;
  return replaceTrackInStreamAndPeers(currentStream, track, peerConnections, "audio");
}

export async function switchVideoInputDevice(
  opts: {
    deviceId?: string;
    facingMode?: "user" | "environment";
    videoConstraints?: MediaTrackConstraints;
    fallbackFront?: boolean;
  },
  currentStream: MediaStream | null,
  peerConnections: Iterable<RTCPeerConnection>,
  cameraOff: boolean
): Promise<{ stream: MediaStream; isFrontCamera: boolean; deviceId: string }> {
  const baseVideo: MediaTrackConstraints = { ...(opts.videoConstraints ?? {}) };
  if (opts.deviceId) {
    baseVideo.deviceId = { exact: opts.deviceId };
  } else if (opts.facingMode) {
    baseVideo.facingMode = { ideal: opts.facingMode };
  }

  const fresh = await navigator.mediaDevices.getUserMedia({ audio: false, video: baseVideo });
  const track = fresh.getVideoTracks()[0];
  if (!track) {
    throw new Error("Selected camera unavailable");
  }
  track.enabled = !cameraOff;
  const nextStream = await replaceTrackInStreamAndPeers(currentStream, track, peerConnections, "video");
  const isFront =
    opts.facingMode !== undefined
      ? opts.facingMode === "user"
      : isTrackFrontCamera(track, opts.fallbackFront ?? true);
  return {
    stream: nextStream,
    isFrontCamera: isFront,
    deviceId: track.getSettings?.().deviceId ?? opts.deviceId ?? "",
  };
}
