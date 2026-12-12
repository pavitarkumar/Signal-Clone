"use client";

import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

export const SIDEBAR_MIN_WIDTH = 260;
export const SIDEBAR_MAX_WIDTH = 480;
export const SIDEBAR_DEFAULT_WIDTH = 320;
export const SIDEBAR_STORAGE_KEY = "signal_clone_sidebar_width";
const KEYBOARD_STEP_PX = 16;

function clampSidebarWidth(value: number): number {
  if (!Number.isFinite(value)) return SIDEBAR_DEFAULT_WIDTH;
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(value)));
}

function isDesktopViewport(): boolean {
  return typeof window !== "undefined" && window.innerWidth >= 768;
}

function saveWidthToStorage(width: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(width));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function useResizableSidebar() {
  const [sidebarWidth, setSidebarWidth] = useState<number>(SIDEBAR_DEFAULT_WIDTH);
  const [isResizing, setIsResizing] = useState(false);

  const widthRef = useRef<number>(SIDEBAR_DEFAULT_WIDTH);
  const cleanupDragRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
      if (raw !== null) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) {
          const clamped = clampSidebarWidth(parsed);
          widthRef.current = clamped;
          setSidebarWidth(clamped);
        }
      }
    } catch {
      // Ignore storage access errors
    }

    return () => {
      cleanupDragRef.current?.();
      cleanupDragRef.current = null;
    };
  }, []);

  const commitWidth = useCallback((nextWidth: number) => {
    const clamped = clampSidebarWidth(nextWidth);
    widthRef.current = clamped;
    setSidebarWidth(clamped);
    saveWidthToStorage(clamped);
  }, []);

  const resetSidebarWidth = useCallback(() => {
    if (!isDesktopViewport()) return;
    commitWidth(SIDEBAR_DEFAULT_WIDTH);
  }, [commitWidth]);

  const handleDividerPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || !isDesktopViewport()) return;
      e.preventDefault();

      cleanupDragRef.current?.();

      const startX = e.clientX;
      const startWidth = widthRef.current;
      const prevCursor = document.body.style.cursor;
      const prevUserSelect = document.body.style.userSelect;

      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      setIsResizing(true);

      const onPointerMove = (moveEvent: PointerEvent) => {
        if (!isDesktopViewport()) return;
        const clamped = clampSidebarWidth(startWidth + (moveEvent.clientX - startX));
        widthRef.current = clamped;
        setSidebarWidth(clamped);
      };

      const finishDrag = () => {
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", finishDrag);
        window.removeEventListener("pointercancel", finishDrag);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
        setIsResizing(false);
        saveWidthToStorage(widthRef.current);
        cleanupDragRef.current = null;
      };

      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", finishDrag);
      window.addEventListener("pointercancel", finishDrag);
      cleanupDragRef.current = finishDrag;
    },
    []
  );

  const handleDividerKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (!isDesktopViewport()) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        commitWidth(widthRef.current - KEYBOARD_STEP_PX);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        commitWidth(widthRef.current + KEYBOARD_STEP_PX);
      } else if (e.key === "Home") {
        e.preventDefault();
        commitWidth(SIDEBAR_MIN_WIDTH);
      } else if (e.key === "End") {
        e.preventDefault();
        commitWidth(SIDEBAR_MAX_WIDTH);
      }
    },
    [commitWidth]
  );

  const gridStyle = { "--sidebar-w": `${sidebarWidth}px` } as CSSProperties;

  return {
    sidebarWidth,
    isResizing,
    gridStyle,
    handleDividerPointerDown,
    handleDividerKeyDown,
    resetSidebarWidth,
  };
}
