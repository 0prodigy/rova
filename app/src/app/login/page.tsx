"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/utils/supabase/client";

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <LoginInner />
    </Suspense>
  );
}

type MagicLinkStatus = "idle" | "sending" | "sent" | "error";

function LoginInner() {
  const [loading, setLoading] = useState(false);
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [magicLinkStatus, setMagicLinkStatus] = useState<MagicLinkStatus>("idle");
  const [magicLinkMessage, setMagicLinkMessage] = useState<string>("");

  const searchParams = useSearchParams();
  const intent = searchParams.get("intent");
  const isSignup = intent === "signup";

  const heading = isSignup ? "Create your Rova account" : "Welcome back";
  const subheading = isSignup
    ? "Sign up in under a minute. Start your 7-day trial after setup."
    : "Sign in to your account to continue";

  // Derive the displayed error from search params + per-action overrides.
  // Avoids setState-in-effect (react-hooks/set-state-in-effect lint rule).
  const error =
    overrideError ??
    (searchParams.get("error") === "auth"
      ? "Authentication failed. Please try again."
      : null);
  const setError = setOverrideError;

  async function handleGoogleSignIn() {
    setLoading(true);
    setError(null);

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: window.location.origin + "/auth/callback",
        },
      });

      if (error) {
        setError(error.message);
        setLoading(false);
      }
    } catch {
      setError("Something went wrong. Please try again.");
      setLoading(false);
    }
  }

  async function handleMagicLink(e: React.FormEvent) {
    e.preventDefault();
    if (!email) return;

    setMagicLinkStatus("sending");
    setMagicLinkMessage("");
    setError(null);

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: {
          emailRedirectTo: window.location.origin + "/auth/callback",
          shouldCreateUser: true,
        },
      });

      if (error) {
        setMagicLinkStatus("error");
        setMagicLinkMessage(error.message);
        return;
      }

      setMagicLinkStatus("sent");
      setMagicLinkMessage(
        `Magic link sent to ${email}. Check your inbox and click the link to ${
          isSignup ? "finish signing up" : "sign in"
        }.`,
      );
    } catch {
      setMagicLinkStatus("error");
      setMagicLinkMessage("Something went wrong. Please try again.");
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="w-full max-w-md space-y-8 px-6 py-12">
        {/* Branding */}
        <div className="text-center">
          <Link href="/" className="inline-block">
            <h1 className="text-4xl font-bold tracking-tight">
              <span className="gradient-text">Rova</span>
            </h1>
          </Link>
          <p className="mt-3 text-muted-foreground">
            Personal product factory — agents that ship specialist work autonomously
          </p>
        </div>

        {/* Card */}
        <div className="glass rounded-[6px] p-8 space-y-6">
          <div className="text-center">
            <h2
              className="text-xl font-semibold text-foreground"
              data-testid="login-heading"
            >
              {heading}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{subheading}</p>
          </div>

          {/* Error */}
          {error && (
            <div className="rounded-[2px] bg-danger/10 border border-danger/20 px-4 py-3 text-sm text-danger">
              {error}
            </div>
          )}

          {/* Google Sign In — primary */}
          <button
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="flex w-full items-center justify-center gap-3 rounded-[2px] bg-primary px-4 py-3 text-sm font-medium text-primary-foreground transition-all hover:bg-accent disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {loading ? (
              <svg
                className="h-5 w-5 animate-spin"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                />
              </svg>
            ) : (
              <svg className="h-5 w-5" viewBox="0 0 24 24">
                <path
                  fill="currentColor"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
                />
                <path
                  fill="currentColor"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="currentColor"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="currentColor"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
            )}
            {loading
              ? "Redirecting..."
              : isSignup
                ? "Sign up with Google"
                : "Sign in with Google"}
          </button>

          {/* Divider */}
          <div className="flex items-center gap-3">
            <div className="flex-1 h-px bg-border" />
            <span className="text-[11px] uppercase tracking-widest text-muted-foreground">
              or use email
            </span>
            <div className="flex-1 h-px bg-border" />
          </div>

          {/* Magic link form */}
          {magicLinkStatus === "sent" ? (
            <div
              className="rounded-[2px] bg-success/10 border border-success/20 px-4 py-3 text-sm text-success"
              data-testid="magic-link-sent"
            >
              {magicLinkMessage}
            </div>
          ) : (
            <form
              onSubmit={handleMagicLink}
              className="space-y-3"
              data-testid="magic-link-form"
            >
              <input
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (magicLinkStatus === "error") {
                    setMagicLinkStatus("idle");
                    setMagicLinkMessage("");
                  }
                }}
                placeholder="you@example.com"
                required
                autoComplete="email"
                className="w-full rounded-[2px] bg-muted border border-border px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                data-testid="magic-link-email"
              />
              <button
                type="submit"
                disabled={magicLinkStatus === "sending" || !email}
                className="flex w-full items-center justify-center gap-2 rounded-[2px] bg-muted px-4 py-3 text-sm font-medium text-foreground border border-border transition-all hover:bg-accent/20 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {magicLinkStatus === "sending"
                  ? "Sending…"
                  : "Send magic link"}
              </button>
              {magicLinkStatus === "error" && (
                <p className="text-xs text-danger">{magicLinkMessage}</p>
              )}
            </form>
          )}

          {/* Intent-aware footer link */}
          <div className="text-center text-xs text-muted-foreground">
            {isSignup ? (
              <>
                Already have an account?{" "}
                <a href="/login" className="underline underline-offset-4">
                  Sign in
                </a>
              </>
            ) : (
              <>
                New to Rova?{" "}
                <a
                  href="/login?intent=signup"
                  className="underline underline-offset-4"
                >
                  Create an account
                </a>
              </>
            )}
          </div>
        </div>

        {/* Back to home */}
        <div className="text-center text-xs text-muted-foreground">
          <Link href="/" className="hover:text-foreground underline underline-offset-4">
            &larr; Back to home
          </Link>
        </div>

        {/* Legal footer */}
        <p className="text-center text-xs text-muted-foreground">
          By continuing, you agree to our{" "}
          <a
            href="/legal/terms"
            className="underline underline-offset-4 hover:text-foreground"
          >
            Terms of Service
          </a>{" "}
          and{" "}
          <a
            href="/legal/privacy"
            className="underline underline-offset-4 hover:text-foreground"
          >
            Privacy Policy
          </a>
          .
        </p>
      </div>
    </div>
  );
}
