"use client";

import { Layers, LogOut, MessageCircle, Moon, Phone, Settings, Sun } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { RelayLogo } from "@/components/ui/RelayLogo";
import { useSettingsStore } from "@/store/settings";
import type { User } from "@/types/auth";

export type NavTab = "chats" | "calls" | "stories" | "settings";

interface NavRailProps {
  user: User;
  activeTab: NavTab;
  unreadChatsCount: number;
  hideMobileNav?: boolean;
  onSelectTab: (tab: NavTab) => void;
  onLogout: () => void;
}

export function NavRail({
  user,
  activeTab,
  unreadChatsCount,
  hideMobileNav = false,
  onSelectTab,
  onLogout,
}: NavRailProps) {
  const effectiveTheme = useSettingsStore((s) => s.effectiveTheme);
  const toggleTheme = useSettingsStore((s) => s.toggleTheme);

  const navItems: Array<{ id: NavTab; label: string; badge?: number }> = [
    { id: "chats", label: "Chats", badge: unreadChatsCount },
    { id: "calls", label: "Calls" },
    { id: "stories", label: "Stories" },
  ];

  const renderIcon = (id: NavTab, active: boolean) => {
    if (id === "chats") {
      return <MessageCircle className={`h-5 w-5 ${active ? "fill-current" : ""}`} />;
    }
    if (id === "calls") {
      return <Phone className="h-5 w-5" />;
    }
    return <Layers className="h-5 w-5" />;
  };

  return (
    <>
      {/* Desktop 72px Left Nav Rail */}
      <aside
        aria-label="Primary navigation"
        className="hidden md:flex flex-col items-center justify-between h-full w-[72px] bg-bg-rail border-r border-divider py-3 select-none"
      >
        <div className="flex flex-col items-center gap-2 w-full">
          <button
            type="button"
            aria-label="Relay Home"
            title="Relay"
            onClick={() => onSelectTab("chats")}
            className="h-10 w-10 rounded-xl flex items-center justify-center hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <RelayLogo size="sm" />
          </button>

          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-label={item.label}
                aria-current={active ? "page" : undefined}
                title={item.label}
                onClick={() => onSelectTab(item.id)}
                className={`relative h-11 w-12 rounded-xl flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  active
                    ? "bg-bg-selected text-text-primary"
                    : "text-text-secondary hover:bg-bg-hover hover:text-text-primary"
                }`}
              >
                {renderIcon(item.id, active)}
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[var(--color-badge-nav)] text-white text-[10px] font-semibold flex items-center justify-center">
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col items-center gap-2.5 w-full">
          <button
            type="button"
            aria-label={effectiveTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={effectiveTheme === "dark" ? "Light mode" : "Dark mode"}
            onClick={() => toggleTheme()}
            className="h-9 w-12 rounded-xl flex items-center justify-center text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {effectiveTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            aria-label="Settings"
            aria-current={activeTab === "settings" ? "page" : undefined}
            title="Settings"
            onClick={() => onSelectTab("settings")}
            className={`h-10 w-12 rounded-xl flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              activeTab === "settings"
                ? "bg-bg-selected text-text-primary"
                : "text-text-secondary hover:bg-bg-hover hover:text-text-primary"
            }`}
          >
            <Settings className="h-5 w-5" />
          </button>

          <button
            type="button"
            aria-label="Profile"
            title={user.display_name || "Profile"}
            onClick={() => onSelectTab("settings")}
            className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Avatar name={user.display_name || "Me"} src={user.avatar_url} size="sm" />
          </button>

          <button
            type="button"
            aria-label="Log out"
            title="Log out"
            onClick={onLogout}
            className="h-9 w-10 rounded-xl flex items-center justify-center text-text-secondary hover:bg-bg-hover hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* Mobile <768px Bottom Nav Bar matching phone inside app ui */}
      {!hideMobileNav && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-0 inset-x-0 min-h-[calc(64px+env(safe-area-inset-bottom))] pb-[env(safe-area-inset-bottom)] bg-bg-rail border-t border-divider grid grid-cols-3 items-center px-4 z-20"
        >
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={item.label}
              aria-current={active ? "page" : undefined}
              onClick={() => onSelectTab(item.id)}
              className="flex flex-col items-center justify-center gap-1 min-h-[48px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-xl py-1"
            >
              <span
                className={`relative px-5 py-1 rounded-full transition-colors ${
                  active ? "bg-[var(--color-accent-soft)] text-text-primary" : "text-text-secondary"
                }`}
              >
                {renderIcon(item.id, active)}
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="absolute -top-0.5 right-2 min-w-[16px] h-4 px-1 rounded-full bg-[var(--color-badge-nav)] text-white text-[10px] font-semibold flex items-center justify-center">
                    {item.badge}
                  </span>
                )}
              </span>
              <span
                className={`text-[11px] ${
                  active ? "font-semibold text-text-primary" : "text-text-secondary"
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
        </nav>
      )}
    </>
  );
}
