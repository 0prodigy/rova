import CreatorNav from "@/components/creator/nav";

export const metadata = {
  title: "Creator — Rova",
};

export default function CreatorLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[var(--bg-0)] text-[var(--text-1)]">
      <CreatorNav />
      <div className="mx-auto max-w-7xl px-6 py-6">{children}</div>
    </div>
  );
}
