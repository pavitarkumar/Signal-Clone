"use client";

import { useEffect, useRef } from "react";

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
}

export function useWakeLock(active: boolean) {
  const lockRef = useRef<WakeLockSentinelLike | null>(null);

  useEffect(() => {
    if (!active) {
      if (lockRef.current && !lockRef.current.released) {
        void lockRef.current.release().catch(() => {});
      }
      lockRef.current = null;
      return;
    }

    let cancelled = false;

    async function acquire() {
      if (cancelled || typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
        };
        if (lockRef.current && !lockRef.current.released) return;
        const sentinel = await nav.wakeLock?.request("screen");
        if (cancelled) {
          await sentinel?.release().catch(() => {});
        } else if (sentinel) {
          lockRef.current = sentinel;
        }
      } catch {
        // WakeLock may be unavailable or denied on low battery/headless
      }
    }

    void acquire();

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void acquire();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (lockRef.current && !lockRef.current.released) {
        void lockRef.current.release().catch(() => {});
      }
      lockRef.current = null;
    };
  }, [active]);
}
