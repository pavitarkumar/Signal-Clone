"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { showToast } from "@/components/ui/Toast";
import {
  applySinkIdToCallAudio,
  enumerateCallDevices,
  switchAudioInputDevice,
  switchVideoInputDevice,
  type EnumeratedCallDevices,
} from "@/lib/mediaDevices";

interface UseCallControlsOptions {
  active: boolean;
  canAutoHide: boolean;
  muted: boolean;
  cameraOff: boolean;
  hasLocalVideo: boolean;
  isFrontCamera: boolean;
  localStream: MediaStream | null;
  getPeerConnections: () => Iterable<RTCPeerConnection>;
  onStreamReplaced: (nextStream: MediaStream) => void;
  onFrontCameraChange: (isFront: boolean) => void;
  videoConstraints?: MediaTrackConstraints;
  afterVideoSwitch?: () => Promise<void> | void;
}

const AUTO_HIDE_MS = 3500;

export function useCallControls({
  active,
  canAutoHide,
  muted,
  cameraOff,
  hasLocalVideo,
  isFrontCamera,
  localStream,
  getPeerConnections,
  onStreamReplaced,
  onFrontCameraChange,
  videoConstraints,
  afterVideoSwitch,
}: UseCallControlsOptions) {
  const [devices, setDevices] = useState<EnumeratedCallDevices>({
    audioInputs: [],
    videoInputs: [],
    audioOutputs: [],
    supportsSinkId: false,
  });
  const [selectedMicId, setSelectedMicId] = useState("");
  const [selectedCameraId, setSelectedCameraId] = useState("");
  const [selectedSpeakerId, setSelectedSpeakerId] = useState("");
  const [deviceMenuOpen, setDeviceMenuOpen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const hideTimerRef = useRef<number | null>(null);
  const recoveringAudioRef = useRef(false);

  const localStreamRef = useRef(localStream);
  localStreamRef.current = localStream;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const cameraOffRef = useRef(cameraOff);
  cameraOffRef.current = cameraOff;
  const isFrontRef = useRef(isFrontCamera);
  isFrontRef.current = isFrontCamera;
  const selectedMicRef = useRef(selectedMicId);
  selectedMicRef.current = selectedMicId;
  const selectedCamRef = useRef(selectedCameraId);
  selectedCamRef.current = selectedCameraId;
  const selectedSpeakerRef = useRef(selectedSpeakerId);
  selectedSpeakerRef.current = selectedSpeakerId;

  const scheduleAutoHide = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (!canAutoHide || deviceMenuOpen) return;
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      setControlsVisible(false);
    }, AUTO_HIDE_MS);
  }, [canAutoHide, deviceMenuOpen]);

  const showControls = useCallback(() => {
    setControlsVisible(true);
    scheduleAutoHide();
  }, [scheduleAutoHide]);

  const toggleControls = useCallback(() => {
    setControlsVisible((prev) => {
      const next = !prev;
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      if (next && canAutoHide && !deviceMenuOpen) {
        hideTimerRef.current = window.setTimeout(() => {
          hideTimerRef.current = null;
          setControlsVisible(false);
        }, AUTO_HIDE_MS);
      }
      return next;
    });
  }, [canAutoHide, deviceMenuOpen]);

  useEffect(() => {
    if (!active) {
      setDeviceMenuOpen(false);
      setControlsVisible(true);
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      return;
    }
    if (!canAutoHide || deviceMenuOpen) {
      setControlsVisible(true);
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    } else {
      scheduleAutoHide();
    }
  }, [active, canAutoHide, deviceMenuOpen, scheduleAutoHide]);

  const recoverAudioIfNeeded = useCallback(
    async (nextDevices?: EnumeratedCallDevices) => {
      if (!active || recoveringAudioRef.current) return;
      const stream = localStreamRef.current;
      if (!stream) return;

      const devList = nextDevices ?? (await enumerateCallDevices());
      const activeAudio = stream.getAudioTracks()[0];
      const activeId = activeAudio?.getSettings?.().deviceId ?? selectedMicRef.current;
      const trackEnded = !activeAudio || activeAudio.readyState === "ended";
      const missingSelected =
        Boolean(activeId) &&
        devList.audioInputs.length > 0 &&
        !devList.audioInputs.some((d) => d.deviceId === activeId);

      if (trackEnded || missingSelected) {
        recoveringAudioRef.current = true;
        try {
          const fallbackId = devList.audioInputs[0]?.deviceId || undefined;
          const updated = await switchAudioInputDevice(
            fallbackId,
            stream,
            getPeerConnections(),
            mutedRef.current
          );
          onStreamReplaced(updated);
          const newId = updated.getAudioTracks()[0]?.getSettings?.().deviceId ?? fallbackId ?? "";
          setSelectedMicId(newId);
          showToast("Microphone switched after device change", "info");
        } catch {
          showToast("Audio input unavailable — check microphone connection", "error");
        } finally {
          recoveringAudioRef.current = false;
        }
      }

      if (
        devList.supportsSinkId &&
        selectedSpeakerRef.current &&
        !devList.audioOutputs.some((d) => d.deviceId === selectedSpeakerRef.current)
      ) {
        setSelectedSpeakerId("");
        await applySinkIdToCallAudio("");
      }
    },
    [active, getPeerConnections, onStreamReplaced]
  );

  // Sync current track deviceIds + subscribe to media devicechange & track ended
  useEffect(() => {
    if (!active) return;

    const syncDeviceState = async () => {
      const list = await enumerateCallDevices();
      setDevices(list);
      const stream = localStreamRef.current;
      if (stream) {
        const micId = stream.getAudioTracks()[0]?.getSettings?.().deviceId;
        const camId = stream.getVideoTracks()[0]?.getSettings?.().deviceId;
        if (micId) setSelectedMicId(micId);
        if (camId) setSelectedCameraId(camId);
      }
      return list;
    };

    void syncDeviceState();

    const onDeviceChange = () => {
      void (async () => {
        const nextList = await syncDeviceState();
        await recoverAudioIfNeeded(nextList);
      })();
    };

    const audioTrack = localStream?.getAudioTracks()[0];
    const onTrackEnded = () => {
      void recoverAudioIfNeeded();
    };

    navigator.mediaDevices?.addEventListener?.("devicechange", onDeviceChange);
    audioTrack?.addEventListener?.("ended", onTrackEnded);

    return () => {
      navigator.mediaDevices?.removeEventListener?.("devicechange", onDeviceChange);
      audioTrack?.removeEventListener?.("ended", onTrackEnded);
    };
  }, [active, localStream, recoverAudioIfNeeded]);

  const selectMic = useCallback(
    async (deviceId: string) => {
      showControls();
      try {
        const updated = await switchAudioInputDevice(
          deviceId || undefined,
          localStreamRef.current,
          getPeerConnections(),
          mutedRef.current
        );
        onStreamReplaced(updated);
        setSelectedMicId(deviceId);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Could not switch microphone", "error");
      }
    },
    [getPeerConnections, onStreamReplaced, showControls]
  );

  const selectCamera = useCallback(
    async (deviceId: string) => {
      showControls();
      try {
        const res = await switchVideoInputDevice(
          {
            deviceId: deviceId || undefined,
            videoConstraints,
            fallbackFront: isFrontRef.current,
          },
          localStreamRef.current,
          getPeerConnections(),
          cameraOffRef.current
        );
        onStreamReplaced(res.stream);
        onFrontCameraChange(res.isFrontCamera);
        setSelectedCameraId(res.deviceId || deviceId);
        await afterVideoSwitch?.();
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Could not switch camera", "error");
      }
    },
    [afterVideoSwitch, getPeerConnections, onFrontCameraChange, onStreamReplaced, showControls, videoConstraints]
  );

  const flipCamera = useCallback(async () => {
    if (!hasLocalVideo) return;
    showControls();
    const list = await enumerateCallDevices();
    setDevices(list);

    try {
      let res;
      if (list.videoInputs.length > 1) {
        const currId =
          selectedCamRef.current ||
          localStreamRef.current?.getVideoTracks()[0]?.getSettings?.().deviceId ||
          "";
        const idx = list.videoInputs.findIndex((d) => d.deviceId === currId);
        const nextCam = list.videoInputs[(idx + 1) % list.videoInputs.length];
        res = await switchVideoInputDevice(
          {
            deviceId: nextCam.deviceId,
            videoConstraints,
            fallbackFront: !isFrontRef.current,
          },
          localStreamRef.current,
          getPeerConnections(),
          cameraOffRef.current
        );
      } else {
        const nextFacing = isFrontRef.current ? "environment" : "user";
        res = await switchVideoInputDevice(
          {
            facingMode: nextFacing,
            videoConstraints,
          },
          localStreamRef.current,
          getPeerConnections(),
          cameraOffRef.current
        );
      }
      onStreamReplaced(res.stream);
      onFrontCameraChange(res.isFrontCamera);
      if (res.deviceId) setSelectedCameraId(res.deviceId);
      await afterVideoSwitch?.();
    } catch {
      showToast("No alternate camera available", "info");
    }
  }, [
    afterVideoSwitch,
    getPeerConnections,
    hasLocalVideo,
    onFrontCameraChange,
    onStreamReplaced,
    showControls,
    videoConstraints,
  ]);

  const selectSpeaker = useCallback(
    async (deviceId: string) => {
      showControls();
      setSelectedSpeakerId(deviceId);
      await applySinkIdToCallAudio(deviceId);
    },
    [showControls]
  );

  return {
    devices,
    selectedMicId,
    selectedCameraId,
    selectedSpeakerId,
    deviceMenuOpen,
    setDeviceMenuOpen,
    controlsVisible,
    showControls,
    toggleControls,
    selectMic,
    selectCamera,
    flipCamera,
    selectSpeaker,
    canFlipCamera: hasLocalVideo,
  };
}
