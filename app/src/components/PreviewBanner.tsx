"use client";

export function PreviewBanner() {
  if (process.env.NEXT_PUBLIC_ROVA_DEV_PREVIEW !== "1") return null;
  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        zIndex: 9999,
        background: "rgba(244,162,58,0.12)",
        borderBottom: "1px solid rgba(244,162,58,0.3)",
        color: "#F4A23A",
        fontSize: 11,
        fontFamily: "var(--font-mono, monospace)",
        letterSpacing: "0.08em",
        textAlign: "center",
        padding: "5px 0",
        backdropFilter: "blur(8px)",
      }}
    >
      DEV PREVIEW — fake data; set NEXT_PUBLIC_ROVA_DEV_PREVIEW=0 before prod.
    </div>
  );
}
