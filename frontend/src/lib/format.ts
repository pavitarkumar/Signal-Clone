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

export function parseServerDate(iso: string): Date {
  const trimmed = iso.trim();
  const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  if (!hasTz && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(trimmed)) {
    return new Date(`${trimmed.replace(" ", "T")}Z`);
  }
  return new Date(trimmed);
}

export function formatConversationTime(iso: string): string {
  const date = parseServerDate(iso);
  const now = new Date();
  const diffMs = Math.max(0, now.getTime() - date.getTime());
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
  const date = parseServerDate(iso);
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function getDateKey(iso: string): string {
  const d = parseServerDate(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function formatDateSeparator(iso: string): string {
  const date = parseServerDate(iso);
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
