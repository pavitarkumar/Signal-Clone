"use client";

import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Loader2 } from "lucide-react";
import { AuthCard } from "@/components/auth/AuthCard";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { authApi } from "@/lib/api";
import { consumePostLoginRedirect } from "@/lib/redirect";
import { useAuthStore } from "@/store/auth";

const ALLOWED_MIME = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MAX_AVATAR_BYTES = 10 * 1024 * 1024;

export default function ProfilePage() {
  const router = useRouter();
  const { user, token, hydrated, loading, error, sessionError, hydrate, updateProfile, clearError } =
    useAuthStore();

  const [displayName, setDisplayName] = useState("");
  const [about, setAbout] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!hydrated) return;
    if (!user) {
      if (!token || !sessionError) {
        router.replace("/login");
      }
      return;
    }
    setDisplayName(user.display_name || "");
    setAbout(user.about || "");
    setAvatarUrl(user.avatar_url || null);
  }, [hydrated, user, token, sessionError, router]);

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setLocalError(null);
    clearError();

    if (!ALLOWED_MIME.includes(file.type)) {
      setLocalError("Only image files (JPEG, PNG, WebP, GIF) are allowed.");
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setLocalError("Image must be 10 MB or smaller.");
      return;
    }

    setUploading(true);
    try {
      const uploaded = await authApi.uploadImage(file);
      setAvatarUrl(uploaded.url);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : "Failed to upload photo");
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    clearError();

    const cleanName = displayName.trim();
    if (!cleanName) {
      setLocalError("Display name is required.");
      return;
    }

    try {
      await updateProfile({
        display_name: cleanName,
        about: about.trim(),
        avatar_url: avatarUrl ?? "",
      });
      router.push(consumePostLoginRedirect("/chats"));
    } catch {
      // handled in store
    }
  }

  if (!hydrated || !user) {
    return (
      <main className="min-h-[100dvh] flex items-center justify-center bg-bg-window">
        <Loader2 className="h-7 w-7 animate-spin text-accent" />
      </main>
    );
  }

  const displayError = localError ?? error;

  return (
    <AuthCard>
      <div className="text-center space-y-1">
        <h1 className="text-xl font-semibold text-text-primary">Set up your profile</h1>
        <p className="text-xs text-text-secondary">
          Your profile is visible to people you message and groups you join.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="mt-6 space-y-5">
        <div className="flex flex-col items-center gap-3">
          <Avatar name={displayName || user.username || user.phone || "S"} src={avatarUrl} size="xl" />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="hidden"
            onChange={handleFileSelect}
          />
          <Button
            type="button"
            variant="secondary"
            pill
            loading={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="text-xs py-1.5 px-4"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>{avatarUrl ? "Change photo" : "Edit photo"}</span>
          </Button>
        </div>

        <Input
          label="Display name"
          placeholder="Your name"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          maxLength={120}
          required
        />

        <Input
          label="About (optional)"
          placeholder="Hey there! I am using Signal Clone."
          value={about}
          onChange={(e) => setAbout(e.target.value)}
          maxLength={255}
        />

        {displayError && (
          <p className="text-xs text-red-600 text-center">{displayError}</p>
        )}

        <Button
          type="submit"
          pill
          loading={loading}
          disabled={uploading || !displayName.trim()}
          className="w-full py-3"
        >
          Save and continue
        </Button>
      </form>
    </AuthCard>
  );
}
