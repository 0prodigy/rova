"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

type Card = {
  card_id: string;
  title: string | null;
  body: string;
  destination_url: string | null;
  instructions: string | null;
  confirm_action: string | null;
  status: string;
  created_at: string;
};

export default function CardsPage() {
  const { id } = useParams<{ id: string }>();
  const [cards, setCards] = useState<Card[]>([]);
  const [pending, setPending] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  async function load() {
    const r = await fetch(`/api/goals/${id}/cards`);
    const j = await r.json();
    setCards(j.cards ?? []);
    setPending(j.pending_count ?? 0);
  }

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [id]);

  async function confirm(cardId: string, action: "i_did_it" | "skip" | "reject") {
    setBusy(cardId);
    try {
      await fetch(`/api/goals/${id}/cards/${cardId}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      await load();
    } finally {
      setBusy(null);
    }
  }

  function copy(card: Card) {
    navigator.clipboard.writeText(card.body).catch(() => {});
    setCopied(card.card_id);
    setTimeout(() => setCopied(null), 1500);
  }

  return (
    <main className="max-w-3xl mx-auto p-6 space-y-4">
      <h1 className="text-xl font-semibold">
        Action cards
        <span className="ml-2 text-sm text-gray-600">
          ({pending} pending of {cards.length})
        </span>
      </h1>
      {cards.length === 0 && (
        <p className="text-sm text-gray-500">No cards yet — agent is composing.</p>
      )}
      <ul className="space-y-3">
        {cards.map((c) => (
          <li key={c.card_id} className="border rounded p-4 space-y-2">
            <div className="flex items-start justify-between">
              <div>
                <div className="font-semibold text-sm">{c.title ?? "Card"}</div>
                {c.destination_url && (
                  <a className="text-xs underline text-blue-700"
                     href={c.destination_url} target="_blank" rel="noreferrer">
                    {c.destination_url}
                  </a>
                )}
              </div>
              <span className={`text-xs px-2 py-0.5 rounded ${
                c.status === "pending" ? "bg-amber-200 text-amber-900" :
                c.status === "approved" ? "bg-green-200 text-green-900" :
                "bg-gray-200 text-gray-700"
              }`}>{c.status}</span>
            </div>
            {c.instructions && (
              <p className="text-xs text-gray-700">{c.instructions}</p>
            )}
            <pre className="bg-gray-50 p-3 rounded text-xs whitespace-pre-wrap font-mono max-h-64 overflow-auto">
              {c.body}
            </pre>
            <div className="flex gap-2">
              <button onClick={() => copy(c)}
                className="text-xs px-3 py-1 border rounded">
                {copied === c.card_id ? "Copied!" : "Copy"}
              </button>
              {c.status === "pending" && (
                <>
                  <button onClick={() => confirm(c.card_id, "i_did_it")}
                    disabled={busy === c.card_id}
                    className="text-xs px-3 py-1 bg-green-600 text-white rounded disabled:opacity-50">
                    I did it
                  </button>
                  <button onClick={() => confirm(c.card_id, "skip")}
                    disabled={busy === c.card_id}
                    className="text-xs px-3 py-1 bg-gray-300 rounded disabled:opacity-50">
                    Skip
                  </button>
                  <button onClick={() => confirm(c.card_id, "reject")}
                    disabled={busy === c.card_id}
                    className="text-xs px-3 py-1 bg-red-600 text-white rounded disabled:opacity-50">
                    Reject
                  </button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
