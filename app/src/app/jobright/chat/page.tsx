import ChatSidebar from "../_components/chat-sidebar";

export const metadata = { title: "Orion chat — Jobright" };

export default function ChatPage() {
  return (
    <main data-testid="chat-page" className="grid gap-4 md:grid-cols-[2fr_1fr]">
      <div className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-5 space-y-2">
        <h1 className="font-display text-3xl">Orion</h1>
        <p className="text-sm text-[var(--text-2)]">
          Ask anything: &ldquo;draft a cold reach to Priya at Stripe&rdquo;, &ldquo;find me 5
          matches above $250k remote&rdquo;, &ldquo;rewrite my last STAR for impact&rdquo;.
          Each request kicks off a goal in the background.
        </p>
        <ul className="text-xs text-[var(--text-3)] mt-3 list-disc list-inside">
          <li>Posts every message as a goal start (or directives update on an active run).</li>
          <li>Streams agent observations back into the chat window.</li>
          <li>Use this surface when you&apos;d rather talk than click.</li>
        </ul>
      </div>
      <ChatSidebar />
    </main>
  );
}
