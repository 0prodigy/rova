/**
 * Legacy queue redirect.
 *
 * The posts-table queue was replaced by the unified approval_queue at
 * /dashboard/approvals (Blocker #5 from the 2026-04-24 audit). This route
 * is preserved only to bounce any stale links or bookmarks.
 */

import { redirect } from "next/navigation";

export default function QueuePage() {
  redirect("/dashboard/approvals");
}
