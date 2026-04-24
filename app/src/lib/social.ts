// T-P0: Zernio removed (ADR-021). publishPostViaZernio / fetchPostsViaZernio
// stubs retained with zero-backend comment per PRINCIPLES.md §3; automated
// platform posting ships in P5 (ADR-031 copy-content mode until then).
import * as bluesky from './bluesky';
import * as twitter from './twitter';
import type { BlueskySession } from './bluesky';

// --- Types ---

export type Platform = 'bluesky' | 'twitter' | 'instagram' | 'facebook';

export interface NormalizedPost {
  id: string;
  text: string;
  platform: Platform;
  createdAt: string;
  metrics: {
    likes: number;
    reposts: number;
    replies: number;
  };
}

// Credential shapes expected per platform
interface BlueskyCredentials {
  session: BlueskySession;
}

interface TwitterCredentials {
  accessToken: string;
  userId: string;
}

// --- Fetch posts ---

export async function fetchPosts(
  platform: Platform,
  credentials: BlueskyCredentials | TwitterCredentials,
  username: string,
  limit: number = 50,
): Promise<NormalizedPost[]> {
  switch (platform) {
    case 'bluesky': {
      const { session } = credentials as BlueskyCredentials;
      const posts = await bluesky.getAuthorFeed(session, username, limit);
      return posts.map((p) => ({
        id: p.uri,
        text: p.text,
        platform: 'bluesky' as const,
        createdAt: p.createdAt,
        metrics: {
          likes: p.likeCount,
          reposts: p.repostCount,
          replies: p.replyCount,
        },
      }));
    }

    case 'twitter': {
      const { accessToken, userId } = credentials as TwitterCredentials;
      const tweets = await twitter.getUserTimeline(accessToken, userId, limit);
      return tweets.map((t) => ({
        id: t.id,
        text: t.text,
        platform: 'twitter' as const,
        createdAt: t.created_at,
        metrics: {
          likes: t.public_metrics.like_count,
          reposts: t.public_metrics.retweet_count,
          replies: t.public_metrics.reply_count,
        },
      }));
    }

    default:
      throw new Error(`Unsupported platform: ${platform}`);
  }
}

// --- Publish post ---

export async function publishPost(
  platform: Platform,
  credentials: BlueskyCredentials | TwitterCredentials,
  content: string,
): Promise<{ platformPostId: string }> {
  switch (platform) {
    case 'bluesky': {
      const { session } = credentials as BlueskyCredentials;
      const result = await bluesky.createPost(session, content);
      return { platformPostId: result.uri };
    }

    case 'twitter': {
      const { accessToken } = credentials as TwitterCredentials;
      const result = await twitter.createTweet(accessToken, content);
      return { platformPostId: result.id };
    }

    default:
      throw new Error(`Unsupported platform: ${platform}`);
  }
}

// Platform publishing via automated adapter — Coming soon (P5).
// Copy-content mode (ADR-031) is the only active path at P0.
// These functions are intentionally absent; callers should use
// the /api/posts/[id]/publish endpoint which returns copy_confirmed_* IDs.
