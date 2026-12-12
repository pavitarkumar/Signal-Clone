"use client";

import { useState } from "react";
import { ArrowLeft, Bell, Laptop, Lock, LogOut, Palette, UserCircle } from "lucide-react";
import { SettingsDetailPane, type SettingsSection } from "@/components/settings/SettingsDetailPane";
import { Avatar } from "@/components/ui/Avatar";
import type { User } from "@/types/auth";

interface SettingsViewProps {
  user: User;
  onLogout: () => void;
  onBackToChats: () => void;
}

const NAV_ITEMS: Array<{ id: SettingsSection; label: string; icon: typeof Lock }> = [
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "privacy", label: "Privacy", icon: Lock },
  { id: "linked", label: "Linked devices", icon: Laptop },
];

export function SettingsView({ user, onLogout, onBackToChats }: SettingsViewProps) {
  const [section, setSection] = useState<SettingsSection>("profile");
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);

  function selectSection(next: SettingsSection) {
    setSection(next);
    setMobileDetailOpen(true);
  }

  return (
    <div className="md:col-span-2 flex h-full w-full overflow-hidden">
      {/* Left Settings List matching desktop setting functions.jpeg */}
      <aside
        aria-label="Settings categories"
        className={`${
          mobileDetailOpen ? "hidden md:flex" : "flex"
        } flex-col h-full w-full md:w-[320px] bg-bg-sidebar md:border-r border-divider px-3 pt-[calc(0.75rem+env(safe-area-inset-top))] md:pt-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-4 overflow-y-auto shrink-0`}
      >
        <div className="flex items-center gap-2 px-1 pt-1 pb-3">
          <button
            type="button"
            onClick={onBackToChats}
            aria-label="Back to chats"
            className="md:hidden h-[44px] w-[44px] rounded-full flex items-center justify-center hover:bg-bg-hover text-text-primary"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="text-[20px] font-bold text-text-primary tracking-tight">Settings</h1>
        </div>

        <button
          type="button"
          onClick={() => selectSection("profile")}
          className={`w-full rounded-xl p-2.5 flex items-center gap-3 text-left transition-colors mb-2 ${
            section === "profile" ? "bg-bg-selected" : "hover:bg-bg-hover"
          }`}
        >
          <Avatar name={user.display_name || "Me"} src={user.avatar_url} size="lg" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-text-primary truncate">
              {user.display_name}
            </p>
            <p className="text-xs text-text-secondary truncate">
              {user.username ? `@${user.username}` : user.phone}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => selectSection("profile")}
          className={`w-full px-3 py-2.5 min-h-[44px] rounded-xl flex items-center gap-3 text-sm font-medium transition-colors ${
            section === "profile"
              ? "bg-bg-selected text-text-primary"
              : "text-text-primary hover:bg-bg-hover"
          }`}
        >
          <UserCircle className="h-4 w-4 text-text-secondary" />
          <span>Profile</span>
        </button>

        <div className="my-2 border-t border-divider" />

        <div className="space-y-0.5 flex-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectSection(item.id)}
                className={`w-full px-3 py-2.5 min-h-[44px] rounded-xl flex items-center justify-between text-sm font-medium transition-colors ${
                  active
                    ? "bg-bg-selected text-text-primary"
                    : "text-text-primary hover:bg-bg-hover"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-4 w-4 text-text-secondary" />
                  <span>{item.label}</span>
                </span>
                {item.id === "linked" && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-bg-input text-text-secondary">
                    Soon
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="mt-4 w-full px-3 py-2.5 min-h-[44px] rounded-xl flex items-center gap-3 text-sm font-medium text-red-600 hover:bg-bg-hover"
        >
          <LogOut className="h-4 w-4" />
          <span>Log out</span>
        </button>
      </aside>

      {/* Right Settings Detail Pane */}
      <div className={`${mobileDetailOpen ? "flex" : "hidden md:flex"} flex-1 h-full overflow-hidden`}>
        <SettingsDetailPane
          user={user}
          section={section}
          onMobileBack={() => setMobileDetailOpen(false)}
          onBackToChats={onBackToChats}
        />
      </div>
    </div>
  );
}
