"use client";

import { useRouter } from "next/navigation";
import BrandVoiceForm from "@/components/creator/brand-voice-form";

export default function CreatorOnboarding() {
  const router = useRouter();
  return (
    <main className="mx-auto max-w-2xl space-y-6" data-testid="creator-onboarding">
      <header>
        <h1 className="font-display text-3xl">Set up your brand voice</h1>
        <p className="text-sm text-[var(--text-2)] mt-1">
          Four quick steps. We use these to draft on-brand posts and keep you
          off the kinds of phrases you don&apos;t want associated with your work.
        </p>
      </header>
      <BrandVoiceForm onComplete={() => router.push("/creator/composer")} />
    </main>
  );
}
