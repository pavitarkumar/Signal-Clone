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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function isCameraLockOrConstraintError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = "name" in err ? String((err as { name?: unknown }).name ?? "") : "";
  return (
    name === "NotReadableError" ||
    name === "OverconstrainedError" ||
    name === "AbortError" ||
    name === "TrackStartError" ||
    name === "SourceUnavailableError"
  );
}

function stopVideoTracks(stream: MediaStream | null): void {
  if (!stream) return;
  for (const t of stream.getVideoTracks()) {
    try {
      t.stop();
    } catch {
      // ignore hardware stop errors
    }
  }
}

async function acquireVideoStreamWithMobileFallback(
  constraints: MediaTrackConstraints,
  currentStream: MediaStream | null,
  fallbackConstraints?: MediaTrackConstraints
): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: false, video: constraints });
  } catch (err) {
    if (!isCameraLockOrConstraintError(err)) {
      throw err;
    }
    // Many Android/mobile browsers lock the camera sensor while an existing video track is live.
    if (currentStream && currentStream.getVideoTracks().length > 0) {
      stopVideoTracks(currentStream);
      await sleep(100);
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: false, video: constraints });
      } catch (retryErr) {
        if (fallbackConstraints) {
          return navigator.mediaDevices.getUserMedia({ audio: false, video: fallbackConstraints });
        }
        throw retryErr;
      }
    }
    if (fallbackConstraints) {
      return navigator.mediaDevices.getUserMedia({ audio: false, video: fallbackConstraints });
    }
    throw err;
  }
}

function pickPrimaryCameraForFacing(
  devices: MediaDeviceInfo[],
  targetFacing: "user" | "environment"
): MediaDeviceInfo | undefined {
  const isBackTarget = targetFacing === "environment";
  const matches = devices.filter((d) => {
    const label = d.label.toLowerCase();
    if (isBackTarget) {
      return label.includes("back") || label.includes("rear") || label.includes("environment");
    }
    return label.includes("front") || label.includes("user") || label.includes("facetime");
  });
  if (matches.length === 0) return undefined;
  // Prefer the standard/primary camera over auxiliary ultrawide/macro/depth sensors
  const primary = matches.find((d) => {
    const label = d.label.toLowerCase();
    return (
      !label.includes("ultra") &&
      !label.includes("wide") &&
      !label.includes("macro") &&
      !label.includes("tele") &&
      !label.includes("depth")
    );
  });
  return primary ?? matches[0];
}

export async function switchVideoInputDevice(
  opts: {
    deviceId?: string;
    facingMode?: "user" | "environment";
    exactFacing?: boolean;
    videoConstraints?: MediaTrackConstraints;
    fallbackFront?: boolean;
  },
  currentStream: MediaStream | null,
  peerConnections: Iterable<RTCPeerConnection>,
  cameraOff: boolean
): Promise<{ stream: MediaStream; isFrontCamera: boolean; deviceId: string }> {
  const baseVideo: MediaTrackConstraints = { ...(opts.videoConstraints ?? {}) };
  let fallbackVideo: MediaTrackConstraints | undefined;

  if (opts.deviceId) {
    baseVideo.deviceId = { exact: opts.deviceId };
  } else if (opts.facingMode) {
    baseVideo.facingMode = opts.exactFacing ? { exact: opts.facingMode } : { ideal: opts.facingMode };
    if (opts.exactFacing) {
      fallbackVideo = { ...(opts.videoConstraints ?? {}), facingMode: { ideal: opts.facingMode } };
    }
  }

  const fresh = await acquireVideoStreamWithMobileFallback(baseVideo, currentStream, fallbackVideo);
  const track = fresh.getVideoTracks()[0];
  if (!track) {
    throw new Error("Selected camera unavailable");
  }
  track.enabled = !cameraOff;
  const nextStream = await replaceTrackInStreamAndPeers(currentStream, track, peerConnections, "video");
  const isFront =
    opts.facingMode !== undefined
      ? isTrackFrontCamera(track, opts.facingMode === "user")
      : isTrackFrontCamera(track, opts.fallbackFront ?? true);
  return {
    stream: nextStream,
    isFrontCamera: isFront,
    deviceId: track.getSettings?.().deviceId ?? opts.deviceId ?? "",
  };
}

export async function flipCameraTrack(opts: {
  currentStream: MediaStream | null;
  peerConnections: Iterable<RTCPeerConnection>;
  currentIsFront: boolean;
  cameraOff: boolean;
  selectedDeviceId?: string;
  videoConstraints?: MediaTrackConstraints;
}): Promise<{ stream: MediaStream; isFrontCamera: boolean; deviceId: string; devices: EnumeratedCallDevices }> {
  const list = await enumerateCallDevices();
  const nextFacing: "user" | "environment" = opts.currentIsFront ? "environment" : "user";
  const currentId =
    opts.selectedDeviceId ||
    opts.currentStream?.getVideoTracks()[0]?.getSettings?.().deviceId ||
    "";

  // 1. Prefer exact facingMode so multi-lens phones switch straight between main front and back cameras.
  const exactTarget = pickPrimaryCameraForFacing(list.videoInputs, nextFacing);
  const hasExplicitFacingLabels =
    Boolean(pickPrimaryCameraForFacing(list.videoInputs, "user")) ||
    Boolean(pickPrimaryCameraForFacing(list.videoInputs, "environment"));

  if (exactTarget || hasExplicitFacingLabels || list.videoInputs.length <= 1) {
    try {
      const res = await switchVideoInputDevice(
        {
          facingMode: nextFacing,
          exactFacing: true,
          videoConstraints: opts.videoConstraints,
          fallbackFront: nextFacing === "user",
        },
        opts.currentStream,
        opts.peerConnections,
        opts.cameraOff
      );
      if (res.isFrontCamera === (nextFacing === "user") || !exactTarget) {
        return { ...res, devices: list };
      }
    } catch {
      // Fall through to primary labeled deviceId if exact facingMode isn't supported
    }

    if (exactTarget && exactTarget.deviceId !== currentId) {
      const res = await switchVideoInputDevice(
        {
          deviceId: exactTarget.deviceId,
          videoConstraints: opts.videoConstraints,
          fallbackFront: nextFacing === "user",
        },
        opts.currentStream,
        opts.peerConnections,
        opts.cameraOff
      );
      return { ...res, devices: list };
    }
  }

  // 2. Desktop / laptops with multiple unlabeled external webcams: cycle device list.
  if (list.videoInputs.length > 1) {
    const idx = list.videoInputs.findIndex((d) => d.deviceId === currentId);
    const nextCam = list.videoInputs[(idx + 1) % list.videoInputs.length];
    const res = await switchVideoInputDevice(
      {
        deviceId: nextCam.deviceId,
        videoConstraints: opts.videoConstraints,
        fallbackFront: !opts.currentIsFront,
      },
      opts.currentStream,
      opts.peerConnections,
      opts.cameraOff
    );
    return { ...res, devices: list };
  }

  const res = await switchVideoInputDevice(
    {
      facingMode: nextFacing,
      videoConstraints: opts.videoConstraints,
      fallbackFront: nextFacing === "user",
    },
    opts.currentStream,
    opts.peerConnections,
    opts.cameraOff
  );
  return { ...res, devices: list };
}
