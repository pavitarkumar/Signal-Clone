const SENDER_COLORS = [
  "#7E3AF2",
  "#9A6B2F",
  "#D93025",
  "#0F766E",
  "#1D4ED8",
  "#B45309",
];

export function getSenderColor(senderId: number): string {
  return SENDER_COLORS[Math.abs(senderId) % SENDER_COLORS.length];
}

export function formatConversationTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);

  if (diffMins < 1) return "now";
  if (diffMins < 60) return `${diffMins}m`;

  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  const diffDays = Math.floor(diffMs / 86400000);
  if (diffDays < 7) {
    return date.toLocaleDateString([], { weekday: "short" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const diffMins = Math.floor((now.getTime() - date.getTime()) / 60000);
  if (diffMins >= 0 && diffMins < 1) return "now";
  if (diffMins >= 1 && diffMins < 60) return `${diffMins}m`;
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function getDateKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function formatDateSeparator(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const todayKey = getDateKey(now.toISOString());
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  const yestKey = getDateKey(yest.toISOString());

  const targetKey = getDateKey(iso);
  if (targetKey === todayKey) return "Today";
  if (targetKey === yestKey) return "Yesterday";
  return date.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function formatLastSeen(iso: string | null, isOnline: boolean): string {
  if (isOnline) return "Online";
  if (!iso) return "Offline";
  return `Last seen ${formatConversationTime(iso)}`;
}
