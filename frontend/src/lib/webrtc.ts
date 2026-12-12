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

export async function acquireCallMedia(requestedType: CallType): Promise<AcquiredMedia> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("Audio/video calling is not supported in this browser");
  }

  if (requestedType === "video") {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: AUDIO_CONSTRAINTS,
        video: true,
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
