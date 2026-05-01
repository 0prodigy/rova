// Phase 0 Slice 0d — bare-minimum index of audits.
// Server component, async, direct Postgres via src/lib/audits-db.
// No design system, no auth — single-tenant localhost only.
import Link from "next/link";
import { listAudits } from "@/lib/audits-db";

export const dynamic = "force-dynamic";

export default async function AuditsIndexPage() {
  const audits = await listAudits();
  return (
    <main className="max-w-4xl mx-auto p-6 text-sm">
      <h1 className="text-2xl font-semibold mb-4">Audits</h1>
      {audits.length === 0 ? (
        <p className="text-gray-500">No audits yet.</p>
      ) : (
        <ul className="space-y-2">
          {audits.map((a) => (
            <li key={a.id}>
              <Link href={`/audits/${a.id}`} className="text-blue-700 underline">
                {a.start_url}
              </Link>{" "}
              <span className="text-gray-500">
                · {a.status} · {a.started_at ?? "—"} · {a.max_pages} pages · {a.id}
              </span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
