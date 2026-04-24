const BSKY_BASE = 'https://bsky.social/xrpc/';

// --- Types ---

export interface BlueskySession {
  did: string;
  handle: string;
  accessJwt: string;
  refreshJwt: string;
}

export interface BlueskyPost {
  uri: string;
  cid: string;
  text: string;
  createdAt: string;
  likeCount: number;
  repostCount: number;
  replyCount: number;
}

// --- Helpers ---

async function bskyRequest<T>(
  endpoint: string,
  options: RequestInit = {},
): Promise<T> {
  const url = endpoint.startsWith('http') ? endpoint : `${BSKY_BASE}${endpoint}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Bluesky API error (${res.status}) at ${endpoint}: ${body}`);
  }

  return res.json() as Promise<T>;
}

function authHeader(jwt: string): Record<string, string> {
  return { Authorization: `Bearer ${jwt}` };
}

// --- Session management ---

export async function createSession(
  handle: string,
  appPassword: string,
): Promise<BlueskySession> {
  const data = await bskyRequest<{
    did: string;
    handle: string;
    accessJwt: string;
    refreshJwt: string;
  }>('com.atproto.server.createSession', {
    method: 'POST',
    body: JSON.stringify({ identifier: handle, password: appPassword }),
  });

  return {
    did: data.did,
    handle: data.handle,
    accessJwt: data.accessJwt,
    refreshJwt: data.refreshJwt,
  };
}

export async function refreshSession(
  refreshJwt: string,
): Promise<BlueskySession> {
  const data = await bskyRequest<{
    did: string;
    handle: string;
    accessJwt: string;
    refreshJwt: string;
  }>('com.atproto.server.refreshSession', {
    method: 'POST',
    headers: authHeader(refreshJwt),
  });

  return {
    did: data.did,
    handle: data.handle,
    accessJwt: data.accessJwt,
    refreshJwt: data.refreshJwt,
  };
}

// --- Reading posts ---

export async function getAuthorFeed(
  session: BlueskySession,
  actor: string,
  limit: number = 50,
): Promise<BlueskyPost[]> {
  const params = new URLSearchParams({ actor, limit: String(limit) });

  const data = await bskyRequest<{
    feed: Array<{
      post: {
        uri: string;
        cid: string;
        record: { text: string; createdAt: string };
        likeCount?: number;
        repostCount?: number;
        replyCount?: number;
      };
    }>;
  }>(`app.bsky.feed.getAuthorFeed?${params}`, {
    method: 'GET',
    headers: authHeader(session.accessJwt),
  });

  return data.feed.map(({ post }) => ({
    uri: post.uri,
    cid: post.cid,
    text: post.record.text,
    createdAt: post.record.createdAt,
    likeCount: post.likeCount ?? 0,
    repostCount: post.repostCount ?? 0,
    replyCount: post.replyCount ?? 0,
  }));
}

// --- Profile ---

export interface BlueskyProfile {
  did: string;
  handle: string;
  displayName: string;
  description: string;
  avatar: string;
  followersCount: number;
  followsCount: number;
  postsCount: number;
}

export async function fetchUserProfile(
  handle: string,
  appPassword: string,
): Promise<BlueskyProfile> {
  const session = await createSession(handle, appPassword);
  const params = new URLSearchParams({ actor: handle });

  const data = await bskyRequest<{
    did: string;
    handle: string;
    displayName?: string;
    description?: string;
    avatar?: string;
    followersCount?: number;
    followsCount?: number;
    postsCount?: number;
  }>(`app.bsky.actor.getProfile?${params}`, {
    method: 'GET',
    headers: authHeader(session.accessJwt),
  });

  return {
    did: data.did,
    handle: data.handle,
    displayName: data.displayName ?? '',
    description: data.description ?? '',
    avatar: data.avatar ?? '',
    followersCount: data.followersCount ?? 0,
    followsCount: data.followsCount ?? 0,
    postsCount: data.postsCount ?? 0,
  };
}

// --- Fetch recent posts with credentials ---

export async function fetchRecentPosts(
  handle: string,
  appPassword: string,
  limit: number = 50,
): Promise<BlueskyPost[]> {
  const session = await createSession(handle, appPassword);
  return getAuthorFeed(session, handle, limit);
}

// --- Credential verification ---

export async function verifyCredentials(
  handle: string,
  appPassword: string,
): Promise<{ valid: boolean; did?: string; error?: string }> {
  try {
    const session = await createSession(handle, appPassword);
    return { valid: true, did: session.did };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid credentials';
    return { valid: false, error: message };
  }
}

// --- Publishing ---

export async function createPost(
  session: BlueskySession,
  text: string,
): Promise<{ uri: string; cid: string }> {
  const data = await bskyRequest<{ uri: string; cid: string }>(
    'com.atproto.repo.createRecord',
    {
      method: 'POST',
      headers: authHeader(session.accessJwt),
      body: JSON.stringify({
        repo: session.did,
        collection: 'app.bsky.feed.post',
        record: {
          $type: 'app.bsky.feed.post',
          text,
          createdAt: new Date().toISOString(),
        },
      }),
    },
  );

  return { uri: data.uri, cid: data.cid };
}
