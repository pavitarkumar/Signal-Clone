"use client";

import { useEffect, useState } from "react";
import { Download, FileText, Loader2 } from "lucide-react";
import { API_URL } from "@/lib/api";
import { useAuthStore } from "@/store/auth";
import type { AttachmentData } from "@/types/chat";

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

interface AttachmentViewProps {
  attachment: AttachmentData;
  isOwn: boolean;
}

export function AttachmentView({ attachment, isOwn }: AttachmentViewProps) {
  const token = useAuthStore((s) => s.token);
  const isImage = attachment.mime_type.startsWith("image/");
  const isBlob = attachment.url.startsWith("blob:");
  const [imageSrc, setImageSrc] = useState<string | null>(isBlob ? attachment.url : null);
  const [loading, setLoading] = useState(!isBlob && isImage);
  const [downloading, setDownloading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    if (!isImage) return;
    if (isBlob) {
      setImageSrc(attachment.url);
      setLoading(false);
      return;
    }
    if (!token || !attachment.url) return;

    const controller = new AbortController();
    let activeObjectUrl: string | null = null;
    setLoading(true);
    setLoadFailed(false);

    fetch(`${API_URL}${attachment.url}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to fetch image");
        return res.blob();
      })
      .then((blob) => {
        if (controller.signal.aborted) return;
        activeObjectUrl = URL.createObjectURL(blob);
        setImageSrc(activeObjectUrl);
        setLoading(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
          setLoadFailed(true);
        }
      });

    return () => {
      controller.abort();
      if (activeObjectUrl) URL.revokeObjectURL(activeObjectUrl);
    };
  }, [attachment.url, isBlob, isImage, token]);

  async function handleDownload() {
    if (downloading || !attachment.url || isBlob || !token) return;
    setDownloading(true);
    try {
      const res = await fetch(`${API_URL}${attachment.url}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objUrl;
      anchor.download = attachment.file_name || "download";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objUrl);
    } finally {
      setDownloading(false);
    }
  }

  if (isImage) {
    return (
      <div className="mb-1.5 space-y-1">
        {loading ? (
          <div className="h-36 w-48 rounded-xl bg-black/15 flex items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin opacity-80" aria-label="Loading image" />
          </div>
        ) : loadFailed || !imageSrc ? (
          <div className="rounded-xl border border-divider/40 px-3 py-2 text-xs opacity-85">
            Image unavailable
          </div>
        ) : (
          <div className="relative group/img">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imageSrc}
              alt={attachment.file_name}
              className="max-h-[260px] w-auto max-w-full rounded-xl object-cover bg-black/10"
            />
            {!isBlob && (
              <button
                type="button"
                onClick={() => void handleDownload()}
                disabled={downloading}
                aria-label={`Download ${attachment.file_name}`}
                title="Download image"
                className="absolute bottom-2 right-2 min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-8 md:w-8 rounded-full bg-black/65 text-white flex items-center justify-center md:opacity-0 md:group-hover/img:opacity-100 focus-visible:opacity-100 transition-opacity hover:bg-black/80"
              >
                {downloading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`mb-1.5 flex items-center gap-2.5 rounded-xl px-2.5 py-2 border ${
        isOwn
          ? "bg-white/15 border-white/25 text-white"
          : "bg-bg-window/75 border-divider text-text-primary"
      }`}
    >
      <div
        className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 ${
          isOwn ? "bg-white/20 text-white" : "bg-accent/15 text-accent"
        }`}
      >
        <FileText className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold truncate">{attachment.file_name}</p>
        <p className={`text-[11px] ${isOwn ? "text-white/75" : "text-text-secondary"}`}>
          {formatBytes(attachment.size)}
        </p>
      </div>
      {!isBlob && (
        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={downloading}
          aria-label={`Download ${attachment.file_name}`}
          title="Download file"
          className={`min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-8 md:w-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
            isOwn
              ? "hover:bg-white/20 text-white"
              : "hover:bg-bg-hover text-text-primary"
          }`}
        >
          {downloading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
        </button>
      )}
    </div>
  );
}
