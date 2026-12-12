import type { MessageStatus } from "@/types/chat";

interface StatusTicksProps {
  status: MessageStatus;
  variant?: "bubble" | "list";
}

function CheckCircleOutline({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.35" />
      <path
        d="M5.2 8.2L7.1 10.1L11 6.1"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CheckCircleFilled({ className, checkColor }: { className?: string; checkColor: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <circle cx="8" cy="8" r="7" fill="currentColor" />
      <path
        d="M5.2 8.2L7.1 10.1L11 6.1"
        stroke={checkColor}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function StatusTicks({ status, variant = "bubble" }: StatusTicksProps) {
  const tone = variant === "bubble" ? "text-white/90" : "text-text-secondary";
  const innerCheckColor = variant === "bubble" ? "#2C6BED" : "#FFFFFF";

  if (status === "sending") {
    return (
      <span className={`inline-flex items-center ${tone}`} title="Sending">
        <svg viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5" aria-hidden="true">
          <circle
            cx="8"
            cy="8"
            r="6.25"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeDasharray="2.5 2.5"
          />
        </svg>
      </span>
    );
  }

  if (status === "sent") {
    return (
      <span className={`inline-flex items-center ${tone}`} title="Sent">
        <CheckCircleOutline className="h-3.5 w-3.5" />
      </span>
    );
  }

  if (status === "delivered") {
    return (
      <span className={`inline-flex items-center -space-x-1 ${tone}`} title="Delivered">
        <CheckCircleOutline className="h-3.5 w-3.5" />
        <CheckCircleOutline className="h-3.5 w-3.5" />
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center -space-x-1 ${tone}`} title="Read">
      <CheckCircleFilled className="h-3.5 w-3.5" checkColor={innerCheckColor} />
      <CheckCircleFilled className="h-3.5 w-3.5" checkColor={innerCheckColor} />
    </span>
  );
}
