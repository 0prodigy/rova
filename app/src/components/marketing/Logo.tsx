// Logo — Rova wordmark. RSC-safe.
import * as React from "react";
import Link from "next/link";

export function Logo() {
  return (
    <Link href="/" className="inline-flex items-center gap-2">
      <span
        className="font-mono text-sm font-semibold tracking-widest uppercase"
        style={{ color: "var(--teal)" }}
      >
        ROVA
      </span>
    </Link>
  );
}
