"use client";

import { useEffect, useRef, useState } from "react";
import { VideoSurface } from "@/components/calls/VideoSurface";

interface DraggableSelfPreviewProps {
  stream: MediaStream | null;
  mirrored: boolean;
  onTap?: () => void;
}

export function DraggableSelfPreview({
  stream,
  mirrored,
  onTap,
}: DraggableSelfPreviewProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    function clampToViewport() {
      setPos((curr) => {
        if (!curr || typeof window === "undefined") return curr;
        const w = boxRef.current?.offsetWidth ?? 112;
        const h = boxRef.current?.offsetHeight ?? 156;
        const maxX = Math.max(12, window.innerWidth - w - 12);
        const maxY = Math.max(12, window.innerHeight - h - 92);
        return {
          x: Math.min(Math.max(12, curr.x), maxX),
          y: Math.min(Math.max(56, curr.y), maxY),
        };
      });
    }
    window.addEventListener("resize", clampToViewport);
    window.addEventListener("orientationchange", clampToViewport);
    return () => {
      window.removeEventListener("resize", clampToViewport);
      window.removeEventListener("orientationchange", clampToViewport);
    };
  }, []);

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.stopPropagation();
    const el = boxRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: rect.left,
      origY: rect.top,
      moved: false,
    };
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    const el = boxRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !el || typeof window === "undefined") return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      drag.moved = true;
    }
    const maxX = Math.max(12, window.innerWidth - el.offsetWidth - 12);
    const maxY = Math.max(56, window.innerHeight - el.offsetHeight - 88);
    setPos({
      x: Math.min(Math.max(12, drag.origX + dx), maxX),
      y: Math.min(Math.max(56, drag.origY + dy), maxY),
    });
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (!drag.moved) {
      onTap?.();
    }
  }

  return (
    <div
      ref={boxRef}
      role="region"
      aria-label="Draggable self camera preview"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        dragRef.current = null;
      }}
      style={pos ? { left: `${pos.x}px`, top: `${pos.y}px`, right: "auto", bottom: "auto" } : undefined}
      className="fixed right-3 bottom-[calc(6.25rem+env(safe-area-inset-bottom))] sm:right-6 sm:bottom-28 z-30 w-24 h-36 sm:w-32 sm:h-44 landscape:w-36 landscape:h-24 rounded-2xl overflow-hidden bg-black/80 border border-white/25 shadow-2xl cursor-grab active:cursor-grabbing touch-none"
    >
      <VideoSurface stream={stream} mirrored={mirrored} />
    </div>
  );
}
