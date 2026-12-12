"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Lock, AlertCircle } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

interface HealthState {
  status: string;
  db: string;
  service: string;
}

export default function HomePage() {
  const [health, setHealth] = useState<HealthState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`${API_URL}/health`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: HealthState) => {
        if (active) setHealth(data);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="min-h-screen flex items-center justify-center bg-bg-sidebar p-6">
      <div className="w-full max-w-md rounded-2xl border border-divider bg-bg-window p-6 shadow-sm space-y-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-accent text-white flex items-center justify-center font-semibold">
            S
          </div>
          <div>
            <h1 className="text-lg font-semibold text-text-primary">Signal Clone</h1>
            <p className="text-xs text-text-secondary">Phase 1 — Foundation & Health Check</p>
          </div>
        </div>

        <div className="rounded-xl bg-bg-sidebar p-3.5 border border-divider text-sm">
          {health ? (
            <div className="flex items-center gap-2 text-emerald-700">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Backend: <strong>{health.status}</strong> ({health.db})
              </span>
            </div>
          ) : error ? (
            <div className="flex items-center gap-2 text-red-600">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>Backend unreachable: {error}</span>
            </div>
          ) : (
            <span className="text-text-secondary">Checking backend health...</span>
          )}
        </div>

        <div className="flex items-start gap-2 text-xs text-text-secondary bg-bg-sidebar rounded-xl p-3 border border-divider">
          <Lock className="h-4 w-4 shrink-0 mt-0.5 text-accent" />
          <span>
            Demo notice: Encryption is simulated for this assignment. Do not use for real private
            communications.
          </span>
        </div>
      </div>
    </main>
  );
}
