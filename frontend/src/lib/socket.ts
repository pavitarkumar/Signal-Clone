import type { WsServerEvent } from "@/types/chat";

const DEFAULT_WS_URL = "ws://localhost:8000/ws";

function resolveDefaultWsUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_WS_URL?.trim();
  if (explicit) return explicit;
  const api = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (api) {
    const normalized = api.replace(/\/+$/, "");
    if (normalized.startsWith("https://")) return `wss://${normalized.slice(8)}/ws`;
    if (normalized.startsWith("http://")) return `ws://${normalized.slice(7)}/ws`;
  }
  return DEFAULT_WS_URL;
}

type EventListener = (event: WsServerEvent) => void;
type StatusListener = (status: "disconnected" | "connecting" | "connected") => void;

class SignalSocketClient {
  private ws: WebSocket | null = null;
  private token: string | null = null;
  private manualClose = false;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private hasConnectedOnce = false;
  private authenticated = false;
  private eventListeners = new Set<EventListener>();
  private statusListeners = new Set<StatusListener>();
  private reconnectListeners = new Set<() => void>();

  private get wsUrl(): string {
    return resolveDefaultWsUrl();
  }

  private emitStatus(status: "disconnected" | "connecting" | "connected"): void {
    this.statusListeners.forEach((cb) => cb(status));
  }

  connect(token: string): void {
    if (!token || typeof window === "undefined") return;

    if (
      this.ws &&
      this.token === token &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.clearReconnectTimer();
    this.token = token;
    this.manualClose = false;
    this.authenticated = false;

    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }

    this.emitStatus("connecting");
    const socket = new WebSocket(this.wsUrl);
    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket || !this.token) return;
      socket.send(JSON.stringify({ type: "auth", token: this.token }));
    };

    socket.onmessage = (msgEvent: MessageEvent<string>) => {
      if (this.ws !== socket) return;
      let parsed: WsServerEvent;
      try {
        parsed = JSON.parse(msgEvent.data) as WsServerEvent;
      } catch {
        return;
      }

      if (parsed.type === "auth.ok") {
        const isReconnect = this.hasConnectedOnce;
        this.hasConnectedOnce = true;
        this.authenticated = true;
        this.reconnectAttempt = 0;
        this.emitStatus("connected");
        if (isReconnect) {
          this.reconnectListeners.forEach((cb) => cb());
        }
      } else if (parsed.type === "auth.error") {
        this.manualClose = true;
        socket.close();
      }

      this.eventListeners.forEach((cb) => cb(parsed));
    };

    socket.onclose = () => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.authenticated = false;
      this.emitStatus("disconnected");
      if (!this.manualClose && this.token) {
        this.scheduleReconnect();
      }
    };

    socket.onerror = () => {
      // onclose handles reconnect cleanly
    };
  }

  disconnect(): void {
    this.manualClose = true;
    this.token = null;
    this.authenticated = false;
    this.hasConnectedOnce = false;
    this.reconnectAttempt = 0;
    this.clearReconnectTimer();
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    this.emitStatus("disconnected");
  }

  send(type: string, data: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.authenticated) {
      return false;
    }
    this.ws.send(JSON.stringify({ type, data }));
    return true;
  }

  subscribe(listener: EventListener): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  getStatus(): "disconnected" | "connecting" | "connected" {
    if (!this.ws) return "disconnected";
    if (this.authenticated && this.ws.readyState === WebSocket.OPEN) return "connected";
    if (
      this.ws.readyState === WebSocket.OPEN ||
      this.ws.readyState === WebSocket.CONNECTING
    ) {
      return "connecting";
    }
    return "disconnected";
  }

  onStatusChange(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  onReconnect(listener: () => void): () => void {
    this.reconnectListeners.add(listener);
    return () => {
      this.reconnectListeners.delete(listener);
    };
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (typeof window === "undefined") return;
    this.clearReconnectTimer();
    const delay = Math.min(1000 * 2 ** this.reconnectAttempt, 15000);
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      if (!this.manualClose && this.token) {
        this.connect(this.token);
      }
    }, delay);
  }
}

export const signalSocket = new SignalSocketClient();
