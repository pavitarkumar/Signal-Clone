import type { CallType } from "@/types/chat";

export interface AcquiredMedia {
  stream: MediaStream;
  effectiveType: CallType;
  fellBackToVoice: boolean;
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

export async function acquireCallMedia(requestedType: CallType): Promise<AcquiredMedia> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    throw new Error("Audio/video calling is not supported in this browser");
  }

  if (requestedType === "video") {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      return { stream, effectiveType: "video", fellBackToVoice: false };
    } catch (err) {
      if (isPermissionError(err)) {
        throw new Error("Camera or microphone permission was denied.");
      }
      if (isMissingCameraError(err)) {
        const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        return { stream: audioOnly, effectiveType: "audio", fellBackToVoice: true };
      }
      throw err;
    }
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    return { stream, effectiveType: "audio", fellBackToVoice: false };
  } catch (err) {
    if (isPermissionError(err)) {
      throw new Error("Microphone permission was denied.");
    }
    throw new Error("No microphone detected or audio device is unavailable.");
  }
}

export function formatCallDuration(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
