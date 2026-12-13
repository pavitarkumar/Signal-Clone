"use client";

import { Phone, Video } from "lucide-react";
import type { GroupCallStateData } from "@/types/chat";

interface GroupCallBannerProps {
  callState: GroupCallStateData;
  currentUserId: number;
  isBusy: boolean;
  onJoin: () => void;
}

export function GroupCallBanner({
  callState,
  currentUserId,
  isBusy,
  onJoin,
}: GroupCallBannerProps) {
  if (!callState.active) return null;

  const isVideo = callState.call_type === "video";
  const countText = `${callState.participant_count}/${callState.max_participants} in call`;
  const alreadyJoinedElsewhere = callState.participants.some((p) => p.user_id === currentUserId);

  return (
    <div
      role="region"
      aria-label="Active group call"
      className="border-b border-divider bg-emerald-500/10 px-3 md:px-4 py-2 flex items-center justify-between gap-2 shrink-0"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="h-8 w-8 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
          {isVideo ? <Video className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
        </span>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-text-primary truncate">
            {isVideo ? "Group video call" : "Group voice call"} · {countText}
          </p>
          <p className="text-[11px] text-text-secondary truncate">
            {callState.participants.map((p) => p.display_name.split(" ")[0]).join(", ")}
          </p>
        </div>
      </div>

      {alreadyJoinedElsewhere ? (
        <button
          type="button"
          disabled
          className="min-h-[44px] md:min-h-0 md:h-8 px-3.5 rounded-full bg-bg-sidebar border border-divider text-xs font-semibold text-text-secondary opacity-85 cursor-not-allowed shrink-0"
        >
          In call elsewhere
        </button>
      ) : callState.is_full ? (
        <button
          type="button"
          disabled
          className="min-h-[44px] md:min-h-0 md:h-8 px-3.5 rounded-full bg-bg-sidebar border border-divider text-xs font-semibold text-text-secondary opacity-80 cursor-not-allowed shrink-0"
        >
          Call is full
        </button>
      ) : (
        <button
          type="button"
          disabled={isBusy}
          onClick={onJoin}
          className="min-h-[44px] md:min-h-0 md:h-8 px-4 rounded-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent shrink-0"
        >
          Join call
        </button>
      )}
    </div>
  );
}
