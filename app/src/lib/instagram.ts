const FACEBOOK_AUTH_URL = 'https://www.facebook.com/v21.0/dialog/oauth';
const FACEBOOK_GRAPH_URL = 'https://graph.facebook.com/v21.0';

const APP_ID = process.env.FACEBOOK_APP_ID!;
const APP_SECRET = process.env.FACEBOOK_APP_SECRET!;
const REDIRECT_URI = process.env.NEXT_PUBLIC_INSTAGRAM_REDIRECT_URI!;

// --- Types ---

export interface InstagramAccount {
  id: string;
  username: string;
  name?: string;
  biography?: string;
  followers_count: number;
  follows_count: number;
  media_count: number;
  profile_picture_url?: string;
}

export interface InstagramMedia {
  id: string;
  caption?: string;
  timestamp: string;
  like_count: number;
  comments_count: number;
  media_type: 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM';
  permalink: string;
}

export interface FacebookPage {
  id: string;
  name: string;
  access_token: string;
  instagram_business_account?: { id: string };
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in?: number;
}

// --- Helpers ---

async function graphApiRequest<T>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const res = await fetch(url, options);

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Instagram/Facebook API error (${res.status}) at ${url}: ${body}`);
  }

  return res.json() as Promise<T>;
}

// --- OAuth flow ---

export function getAuthorizationUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: APP_ID,
    redirect_uri: REDIRECT_URI,
    state,
    scope: 'instagram_basic,instagram_manage_insights,pages_show_list',
    response_type: 'code',
  });

  return `${FACEBOOK_AUTH_URL}?${params}`;
}

export async function exchangeCodeForToken(code: string): Promise<TokenResponse> {
  const params = new URLSearchParams({
    client_id: APP_ID,
    client_secret: APP_SECRET,
    redirect_uri: REDIRECT_URI,
    code,
  });

  const shortLived = await graphApiRequest<TokenResponse>(
    `${FACEBOOK_GRAPH_URL}/oauth/access_token?${params}`,
  );

  // Exchange short-lived token for long-lived token (60 days)
  return exchangeForLongLivedToken(shortLived.access_token);
}

export async function exchangeForLongLivedToken(
  shortToken: string,
): Promise<TokenResponse> {
  const params = new URLSearchParams({
    grant_type: 'fb_exchange_token',
    client_id: APP_ID,
    client_secret: APP_SECRET,
    fb_exchange_token: shortToken,
  });

  return graphApiRequest<TokenResponse>(
    `${FACEBOOK_GRAPH_URL}/oauth/access_token?${params}`,
  );
}

// --- Instagram account discovery ---

export async function getInstagramAccounts(
  accessToken: string,
): Promise<{ page: FacebookPage; igAccountId: string }[]> {
  // Get all Facebook pages the user manages
  const pagesData = await graphApiRequest<{
    data: FacebookPage[];
  }>(`${FACEBOOK_GRAPH_URL}/me/accounts?fields=id,name,access_token,instagram_business_account&access_token=${accessToken}`);

  const results: { page: FacebookPage; igAccountId: string }[] = [];

  for (const page of pagesData.data ?? []) {
    if (page.instagram_business_account?.id) {
      results.push({
        page,
        igAccountId: page.instagram_business_account.id,
      });
    }
  }

  return results;
}

// --- Profile & Media ---

export async function getInstagramProfile(
  accessToken: string,
  igUserId: string,
): Promise<InstagramAccount> {
  const fields = 'id,username,name,biography,followers_count,follows_count,media_count,profile_picture_url';
  return graphApiRequest<InstagramAccount>(
    `${FACEBOOK_GRAPH_URL}/${igUserId}?fields=${fields}&access_token=${accessToken}`,
  );
}

export async function getRecentMedia(
  accessToken: string,
  igUserId: string,
  limit: number = 50,
): Promise<InstagramMedia[]> {
  const fields = 'id,caption,timestamp,like_count,comments_count,media_type,permalink';
  const data = await graphApiRequest<{
    data: InstagramMedia[];
  }>(`${FACEBOOK_GRAPH_URL}/${igUserId}/media?fields=${fields}&limit=${limit}&access_token=${accessToken}`);

  return data.data ?? [];
}
