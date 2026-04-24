"use client";

import { useState } from "react";
import { X, Loader2 } from "lucide-react";
import Button from "@/app/dashboard/components/button";

interface UsdGateModalProps {
  onClose: () => void;
  onSwitchToINR: () => void;
}

export function UsdGateModal({ onClose, onSwitchToINR }: UsdGateModalProps) {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleJoinWaitlist(e: React.FormEvent) {
    e.preventDefault();
    if (!email) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/waitlist/usd", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Failed to join waitlist");
      }
      setJoined(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="glass rounded-2xl p-8 max-w-md w-full space-y-5 relative">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
        >
          <X size={18} />
        </button>

        <div className="space-y-2">
          <h2 className="text-xl font-bold text-foreground">USD payments coming soon</h2>
          <p className="text-sm text-muted-foreground">
            USD checkout via Stripe is rolling out shortly. You can pay in INR
            via Razorpay right now, or join the USD waitlist and we'll notify you
            the moment it's live.
          </p>
        </div>

        {joined ? (
          <div className="rounded-lg bg-success/10 border border-success/20 text-success text-sm p-4 text-center">
            You're on the list. We'll email you when USD payments launch.
          </div>
        ) : (
          <form onSubmit={handleJoinWaitlist} className="space-y-3">
            <input
              type="email"
              placeholder="your@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full rounded-lg border border-border bg-muted px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
            />
            {error && (
              <p className="text-xs text-danger">{error}</p>
            )}
            <Button
              type="submit"
              variant="secondary"
              className="w-full"
              disabled={loading}
            >
              {loading ? <Loader2 size={14} className="animate-spin" /> : null}
              Join USD waitlist
            </Button>
          </form>
        )}

        <div className="border-t border-border pt-4">
          <Button
            variant="primary"
            className="w-full"
            onClick={() => {
              onSwitchToINR();
              onClose();
            }}
          >
            Pay in INR via Razorpay
          </Button>
          <p className="text-xs text-muted-foreground text-center mt-2">
            Same product, billed in Indian Rupees.
          </p>
        </div>
      </div>
    </div>
  );
}
