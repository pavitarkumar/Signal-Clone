"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  maxWidthClass?: string;
  fullScreenMobile?: boolean;
}

export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidthClass = "max-w-md",
  fullScreenMobile = true,
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className={`fixed inset-0 z-50 flex items-center justify-center bg-black/40 ${
        fullScreenMobile ? "p-0 md:p-4" : "p-4"
      }`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidthClass} ${
          fullScreenMobile
            ? "h-[100dvh] md:h-auto md:max-h-[90dvh] rounded-none md:rounded-2xl border-0 md:border"
            : "rounded-2xl border"
        } border-divider bg-bg-window shadow-xl flex flex-col overflow-hidden`}
      >
        <div
          className={`flex items-center justify-between px-4 md:px-5 py-3 md:py-3.5 border-b border-divider shrink-0 ${
            fullScreenMobile ? "pt-[calc(0.75rem+env(safe-area-inset-top))] md:pt-3.5" : ""
          }`}
        >
          <h2 className="text-base font-semibold text-text-primary">{title}</h2>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={onClose}
            className="h-[44px] w-[44px] md:h-8 md:w-8 rounded-full flex items-center justify-center text-text-secondary hover:bg-bg-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div
          className={`flex-1 overflow-y-auto p-4 md:p-5 ${
            fullScreenMobile ? "pb-[calc(1rem+env(safe-area-inset-bottom))] md:pb-5" : ""
          }`}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  danger = false,
  loading = false,
  onConfirm,
  onClose,
}: ConfirmModalProps) {
  return (
    <Modal open={open} title={title} onClose={onClose} maxWidthClass="max-w-sm" fullScreenMobile={false}>
      <div className="space-y-5">
        <p className="text-sm text-text-secondary">{description}</p>
        <div className="flex items-center justify-end gap-2">
          <Button variant="secondary" pill onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button
            pill
            loading={loading}
            onClick={onConfirm}
            className={danger ? "!bg-red-600 hover:!bg-red-700" : ""}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
