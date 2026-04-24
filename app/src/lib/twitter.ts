const TWITTER_AUTH_URL = 'https://twitter.com/i/oauth2/authorize';
const TWITTER_TOKEN_URL = 'https://api.twitter.com/2/oauth2/token';
const TWITTER_API_BASE = 'https://api.twitter.com/2';

const CLIENT_ID = process.env.TWITTER_CLIENT_ID!;
const CLIENT_SECRET = process.env.TWITTER_CLIENT_SECRET!;
const REDIRECT_URI = process.env.NEXT_PUBLIC_TWITTER_REDIRECT_URI!;

// --- Types ---

export interface TwitterTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

export interface Tweet {
  id: string;
  text: string;
  created_at: string;
  public_metrics: {
    like_count: number;
    retweet_count: number;
    reply_count: number;
    impression_count: number;
  };
}

export interface TwitterUser {
  id: string;
  name: string;
  username: string;
}

// --- Helpers ---

async function twitterApiRequest<T>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Twitter API error (${res.status}) at ${url}: ${body}`);
  }

  return res.json() as Promise<T>;
}

function bearerHeader(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

// --- OAuth 2.0 flow ---

export function getAuthorizationUrl(
  state: string,
  codeChallenge: string,
): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    scope: 'tweet.read tweet.write users.read offline.access',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });

  return `${TWITTER_AUTH_URL}?${params}`;
}

export async function exchangeCodeForToken(
  code: string,
  codeVerifier: string,
): Promise<TwitterTokens> {
  // Token endpoint uses form-encoded body with Basic auth
  const basicAuth = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');

  const res = await fetch(TWITTER_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basicAuth}`,
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
      code_verifier: codeVerifier,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Twitter token exchange failed (${res.status}): ${body}`);
  }

  const data = await res.json();
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_in: data.expires_in,
  };
}

export async function refreshToken(
  currentRefreshToken: string,
): Promise<TwitterTokens> {
  const basicAuth = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');

  const res = await fetch(TWITTER_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${basicAuth}`,
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: currentRefreshToken,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Twitter token refresh failed (${res.status}): ${body}`);
  }

  const data = await res.json();
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_in: data.expires_in,
  };
}

// --- API calls ---

export async function getUserTimeline(
  accessToken: string,
  userId: string,
  maxResults: number = 10,
): Promise<Tweet[]> {
  const params = new URLSearchParams({
    max_results: String(maxResults),
    'tweet.fields': 'created_at,public_metrics',
  });

  const data = await twitterApiRequest<{
    data?: Tweet[];
  }>(`${TWITTER_API_BASE}/users/${userId}/tweets?${params}`, {
    headers: bearerHeader(accessToken),
  });

  return data.data ?? [];
}

export async function createTweet(
  accessToken: string,
  text: string,
): Promise<{ id: string }> {
  const data = await twitterApiRequest<{
    data: { id: string };
  }>(`${TWITTER_API_BASE}/tweets`, {
    method: 'POST',
    headers: bearerHeader(accessToken),
    body: JSON.stringify({ text }),
  });

  return { id: data.data.id };
}

export async function getMe(
  accessToken: string,
): Promise<TwitterUser> {
  const data = await twitterApiRequest<{
    data: TwitterUser;
  }>(`${TWITTER_API_BASE}/users/me`, {
    headers: bearerHeader(accessToken),
  });

  return data.data;
}

// --- Extended profile data ---

export interface TwitterProfileData {
  id: string;
  name: string;
  username: string;
  description: string;
  profile_image_url: string;
  public_metrics: {
    followers_count: number;
    following_count: number;
    tweet_count: number;
    listed_count: number;
  };
}

export async function fetchUserProfileData(
  accessToken: string,
  userId: string,
): Promise<TwitterProfileData> {
  const params = new URLSearchParams({
    'user.fields': 'public_metrics,description,profile_image_url',
  });

  const data = await twitterApiRequest<{
    data: TwitterProfileData;
  }>(`${TWITTER_API_BASE}/users/${userId}?${params}`, {
    headers: bearerHeader(accessToken),
  });

  return data.data;
}

export async function fetchRecentTweets(
  accessToken: string,
  userId: string,
  limit: number = 50,
): Promise<Tweet[]> {
  return getUserTimeline(accessToken, userId, limit);
}
