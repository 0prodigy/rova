const LINKEDIN_AUTH_URL = 'https://www.linkedin.com/oauth/v2/authorization';
const LINKEDIN_TOKEN_URL = 'https://www.linkedin.com/oauth/v2/accessToken';
const LINKEDIN_API_URL = 'https://api.linkedin.com/v2';

const CLIENT_ID = process.env.LINKEDIN_CLIENT_ID!;
const CLIENT_SECRET = process.env.LINKEDIN_CLIENT_SECRET!;
const REDIRECT_URI = process.env.NEXT_PUBLIC_LINKEDIN_REDIRECT_URI!;

// --- Types ---

export interface LinkedInTokenResponse {
  access_token: string;
  expires_in: number;
  scope?: string;
}

export interface LinkedInProfile {
  sub: string;
  name: string;
  given_name?: string;
  family_name?: string;
  picture?: string;
  email?: string;
  email_verified?: boolean;
}

export interface LinkedInPost {
  id: string;
  commentary?: string;
  publishedAt: string;
  likeCount: number;
  commentCount: number;
  shareCount: number;
  impressionCount: number;
}

// --- OAuth ---

export function getAuthorizationUrl(state: string): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    state,
    scope: 'openid profile email w_member_social',
  });

  return `${LINKEDIN_AUTH_URL}?${params}`;
}

export async function exchangeCodeForToken(
  code: string,
): Promise<LinkedInTokenResponse> {
  const res = await fetch(LINKEDIN_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      redirect_uri: REDIRECT_URI,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`LinkedIn token exchange failed (${res.status}): ${body}`);
  }

  return res.json();
}

// --- Profile ---

export async function getProfile(
  accessToken: string,
): Promise<LinkedInProfile> {
  // Use OpenID Connect userinfo endpoint (works with openid scope)
  const res = await fetch('https://api.linkedin.com/v2/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`LinkedIn profile fetch failed (${res.status}): ${body}`);
  }

  return res.json();
}

// --- Posts ---

export async function getRecentPosts(
  accessToken: string,
  personUrn: string,
  count: number = 50,
): Promise<LinkedInPost[]> {
  // Fetch user's posts via the posts API
  const params = new URLSearchParams({
    author: personUrn,
    q: 'author',
    count: String(count),
    sortBy: 'LAST_MODIFIED',
  });

  const res = await fetch(`${LINKEDIN_API_URL}/posts?${params}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'X-Restli-Protocol-Version': '2.0.0',
      'LinkedIn-Version': '202401',
    },
  });

  if (!res.ok) {
    // Posts API may not be available with basic scopes — return empty
    console.warn(`[linkedin] Posts fetch failed (${res.status}), returning empty`);
    return [];
  }

  const data = await res.json();
  const elements = data.elements ?? [];

  return elements.map((el: Record<string, unknown>) => ({
    id: el.id as string,
    commentary: (el.commentary as string) ?? '',
    publishedAt: el.publishedAt
      ? new Date(el.publishedAt as number).toISOString()
      : new Date().toISOString(),
    likeCount: 0,
    commentCount: 0,
    shareCount: 0,
    impressionCount: 0,
  }));
}
