"use client";

import { useEffect, useRef, useState } from "react";

export interface AudioActivitySource {
  userId: number;
  stream: MediaStream | null;
  muted?: boolean;
}

export function useAudioActivity(active: boolean, sources: AudioActivitySource[]): Record<number, boolean> {
  const [speaking, setSpeaking] = useState<Record<number, boolean>>({});
  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;

  useEffect(() => {
    if (!active || typeof window === "undefined") {
      setSpeaking({});
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioCtx();
    } catch {
      return;
    }

    const nodes = new Map<
      number,
      {
        trackId: string;
        source: MediaStreamAudioSourceNode;
        analyser: AnalyserNode;
        bins: Uint8Array<ArrayBuffer>;
      }
    >();

    const syncNodes = () => {
      if (!ctx) return;
      const wanted = new Set<number>();

      for (const entry of sourcesRef.current) {
        const track = entry.stream?.getAudioTracks().find((t) => t.readyState === "live");
        if (!entry.stream || !track || entry.muted) continue;
        wanted.add(entry.userId);
        const existing = nodes.get(entry.userId);
        if (existing?.trackId === track.id) continue;

        if (existing) {
          try {
            existing.source.disconnect();
            existing.analyser.disconnect();
          } catch {
            // ignore
          }
          nodes.delete(entry.userId);
        }

        try {
          const srcNode = ctx.createMediaStreamSource(new MediaStream([track]));
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.45;
          srcNode.connect(analyser);
          nodes.set(entry.userId, {
            trackId: track.id,
            source: srcNode,
            analyser,
            bins: new Uint8Array(analyser.frequencyBinCount),
          });
        } catch {
          // ignore streams without valid audio source
        }
      }

      for (const [uid, entry] of nodes.entries()) {
        if (!wanted.has(uid)) {
          try {
            entry.source.disconnect();
            entry.analyser.disconnect();
          } catch {
            // ignore
          }
          nodes.delete(uid);
        }
      }
    };

    const timer = window.setInterval(() => {
      if (ctx && ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }
      syncNodes();

      const next: Record<number, boolean> = {};
      for (const [uid, node] of nodes.entries()) {
        node.analyser.getByteFrequencyData(node.bins);
        let sum = 0;
        for (let i = 0; i < node.bins.length; i += 1) {
          sum += node.bins[i];
        }
        const avg = sum / Math.max(1, node.bins.length);
        if (avg > 14) {
          next[uid] = true;
        }
      }

      setSpeaking((prev) => {
        const prevKeys = Object.keys(prev);
        const nextKeys = Object.keys(next);
        if (
          prevKeys.length === nextKeys.length &&
          nextKeys.every((k) => prev[Number(k)] === true)
        ) {
          return prev;
        }
        return next;
      });
    }, 200);

    return () => {
      window.clearInterval(timer);
      for (const entry of nodes.values()) {
        try {
          entry.source.disconnect();
          entry.analyser.disconnect();
        } catch {
          // ignore
        }
      }
      nodes.clear();
      if (ctx) {
        void ctx.close().catch(() => {});
      }
    };
  }, [active]);

  return speaking;
}
