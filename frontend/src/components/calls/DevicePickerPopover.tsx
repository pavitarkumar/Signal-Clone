"use client";

import { Mic, SlidersHorizontal, Video, Volume2, X } from "lucide-react";
import type { EnumeratedCallDevices } from "@/lib/mediaDevices";

interface DevicePickerPopoverProps {
  open: boolean;
  devices: EnumeratedCallDevices;
  selectedMicId: string;
  selectedCameraId: string;
  selectedSpeakerId: string;
  showCameraSelect: boolean;
  onSelectMic: (deviceId: string) => void;
  onSelectCamera: (deviceId: string) => void;
  onSelectSpeaker: (deviceId: string) => void;
  onClose: () => void;
}

export function DevicePickerPopover({
  open,
  devices,
  selectedMicId,
  selectedCameraId,
  selectedSpeakerId,
  showCameraSelect,
  onSelectMic,
  onSelectCamera,
  onSelectSpeaker,
  onClose,
}: DevicePickerPopoverProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-label="Audio and video device settings"
      onClick={(e) => e.stopPropagation()}
      className="fixed inset-x-3 bottom-[calc(6rem+env(safe-area-inset-bottom))] sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:bottom-24 sm:w-80 z-50 rounded-2xl bg-[#1c202a] border border-white/15 text-white p-4 shadow-2xl space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-white/80">
          <SlidersHorizontal className="h-3.5 w-3.5 text-accent" />
          Devices
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close device picker"
          className="h-[44px] w-[44px] sm:h-7 sm:w-7 -my-2 -mr-2 sm:my-0 sm:mr-0 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/10"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <label className="block space-y-1">
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-white/75">
          <Mic className="h-3.5 w-3.5" />
          Microphone
        </span>
        <select
          value={selectedMicId}
          onChange={(e) => onSelectMic(e.target.value)}
          aria-label="Select microphone"
          className="w-full min-h-[44px] sm:min-h-[36px] rounded-xl bg-white/10 border border-white/15 px-2.5 text-[16px] sm:text-xs text-white focus:outline-none focus:ring-2 focus:ring-accent"
        >
          {devices.audioInputs.length === 0 ? (
            <option value="" className="bg-[#1c202a] text-white">
              Default microphone
            </option>
          ) : (
            devices.audioInputs.map((d, idx) => (
              <option key={d.deviceId || idx} value={d.deviceId} className="bg-[#1c202a] text-white">
                {d.label || `Microphone ${idx + 1}`}
              </option>
            ))
          )}
        </select>
      </label>

      {showCameraSelect && (
        <label className="block space-y-1">
          <span className="flex items-center gap-1.5 text-[11px] font-medium text-white/75">
            <Video className="h-3.5 w-3.5" />
            Camera
          </span>
          <select
            value={selectedCameraId}
            onChange={(e) => onSelectCamera(e.target.value)}
            aria-label="Select camera"
            className="w-full min-h-[44px] sm:min-h-[36px] rounded-xl bg-white/10 border border-white/15 px-2.5 text-[16px] sm:text-xs text-white focus:outline-none focus:ring-2 focus:ring-accent"
          >
            {devices.videoInputs.length === 0 ? (
              <option value="" className="bg-[#1c202a] text-white">
                Default camera
              </option>
            ) : (
              devices.videoInputs.map((d, idx) => (
                <option key={d.deviceId || idx} value={d.deviceId} className="bg-[#1c202a] text-white">
                  {d.label || `Camera ${idx + 1}`}
                </option>
              ))
            )}
          </select>
        </label>
      )}

      {devices.supportsSinkId && devices.audioOutputs.length > 0 ? (
        <label className="block space-y-1">
          <span className="flex items-center gap-1.5 text-[11px] font-medium text-white/75">
            <Volume2 className="h-3.5 w-3.5" />
            Speaker output
          </span>
          <select
            value={selectedSpeakerId}
            onChange={(e) => onSelectSpeaker(e.target.value)}
            aria-label="Select speaker output"
            className="w-full min-h-[44px] sm:min-h-[36px] rounded-xl bg-white/10 border border-white/15 px-2.5 text-[16px] sm:text-xs text-white focus:outline-none focus:ring-2 focus:ring-accent"
          >
            {devices.audioOutputs.map((d, idx) => (
              <option key={d.deviceId || idx} value={d.deviceId} className="bg-[#1c202a] text-white">
                {d.label || `Speaker ${idx + 1}`}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="text-[11px] text-white/60 leading-snug">
          Speaker output routing is managed by your device/OS in this browser.
        </p>
      )}
    </div>
  );
}
