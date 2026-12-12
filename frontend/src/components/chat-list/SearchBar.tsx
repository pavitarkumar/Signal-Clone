"use client";

import { ListFilter, Search, X } from "lucide-react";

interface SearchBarProps {
  query: string;
  unreadOnly: boolean;
  onQueryChange: (value: string) => void;
  onToggleUnread: () => void;
}

export function SearchBar({
  query,
  unreadOnly,
  onQueryChange,
  onToggleUnread,
}: SearchBarProps) {
  return (
    <div className="px-3 pb-2.5 flex items-center gap-1.5 md:gap-2">
      <div className="relative flex-1 min-w-0">
        <Search
          className="h-4 w-4 text-text-secondary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          id="sidebar-search-input"
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Search"
          aria-label="Search conversations"
          className="w-full rounded-full bg-bg-input pl-9 pr-10 md:pr-8 py-2 md:py-1.5 min-h-[44px] md:min-h-0 text-[16px] md:text-sm text-text-primary placeholder:text-text-secondary focus:outline-none focus:ring-2 focus:ring-accent/35"
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange("")}
            aria-label="Clear search"
            className="absolute right-0.5 md:right-2 top-1/2 -translate-y-1/2 h-[44px] w-[44px] md:h-6 md:w-6 flex items-center justify-center text-text-secondary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-full"
          >
            <X className="h-4 w-4 md:h-3.5 md:w-3.5" />
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={onToggleUnread}
        aria-label={unreadOnly ? "Show all conversations" : "Filter unread conversations"}
        aria-pressed={unreadOnly}
        title={unreadOnly ? "Showing unread only" : "Filter unread"}
        className={`h-[44px] w-[44px] md:h-8 md:w-8 rounded-full flex items-center justify-center shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
          unreadOnly
            ? "bg-accent text-white"
            : "text-text-secondary hover:bg-bg-hover hover:text-text-primary"
        }`}
      >
        <ListFilter className="h-4 w-4" />
      </button>
    </div>
  );
}
