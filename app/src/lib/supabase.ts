import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Server-side Supabase client with service role (for API routes only)
export function createServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !url.startsWith("http") || !key) {
    throw new Error("Missing Supabase environment variables");
  }
  return createClient(url, key, {
    auth: { persistSession: false },
  });
}

// For SSR client usage, use @/utils/supabase/server.ts
// For browser client usage, use @/utils/supabase/client.ts
