"use client";

import { useEffect, useState } from "react";
import { Loader2, AlertTriangle, AlertCircle } from "lucide-react";
import { useUser } from "@/hooks/useUser";
import { useApi } from "@/hooks/useApi";
import { createClient } from "@/utils/supabase/client";
import { UsageKpiStrip } from "@/app/dashboard/components/usage-kpi-strip";

export default function SettingsPage() {
  const { user } = useUser();
  const { apiCall } = useApi();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    if (!user) return;
    setEmail(user.email ?? "");
    setDisplayName(user.user_metadata?.display_name || user.user_metadata?.full_name || "");
  }, [user]);

  const handleSave = async () => {
    setSaving(true);
    setSaveSuccess(false);
    try {
      const supabase = createClient();
      await supabase.auth.updateUser({ data: { display_name: displayName } });
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) { console.error(err); } finally { setSaving(false); }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await fetch("/api/auth/signout", { method: "POST" });
      window.location.href = "/login";
    } catch { setSigningOut(false); }
  };

  const handleDeleteAccount = async () => {
    if (!email || deleteConfirmText.trim().toLowerCase() !== email.toLowerCase()) {
      setDeleteError("Type your email exactly to confirm.");
      return;
    }
    setDeletingAccount(true);
    setDeleteError("");
    try {
      await apiCall("/api/user", { method: "DELETE" });
      // Sign out and redirect
      try {
        await fetch("/api/auth/signout", { method: "POST" });
      } catch { /* ignore — account already gone */ }
      window.location.href = "/";
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Failed to delete account");
      setDeletingAccount(false);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-title">Settings</div>
          <div className="page-sub">Connections, brand voice, approval modes, safety.</div>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        {/* Usage & costs — 30-day KPI strip */}
        <UsageKpiStrip />

        {/* Profile */}
        <div className="card" style={{ padding: 24 }}>
          <div className="card-head"><span className="card-title">Profile <strong>settings</strong></span></div>
          <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 400 }}>
            <div>
              <div style={{ fontSize: 11, color: "var(--text-3)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 6 }}>Email</div>
              <input type="email" value={email} disabled
                style={{ width: "100%", padding: "8px 12px", borderRadius: 8, border: "1px solid var(--border-1)", background: "var(--bg-3)", color: "var(--text-3)", fontSize: 13 }}/>
            </div>
            <div>
              <div style={{ fontSize: 11, color: "var(--text-3)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 6 }}>Display name</div>
              <input type="text" placeholder="Your name" value={displayName} onChange={e => setDisplayName(e.target.value)}
                style={{ width: "100%", padding: "8px 12px", borderRadius: 8, border: "1px solid var(--border-2)", background: "var(--bg-3)", color: "var(--text-0)", fontSize: 13, outline: "none" }}/>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <button className="btn primary sm" onClick={handleSave} disabled={saving}>
                {saving ? <><Loader2 size={12}/> Saving...</> : "Save changes"}
              </button>
              {saveSuccess && <span style={{ fontSize: 12, color: "var(--green)" }}>Saved!</span>}
            </div>
          </div>
        </div>

        {/* Account */}
        <div className="card" style={{ padding: 24 }}>
          <div className="card-head"><span className="card-title">Account <strong>actions</strong></span></div>
          <div style={{ display: "flex", gap: 10 }}>
            <button className="btn outline sm" onClick={handleSignOut} disabled={signingOut}>
              {signingOut ? <><Loader2 size={12}/> Signing out...</> : "Sign out"}
            </button>
            <button
              className="btn red-outline sm"
              onClick={() => { setDeleteOpen(true); setDeleteConfirmText(""); setDeleteError(""); }}
              data-testid="open-delete-account-modal"
            >
              Delete account
            </button>
          </div>
        </div>
      </div>

      {/* Delete account confirm modal */}
      {deleteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-title"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 50,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            background: "rgba(0,0,0,0.6)",
            backdropFilter: "blur(4px)",
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget && !deletingAccount) setDeleteOpen(false);
          }}
        >
          <div
            style={{
              background: "var(--bg-1)",
              border: "1px solid var(--border-2)",
              borderRadius: 16,
              padding: 24,
              maxWidth: 440,
              width: "100%",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
              <AlertTriangle size={18} style={{ color: "var(--red)" }} />
              <div
                id="delete-account-title"
                style={{ fontSize: 16, fontWeight: 600, color: "var(--text-0)" }}
              >
                Delete account permanently
              </div>
            </div>
            <p style={{ fontSize: 13, color: "var(--text-2)", lineHeight: 1.55, marginBottom: 14 }}>
              This removes your profile, connected accounts, goals, agent runs,
              personas, approvals, and cancels any active subscription. This
              cannot be undone.
            </p>
            <label style={{ fontSize: 11, color: "var(--text-3)", textTransform: "uppercase", letterSpacing: "0.1em", display: "block", marginBottom: 6 }}>
              Type <span style={{ color: "var(--text-0)" }}>{email}</span> to confirm
            </label>
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => { setDeleteConfirmText(e.target.value); setDeleteError(""); }}
              placeholder="your@email.com"
              data-testid="delete-account-confirm-input"
              style={{
                width: "100%",
                padding: "8px 12px",
                borderRadius: 8,
                border: "1px solid var(--border-2)",
                background: "var(--bg-3)",
                color: "var(--text-0)",
                fontSize: 13,
                outline: "none",
                marginBottom: 12,
              }}
            />
            {deleteError && (
              <div style={{ fontSize: 12, color: "var(--red)", marginBottom: 10, display: "flex", alignItems: "center", gap: 6 }}>
                <AlertCircle size={12} /> {deleteError}
              </div>
            )}
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button
                className="btn outline sm"
                onClick={() => setDeleteOpen(false)}
                disabled={deletingAccount}
              >
                Cancel
              </button>
              <button
                className="btn red-outline sm"
                onClick={handleDeleteAccount}
                disabled={
                  deletingAccount ||
                  !email ||
                  deleteConfirmText.trim().toLowerCase() !== email.toLowerCase()
                }
                data-testid="delete-account-confirm-button"
              >
                {deletingAccount ? <><Loader2 size={12}/> Deleting...</> : "Delete account"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
