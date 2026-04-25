import JobrightNav from "./_components/nav";

export const metadata = {
  title: "Jobright — Rova",
};

export default function JobrightLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[var(--bg-0)] text-[var(--text-1)]">
      <JobrightNav />
      <div className="mx-auto max-w-7xl px-6 py-6">{children}</div>
    </div>
  );
}
