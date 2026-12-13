"use client";

import { memo, useEffect, useRef } from "react";

interface VideoSurfaceProps {
  stream: MediaStream | null;
  mirrored?: boolean;
  blurredBackdrop?: boolean;
  className?: string;
}

/**
 * Stable non-recreated <video> element using object-fit: contain so faces are never cropped
 * across portrait phones, landscape screens, or device rotation.
 */
export const VideoSurface = memo(function VideoSurface({
  stream,
  mirrored = false,
  blurredBackdrop = false,
  className = "",
}: VideoSurfaceProps) {
  const mainRef = useRef<HTMLVideoElement | null>(null);
  const bgRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = mainRef.current;
    if (el) {
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      if (stream) {
        void el.play().catch(() => {});
      }
    }
    const bgEl = bgRef.current;
    if (bgEl) {
      if (bgEl.srcObject !== stream) {
        bgEl.srcObject = stream;
      }
      if (stream) {
        void bgEl.play().catch(() => {});
      }
    }
  }, [stream, blurredBackdrop]);

  const mirrorCls = mirrored ? "-scale-x-100" : "";

  return (
    <div
      className={`relative h-full w-full overflow-hidden bg-[radial-gradient(circle_at_center,#1b2030_0%,#0b0d12_100%)] ${className}`}
    >
      {blurredBackdrop && stream && (
        <video
          ref={bgRef}
          autoPlay
          playsInline
          muted
          aria-hidden="true"
          onLoadedMetadata={() => void bgRef.current?.play().catch(() => {})}
          className={`pointer-events-none absolute inset-0 h-full w-full object-cover blur-2xl scale-110 opacity-40 ${mirrorCls}`}
        />
      )}
      <video
        ref={mainRef}
        autoPlay
        playsInline
        muted
        onLoadedMetadata={() => void mainRef.current?.play().catch(() => {})}
        className={`relative z-10 h-full w-full object-contain ${mirrorCls}`}
      />
    </div>
  );
});
