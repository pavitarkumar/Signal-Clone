"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { VideoSurface } from "@/components/calls/VideoSurface";

type Corner = "tl" | "tr" | "bl" | "br";

interface SafeBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface DraggableSelfPreviewProps {
  stream: MediaStream | null;
  mirrored: boolean;
  canSwap?: boolean;
  label?: string;
  onTap?: () => void;
}

function getSafeBounds(el: HTMLDivElement): SafeBounds {
  const vw = typeof window !== "undefined" ? window.innerWidth : 390;
  const vh = typeof window !== "undefined" ? window.innerHeight : 844;
  const w = el.offsetWidth || 104;
  const h = el.offsetHeight || 144;

  // Parent dialog already resolves env(safe-area-inset-*) into pixel padding
  const parentStyle = el.parentElement ? window.getComputedStyle(el.parentElement) : null;
  const padTop = parentStyle ? Number.parseFloat(parentStyle.paddingTop) || 0 : 16;
  const padBottom = parentStyle ? Number.parseFloat(parentStyle.paddingBottom) || 0 : 20;
  const padLeft = parentStyle ? Number.parseFloat(parentStyle.paddingLeft) || 0 : 12;
  const padRight = parentStyle ? Number.parseFloat(parentStyle.paddingRight) || 0 : 12;

  const isCompactHeight = vh < 480;
  const topChromeAllowance = isCompactHeight ? 48 : 66;
  const bottomChromeAllowance = isCompactHeight ? 68 : 88;

  const minX = Math.max(12, padLeft);
  const maxX = Math.max(minX, vw - w - Math.max(12, padRight));
  const minY = Math.max(60, padTop + topChromeAllowance);
  const maxY = Math.max(minY, vh - h - (padBottom + bottomChromeAllowance));
  return { minX, maxX, minY, maxY };
}

function cornerToCoords(corner: Corner, bounds: SafeBounds): { x: number; y: number } {
  return {
    x: corner === "tl" || corner === "bl" ? bounds.minX : bounds.maxX,
    y: corner === "tl" || corner === "tr" ? bounds.minY : bounds.maxY,
  };
}

function pickNearestCorner(
  pos: { x: number; y: number },
  bounds: SafeBounds
): Corner {
  const midX = (bounds.minX + bounds.maxX) / 2;
  const midY = (bounds.minY + bounds.maxY) / 2;
  const isLeft = pos.x <= midX;
  const isTop = pos.y <= midY;
  if (isTop) return isLeft ? "tl" : "tr";
  return isLeft ? "bl" : "br";
}

export function DraggableSelfPreview({
  stream,
  mirrored,
  canSwap = false,
  label,
  onTap,
}: DraggableSelfPreviewProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const cornerRef = useRef<Corner>("br");
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const syncToCorner = useCallback((corner: Corner) => {
    const el = boxRef.current;
    if (!el || typeof window === "undefined") return;
    cornerRef.current = corner;
    const bounds = getSafeBounds(el);
    setPos(cornerToCoords(corner, bounds));
  }, []);

  useEffect(() => {
    syncToCorner(cornerRef.current);
    const onResize = () => {
      if (!dragRef.current) {
        syncToCorner(cornerRef.current);
      }
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    window.visualViewport?.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
      window.visualViewport?.removeEventListener("resize", onResize);
    };
  }, [syncToCorner]);

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.stopPropagation();
    const el = boxRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic pointer events without active hardware capture
    }
    setDragging(true);
    setPos({ x: rect.left, y: rect.top });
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
    if (Math.hypot(dx, dy) > 6) {
      drag.moved = true;
    }
    const bounds = getSafeBounds(el);
    setPos({
      x: Math.min(Math.max(bounds.minX, drag.origX + dx), bounds.maxX),
      y: Math.min(Math.max(bounds.minY, drag.origY + dy), bounds.maxY),
    });
  }

  function finishDrag(e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) {
    e.stopPropagation();
    const drag = dragRef.current;
    const el = boxRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setDragging(false);

    if (el) {
      try {
        if (el.hasPointerCapture(e.pointerId)) {
          el.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore release failures
      }
    }

    if (!el || typeof window === "undefined") return;
    const bounds = getSafeBounds(el);

    if (!cancelled && !drag.moved) {
      syncToCorner(cornerRef.current);
      onTap?.();
      return;
    }

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const currentPos = {
      x: Math.min(Math.max(bounds.minX, drag.origX + dx), bounds.maxX),
      y: Math.min(Math.max(bounds.minY, drag.origY + dy), bounds.maxY),
    };
    const nearest = pickNearestCorner(currentPos, bounds);
    cornerRef.current = nearest;
    setPos(cornerToCoords(nearest, bounds));
  }

  return (
    <div
      ref={boxRef}
      role={onTap ? "button" : "region"}
      tabIndex={onTap ? 0 : undefined}
      aria-label={
        label ??
        (canSwap ? "Small video preview, tap to swap or drag to corner" : "Draggable self camera preview")
      }
      title={canSwap ? "Tap to swap videos · Drag to move" : "Drag to snap to a corner"}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (!onTap) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          onTap();
        }
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishDrag(e, false)}
      onPointerCancel={(e) => finishDrag(e, true)}
      style={pos ? { left: `${pos.x}px`, top: `${pos.y}px`, right: "auto", bottom: "auto" } : undefined}
      className={`fixed right-3 bottom-[calc(6.5rem+env(safe-area-inset-bottom))] sm:right-6 sm:bottom-28 z-40 w-24 h-36 sm:w-32 sm:h-44 landscape:w-36 landscape:h-24 rounded-2xl overflow-hidden bg-black/85 border border-white/30 shadow-2xl touch-none select-none ${
        dragging ? "cursor-grabbing scale-[1.03]" : "cursor-grab transition-[left,top] duration-200 ease-out"
      }`}
    >
      <VideoSurface stream={stream} mirrored={mirrored} blurredBackdrop />
      {canSwap && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-1.5 right-1.5 z-20 h-6 w-6 rounded-full bg-black/55 border border-white/20 text-white flex items-center justify-center"
        >
          <ArrowLeftRight className="h-3 w-3" />
        </span>
      )}
    </div>
  );
}
