import PostComposer from "@/components/creator/post-composer";

export default function CreatorComposerPage() {
  return (
    <main className="space-y-6">
      <header>
        <h1 className="font-display text-3xl">Composer</h1>
        <p className="text-sm text-[var(--text-2)] mt-1">
          Draft once, preview natively per platform, score, and schedule.
        </p>
      </header>
      <PostComposer />
    </main>
  );
}
