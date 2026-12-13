import type { CallType } from "@/types/chat";

export interface AcquiredMedia {
  stream: MediaStream;
  effectiveType: CallType;
  fellBackToVoice: boolean;
}

const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

export const GROUP_INITIAL_VIDEO_CONSTRAINTS: MediaTrackConstraints = {
  width: { ideal: 480, max: 480 },
  height: { ideal: 360, max: 360 },
  frameRate: { ideal: 24, max: 24 },
};

export function getMeshVideoBudget(participantCount: number, hasSpotlight = false): {
  width: number;
  height: number;
  frameRate: number;
  maxBitrate: number;
  spotlightBitrate: number;
} {
  if (hasSpotlight) {
    if (participantCount <= 3) {
      return {
        width: 640,
        height: 480,
        frameRate: 24,
        maxBitrate: 280_000,
        spotlightBitrate: 720_000,
      };
    }
    return {
      width: 480,
      height: 360,
      frameRate: 20,
      maxBitrate: 160_000,
      spotlightBitrate: 560_000,
    };
  }
  if (participantCount <= 2) {
    return { width: 480, height: 360, frameRate: 24, maxBitrate: 460_000, spotlightBitrate: 650_000 };
  }
  if (participantCount === 3) {
    return { width: 360, height: 270, frameRate: 20, maxBitrate: 260_000, spotlightBitrate: 600_000 };
  }
  return { width: 320, height: 240, frameRate: 15, maxBitrate: 160_000, spotlightBitrate: 520_000 };
}

export async function applyGroupVideoQualityBudget(
  localStream: MediaStream | null,
  peerConnections: Iterable<[number, RTCPeerConnection]>,
  participantCount: number,
  spotlightPeerIds?: Set<number>
): Promise<void> {
  const hasSpotlight = Boolean(spotlightPeerIds && spotlightPeerIds.size > 0);
  const budget = getMeshVideoBudget(participantCount, hasSpotlight);
  if (localStream) {
    for (const track of localStream.getVideoTracks()) {
      try {
        await track.applyConstraints({
          width: { ideal: budget.width, max: budget.width },
          height: { ideal: budget.height, max: budget.height },
          frameRate: { ideal: budget.frameRate, max: budget.frameRate },
        });
      } catch {
        // ignore unsupported browser constraint updates
      }
    }
  }
  for (const [peerId, pc] of peerConnections) {
    const targetBitrate = spotlightPeerIds?.has(peerId)
      ? budget.spotlightBitrate
      : budget.maxBitrate;
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind !== "video") continue;
      try {
        const params = sender.getParameters();
        if (!params.encodings || params.encodings.length === 0) {
          params.encodings = [{}];
        }
        params.encodings[0].maxBitrate = targetBitrate;
        await sender.setParameters(params);
      } catch {
        // ignore unsupported sender bitrate parameters
      }
    }
  }
}

export function stopMediaStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  stream.getTracks().forEach((track) => {
    try {
      track.stop();
    } catch {
      // ignore already-stopped tracks
    }
  });
}

export function isPermissionError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const name = "name" in err ? String((err as { name?: unknown }).name ?? "") : "";
  return name === "NotAllowedError" || name === "PermissionDeniedError";
}

function isMissingCameraError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const name = "name" in err ? String((err as { name?: unknown }).name ?? "") : "";
  return name === "NotFoundError" || name === "OverconstrainedError" || name === "NotReadableError";
}

function enableAudioTracks(stream: MediaStream): void {
  stream.getAudioTracks().forEach((track) => {
    track.enabled = true;
  });
}

export async function acquireCallMedia(
  requestedType: CallType,
  videoConstraint: boolean | MediaTrackConstraints = true
): Promise<AcquiredMedia> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("Audio/video calling is not supported in this browser");
  }

  if (requestedType === "video") {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: AUDIO_CONSTRAINTS,
        video: videoConstraint,
      });
      if (stream.getAudioTracks().length === 0) {
        try {
          const audioStream = await navigator.mediaDevices.getUserMedia({
            audio: AUDIO_CONSTRAINTS,
            video: false,
          });
          audioStream.getAudioTracks().forEach((t) => stream.addTrack(t));
        } catch {
          stopMediaStream(stream);
          throw new Error("Microphone permission or audio input is required for calls.");
        }
      }
      enableAudioTracks(stream);
      return { stream, effectiveType: "video", fellBackToVoice: false };
    } catch (err) {
      if (isPermissionError(err)) {
        throw new Error("Camera or microphone permission was denied.");
      }
      if (isMissingCameraError(err)) {
        const audioOnly = await navigator.mediaDevices.getUserMedia({
          audio: AUDIO_CONSTRAINTS,
          video: false,
        });
        enableAudioTracks(audioOnly);
        return { stream: audioOnly, effectiveType: "audio", fellBackToVoice: true };
      }
      throw err;
    }
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: AUDIO_CONSTRAINTS,
      video: false,
    });
    if (stream.getAudioTracks().length === 0) {
      stopMediaStream(stream);
      throw new Error("No microphone track was returned by your browser.");
    }
    enableAudioTracks(stream);
    return { stream, effectiveType: "audio", fellBackToVoice: false };
  } catch (err) {
    if (err instanceof Error && err.message.includes("microphone track")) {
      throw err;
    }
    if (isPermissionError(err)) {
      throw new Error("Microphone permission was denied.");
    }
    throw new Error("No microphone detected or audio device is unavailable.");
  }
}

export function extractCandidateType(candidateLine: string | undefined): string {
  if (!candidateLine) return "unknown";
  const match = /\btyp\s+(host|srflx|prflx|relay)\b/i.exec(candidateLine);
  return match ? match[1].toLowerCase() : "unknown";
}

export function formatCallDuration(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
