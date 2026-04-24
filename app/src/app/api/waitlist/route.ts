import { createServiceClient } from '@/lib/supabase';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { email } = body;

    if (!email || typeof email !== 'string') {
      return Response.json({ error: 'Email is required.' }, { status: 400 });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return Response.json({ error: 'Invalid email format.' }, { status: 400 });
    }

    const supabase = createServiceClient();

    const { error } = await supabase
      .from('waitlist')
      .insert({ email: email.toLowerCase().trim(), created_at: new Date().toISOString() });

    if (error) {
      if (error.code === '23505') {
        return Response.json({ error: 'This email is already on the waitlist.' }, { status: 409 });
      }
      return Response.json({ error: 'Failed to join waitlist.' }, { status: 500 });
    }

    return Response.json({ success: true });
  } catch {
    return Response.json({ error: 'Invalid request.' }, { status: 400 });
  }
}

export async function GET() {
  try {
    const supabase = createServiceClient();

    const { count, error } = await supabase
      .from('waitlist')
      .select('*', { count: 'exact', head: true });

    if (error) {
      return Response.json({ count: 0 });
    }

    return Response.json({ count: count ?? 0 });
  } catch {
    return Response.json({ count: 0 });
  }
}
