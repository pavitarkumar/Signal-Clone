"use client";

import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { ArrowLeft, Laptop, Lock, Monitor, Moon, Sun } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { showToast } from "@/components/ui/Toast";
import { authApi } from "@/lib/api";
import { useAuthStore } from "@/store/auth";
import { useSettingsStore } from "@/store/settings";
import type { User } from "@/types/auth";

export type SettingsSection =
  | "profile"
  | "privacy"
  | "notifications"
  | "appearance"
  | "linked";

interface SettingsDetailPaneProps {
  user: User;
  section: SettingsSection;
  onMobileBack?: () => void;
  onBackToChats: () => void;
}

export function SettingsDetailPane({
  user,
  section,
  onMobileBack,
  onBackToChats,
}: SettingsDetailPaneProps) {
  const { updateProfile, loading } = useAuthStore();
  const settings = useSettingsStore();

  const [displayName, setDisplayName] = useState(user.display_name || "");
  const [about, setAbout] = useState(user.about || "");
  const [username, setUsername] = useState(user.username || "");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(user.avatar_url || null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDisplayName(user.display_name || "");
    setAbout(user.about || "");
    setUsername(user.username || "");
    setAvatarUrl(user.avatar_url || null);
  }, [user]);

  async function handleAvatarChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast("Only image files are allowed", "error");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast("Profile photo must be 5 MB or less", "error");
      return;
    }
    setUploading(true);
    try {
      const uploaded = await authApi.uploadImage(file);
      setAvatarUrl(uploaded.url);
      await updateProfile({ avatar_url: uploaded.url });
      showToast("Profile photo updated", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Upload failed", "error");
    } finally {
      setUploading(false);
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    const cleanName = displayName.trim();
    if (!cleanName) {
      showToast("Display name is required", "error");
      return;
    }
    try {
      await updateProfile({
        display_name: cleanName,
        about: about.trim(),
        username: username.trim().replace(/^@+/, "") || undefined,
        avatar_url: avatarUrl ?? "",
      });
      showToast("Profile saved", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save profile", "error");
    }
  }

  return (
    <div className="flex-1 h-full overflow-y-auto bg-bg-window px-4 md:px-10 pt-[calc(1rem+env(safe-area-inset-top))] md:py-10 pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
      <div className="max-w-lg mx-auto space-y-6">
        <div className="flex items-center gap-2 md:gap-3">
          {onMobileBack && (
            <button
              type="button"
              onClick={onMobileBack}
              aria-label="Back to settings"
              className="md:hidden h-[44px] w-[44px] rounded-full flex items-center justify-center hover:bg-bg-hover text-text-primary"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <h2 className="text-lg font-semibold text-text-primary flex-1 text-center md:text-left capitalize">
            {section === "linked" ? "Linked devices" : section}
          </h2>
        </div>

        {section === "profile" && (
          <form onSubmit={handleSaveProfile} className="space-y-6">
            <div className="flex flex-col items-center gap-3">
              <Avatar name={displayName || user.display_name || "Me"} src={avatarUrl} size="xl" />
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={handleAvatarChange}
                className="hidden"
              />
              <Button
                type="button"
                variant="secondary"
                pill
                loading={uploading}
                onClick={() => fileRef.current?.click()}
                className="text-xs py-1.5 px-4"
              >
                Edit photo
              </Button>
            </div>

            <div className="rounded-2xl border border-divider bg-bg-sidebar p-4 space-y-3.5">
              <Input
                label="Display name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
              />
              <Input
                label="About"
                placeholder="Write a short bio"
                value={about}
                onChange={(e) => setAbout(e.target.value)}
              />
              <Input
                label="Username"
                placeholder="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>

            <p className="text-xs text-text-secondary leading-relaxed">
              People can find and message you using your phone number or username without exposing private info in search.
            </p>

            <div className="flex items-center justify-between">
              <p className="inline-flex items-center gap-1.5 text-xs text-text-secondary">
                <Lock className="h-3.5 w-3.5 text-accent" />
                <span>Encryption is simulated for this demo</span>
              </p>
              <Button type="submit" pill loading={loading}>
                Save
              </Button>
            </div>
          </form>
        )}

        {section === "privacy" && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-divider bg-bg-sidebar p-4 flex items-start gap-3">
              <Lock className="h-5 w-5 text-accent shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-text-primary">
                  Encryption is simulated
                </p>
                <p className="text-xs text-text-secondary leading-relaxed">
                  Messages in this student project travel over HTTP/WebSockets to a local SQLite backend. Do not enter sensitive real-world data.
                </p>
              </div>
            </div>

            <SettingToggle
              label="Read receipts"
              description="Let others see when you have read their messages."
              checked={settings.readReceipts}
              onToggle={() => {
                settings.updateSettings({ readReceipts: !settings.readReceipts });
                showToast("Privacy setting saved", "success");
              }}
            />
            <SettingToggle
              label="Typing indicators"
              description="Show when you are typing in active chats."
              checked={settings.typingIndicators}
              onToggle={() => {
                settings.updateSettings({ typingIndicators: !settings.typingIndicators });
                showToast("Privacy setting saved", "success");
              }}
            />
          </div>
        )}

        {section === "notifications" && (
          <div className="space-y-4">
            <SettingToggle
              label="In-app toast alerts"
              description="Display brief toast confirmations for contacts, groups, and settings."
              checked={settings.toastAlerts}
              onToggle={() => {
                settings.updateSettings({ toastAlerts: !settings.toastAlerts });
                showToast("Notification preference updated", "success");
              }}
            />
            <div className="rounded-2xl border border-divider bg-bg-sidebar p-4 flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-text-primary">Preview toast alert</p>
                <p className="text-xs text-text-secondary">Verify notifications appear properly.</p>
              </div>
              <Button
                type="button"
                variant="secondary"
                pill
                onClick={() => showToast("Notifications are enabled", "info")}
                className="text-xs py-1.5 px-4"
              >
                Send test
              </Button>
            </div>
          </div>
        )}

        {section === "appearance" && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-divider bg-bg-sidebar p-4 space-y-3">
              <p className="text-sm font-medium text-text-primary">Theme</p>
              <div className="grid grid-cols-3 gap-2.5">
                {(["light", "dark", "system"] as const).map((mode) => {
                  const selected = settings.theme === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        settings.setTheme(mode);
                        showToast(`Theme set to ${mode}`, "success");
                      }}
                      className={`rounded-xl border p-3 flex flex-col sm:flex-row items-center justify-center gap-2 text-xs sm:text-sm font-medium transition-colors ${
                        selected
                          ? "border-accent bg-[var(--color-accent-soft)] text-accent"
                          : "border-divider bg-bg-window text-text-primary hover:bg-bg-hover"
                      }`}
                    >
                      {mode === "light" ? (
                        <Sun className="h-4 w-4" />
                      ) : mode === "dark" ? (
                        <Moon className="h-4 w-4" />
                      ) : (
                        <Monitor className="h-4 w-4" />
                      )}
                      <span className="capitalize">{mode}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <SettingToggle
              label="Compact message density"
              description="Reduce vertical padding between chat bubbles."
              checked={settings.compactDensity}
              onToggle={() => {
                settings.updateSettings({ compactDensity: !settings.compactDensity });
                showToast("Appearance saved", "success");
              }}
            />
          </div>
        )}

        {section === "linked" && (
          <div className="rounded-2xl border border-divider bg-bg-sidebar p-6 text-center space-y-3">
            <div className="h-12 w-12 rounded-2xl bg-bg-window border border-divider mx-auto flex items-center justify-center text-accent">
              <Laptop className="h-6 w-6" />
            </div>
            <h3 className="text-base font-semibold text-text-primary">
              Linked devices — Coming Soon
            </h3>
            <p className="text-xs text-text-secondary max-w-sm mx-auto leading-relaxed">
              Multi-device QR linking is simulated as single-browser sessions in this demo.
            </p>
            <Button type="button" pill onClick={onBackToChats} className="text-xs py-2 px-5">
              Back to Chats
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function SettingToggle({
  label,
  description,
  checked,
  onToggle,
}: {
  label: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="rounded-2xl border border-divider bg-bg-sidebar p-4 flex items-center justify-between gap-4">
      <div>
        <p className="text-sm font-medium text-text-primary">{label}</p>
        <p className="text-xs text-text-secondary mt-0.5">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={onToggle}
        className="min-h-[44px] min-w-[44px] flex items-center justify-end shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-xl"
      >
        <span
          className={`relative h-6 w-11 rounded-full transition-colors ${
            checked ? "bg-accent" : "bg-bg-selected"
          }`}
        >
          <span
            className={`block h-5 w-5 rounded-full bg-white shadow transition-transform translate-y-0.5 ${
              checked ? "translate-x-5" : "translate-x-0.5"
            }`}
          />
        </span>
      </button>
    </div>
  );
}
