"use client";

import { Layers, Phone } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface ComingSoonViewProps {
  section: "calls" | "stories";
  onBackToChats: () => void;
}

export function ComingSoonView({ section, onBackToChats }: ComingSoonViewProps) {
  const isCalls = section === "calls";

  return (
    <section className="md:col-span-2 flex flex-col items-center justify-center h-full bg-bg-window px-6 pb-20 md:pb-0 text-center">
      <div className="max-w-sm w-full space-y-4">
        <div className="h-14 w-14 rounded-2xl bg-bg-sidebar border border-divider mx-auto flex items-center justify-center text-accent">
          {isCalls ? <Phone className="h-6 w-6" /> : <Layers className="h-6 w-6" />}
        </div>
        <h2 className="text-lg font-semibold text-text-primary">
          {isCalls ? "1-to-1 Calls Are Live" : "Stories — Coming Soon"}
        </h2>
        <p className="text-xs text-text-secondary leading-relaxed">
          {isCalls
            ? "Open any 1-to-1 chat and tap the phone or video button in the chat header to start a WebRTC voice or video call. A dedicated call history tab is coming soon."
            : "Ephemeral 24-hour status Stories are planned as a Coming Soon placeholder in this assignment demo."}
        </p>
        <Button pill onClick={onBackToChats} className="text-xs py-2 px-5">
          Back to Chats
        </Button>
      </div>
    </section>
  );
}
