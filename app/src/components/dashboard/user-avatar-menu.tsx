"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { useUser } from "@/hooks/useUser";

function initial(u: { email?: string | null; user_metadata?: any } | null) {
  if (!u) return "·";
  const name = u.user_metadata?.full_name || u.user_metadata?.name;
  if (name) return String(name).trim().charAt(0).toUpperCase();
  if (u.email) return u.email.charAt(0).toUpperCase();
  return "·";
}

export function UserAvatarMenu() {
  const { user } = useUser();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const signOut = async () => {
    const supa = createClient();
    await supa.auth.signOut();
    setOpen(false);
    router.push("/login");
  };

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        aria-label="Account menu"
        onClick={() => setOpen((v) => !v)}
        className="avatar"
        style={{ cursor: "pointer" }}
      >
        {initial(user)}
      </button>
      {open && (
        <div
          role="menu"
          style={{
            position: "absolute",
            top: "calc(100% + 8px)",
            right: 0,
            minWidth: 220,
            background: "var(--bg-1)",
            border: "1px solid var(--border-1)",
            borderRadius: 12,
            boxShadow: "0 12px 40px rgba(0,0,0,0.4)",
            padding: 6,
            zIndex: 50,
            fontFamily: "var(--font-sans)",
          }}
        >
          <div
            style={{
              padding: "10px 12px",
              borderBottom: "1px solid var(--border-1)",
              marginBottom: 4,
            }}
          >
            <div style={{ fontSize: 13, color: "var(--text-0)", lineHeight: 1.2 }}>
              {user?.user_metadata?.full_name ?? user?.email ?? "Signed in"}
            </div>
            {user?.email && (
              <div className="mono" style={{ fontSize: 11, color: "var(--text-3)", marginTop: 2 }}>
                {user.email}
              </div>
            )}
          </div>

          <MenuItem href="/dashboard/settings" onClick={() => setOpen(false)}>
            Settings
          </MenuItem>
          <MenuItem href="/dashboard/accounts" onClick={() => setOpen(false)}>
            Connected accounts
          </MenuItem>
          <MenuItem href="/dashboard/pricing" onClick={() => setOpen(false)}>
            Billing & plan
          </MenuItem>
          <MenuItem href="/dashboard/agent/memory" onClick={() => setOpen(false)}>
            Agent memory
          </MenuItem>

          <div style={{ borderTop: "1px solid var(--border-1)", margin: "4px 0" }} />

          <button
            onClick={signOut}
            style={{
              width: "100%",
              textAlign: "left",
              padding: "8px 12px",
              background: "transparent",
              border: "none",
              color: "var(--text-1)",
              fontSize: 13,
              cursor: "pointer",
              borderRadius: 8,
              fontFamily: "var(--font-sans)",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-2)")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function MenuItem({
  href,
  onClick,
  children,
}: {
  href: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      style={{
        display: "block",
        padding: "8px 12px",
        color: "var(--text-1)",
        fontSize: 13,
        textDecoration: "none",
        borderRadius: 8,
      }}
      onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-2)")}
      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
    >
      {children}
    </Link>
  );
}
