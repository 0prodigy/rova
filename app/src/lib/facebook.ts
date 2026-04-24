const FACEBOOK_AUTH_URL = 'https://www.facebook.com/v21.0/dialog/oauth';
const FACEBOOK_GRAPH_URL = 'https://graph.facebook.com/v21.0';

const APP_ID = process.env.FACEBOOK_APP_ID!;
const APP_SECRET = process.env.FACEBOOK_APP_SECRET!;
const REDIRECT_URI = process.env.NEXT_PUBLIC_FACEBOOK_REDIRECT_URI!;

// --- Types ---

export interface FacebookTokenResponse {
  access_token: string;
  token_type: string;
  expires_in?: number;
}

export interface FacebookProfile {
  id: string;
  name: string;
  email?: string;
  picture?: {
    data: {
      url: string;
      is_silhouette: boolean;
    };
  };
}

export interface FacebookPage {
  id: string;
  name: string;
  access_token: string;
  category?: string;
  fan_count?: number;
}

export interface FacebookPagePost {
  id: string;
  message?: string;
  created_time: string;
  shares?: { count: number };
  likes?: { summary: { total_count: number } };
  comments?: { summary: { total_count: number } };
}

// --- Helpers ---

async function graphApiRequest<T>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const res = await fetch(url, options);

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Facebook API error (${res.status}) at ${url}: ${body}`);
  }

  return res.json() as Promise<T>;
}

// --- OAuth flow ---

export function getAuthorizationUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: APP_ID,
    redirect_uri: REDIRECT_URI,
    state,
    scope: 'email,public_profile,pages_show_list',
    response_type: 'code',
  });

  return `${FACEBOOK_AUTH_URL}?${params}`;
}

export async function exchangeCodeForToken(
  code: string,
): Promise<FacebookTokenResponse> {
  const params = new URLSearchParams({
    client_id: APP_ID,
    client_secret: APP_SECRET,
    redirect_uri: REDIRECT_URI,
    code,
  });

  return graphApiRequest<FacebookTokenResponse>(
    `${FACEBOOK_GRAPH_URL}/oauth/access_token?${params}`,
  );
}

export async function exchangeForLongLivedToken(
  shortToken: string,
): Promise<FacebookTokenResponse> {
  const params = new URLSearchParams({
    grant_type: 'fb_exchange_token',
    client_id: APP_ID,
    client_secret: APP_SECRET,
    fb_exchange_token: shortToken,
  });

  return graphApiRequest<FacebookTokenResponse>(
    `${FACEBOOK_GRAPH_URL}/oauth/access_token?${params}`,
  );
}

// --- Profile & Pages ---

export async function getFacebookProfile(
  accessToken: string,
): Promise<FacebookProfile> {
  return graphApiRequest<FacebookProfile>(
    `${FACEBOOK_GRAPH_URL}/me?fields=id,name,email,picture&access_token=${accessToken}`,
  );
}

export async function getFacebookPages(
  accessToken: string,
): Promise<FacebookPage[]> {
  const data = await graphApiRequest<{
    data: FacebookPage[];
  }>(`${FACEBOOK_GRAPH_URL}/me/accounts?fields=id,name,access_token,category,fan_count&access_token=${accessToken}`);

  return data.data ?? [];
}

export async function getPagePosts(
  pageAccessToken: string,
  pageId: string,
  limit: number = 25,
): Promise<FacebookPagePost[]> {
  const data = await graphApiRequest<{
    data: FacebookPagePost[];
  }>(
    `${FACEBOOK_GRAPH_URL}/${pageId}/posts?fields=id,message,created_time,shares,likes.summary(true),comments.summary(true)&limit=${limit}&access_token=${pageAccessToken}`,
  );

  return data.data ?? [];
}
