"use client";
// Drawer — right-slide panel 480px, Esc/click-outside closes, body scroll-lock.
// bg-[var(--bg-1)] border-l border-border. 150ms transform transition.
import * as React from "react";

type Props = {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
};

export function Drawer({ open, onClose, children }: Props) {
  // Esc closes
  React.useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, onClose]);

  // Body scroll-lock while open
  React.useEffect(() => {
    if (open) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" aria-modal>
      {/* Click-outside backdrop */}
      <div
        className="absolute inset-0 bg-black/40"
        aria-hidden
        onClick={onClose}
      />
      {/* Panel */}
      <div
        className="relative z-10 flex h-full w-[480px] flex-col overflow-y-auto"
        style={{
          background: "var(--bg-1)",
          borderLeft: "1px solid var(--border-1)",
          animation: "drawer-slide-in 150ms cubic-bezier(0.22,1,0.36,1) both",
        }}
        role="dialog"
      >
        {children}
      </div>
      <style>{`
        @keyframes drawer-slide-in {
          from { transform: translateX(100%); }
          to   { transform: translateX(0); }
        }
      `}</style>
    </div>
  );
}
