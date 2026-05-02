// Phase 0 Slice 0d — bare-minimum index of audits.
// Phase 2 Slice 2b — multi-tenant: reads via the SSR Supabase client; RLS
// (ext_seo_auditor.audits.user_id = auth.uid()) restricts the result to
// the signed-in user. Anonymous visitors are redirected to /login.
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { listAudits } from "@/lib/audits-db";

export const dynamic = "force-dynamic";

export default async function AuditsIndexPage() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const audits = await listAudits(supabase);
  return (
    <main className="max-w-4xl mx-auto p-6 text-sm">
      <h1 className="text-2xl font-semibold mb-4 text-foreground">Audits</h1>
      {audits.length === 0 ? (
        <p className="text-muted-foreground">No audits yet.</p>
      ) : (
        <ul className="space-y-2">
          {audits.map((a) => (
            <li key={a.id}>
              <Link href={`/audits/${a.id}`} className="text-primary hover:underline">
                {a.start_url}
              </Link>{" "}
              <span className="text-muted-foreground">
                · {a.status} · {a.started_at ?? "—"} · {a.max_pages} pages · {a.id}
              </span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
