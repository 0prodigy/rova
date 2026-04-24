import { createServiceClient } from '@/lib/supabase';
import * as bluesky from './bluesky';
import * as twitter from './twitter';
import * as instagram from './instagram';
import * as facebook from './facebook';
import * as linkedin from './linkedin';
import { generatePersona, type PersonaData } from './ai';

// --- Types ---

export interface PostingPatterns {
  avgPostsPerDay: number;
  mostActiveHours: number[];
  mostActiveDays: string[];
}

export interface EngagementMetrics {
  avgLikes: number;
  avgReposts: number;
  avgReplies: number;
  engagementRate: number;
  totalPosts: number;
  topPost: { text: string; likes: number; reposts: number } | null;
}

export interface InsightsData {
  profile: {
    followersCount: number;
    followsCount: number;
    postsCount: number;
    description: string;
  } | null;
  postingPatterns: PostingPatterns;
  engagement: EngagementMetrics;
  recentPosts: Array<{
    text: string;
    createdAt: string;
    likes: number;
    reposts: number;
    replies: number;
  }>;
  fetchedAt: string;
}

// --- Generic post shape used by analysis helpers ---

interface AnalyzablePost {
  text: string;
  createdAt: string;
  likeCount: number;
  repostCount: number;
  replyCount: number;
}

/** Convert Twitter tweets to the common AnalyzablePost shape. */
function tweetsToAnalyzable(tweets: twitter.Tweet[]): AnalyzablePost[] {
  return tweets.map((t) => ({
    text: t.text,
    createdAt: t.created_at,
    likeCount: t.public_metrics.like_count,
    repostCount: t.public_metrics.retweet_count,
    replyCount: t.public_metrics.reply_count,
  }));
}

// --- Helpers ---

function analyzePostingPatterns(
  posts: AnalyzablePost[],
): PostingPatterns {
  if (posts.length === 0) {
    return { avgPostsPerDay: 0, mostActiveHours: [], mostActiveDays: [] };
  }

  const hourCounts: Record<number, number> = {};
  const dayCounts: Record<string, number> = {};
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  for (const post of posts) {
    const date = new Date(post.createdAt);
    const hour = date.getUTCHours();
    const day = dayNames[date.getUTCDay()];

    hourCounts[hour] = (hourCounts[hour] ?? 0) + 1;
    dayCounts[day] = (dayCounts[day] ?? 0) + 1;
  }

  const dates = posts.map((p) => new Date(p.createdAt).getTime());
  const oldest = Math.min(...dates);
  const newest = Math.max(...dates);
  const daySpan = Math.max(1, (newest - oldest) / (1000 * 60 * 60 * 24));
  const avgPostsPerDay = Math.round((posts.length / daySpan) * 100) / 100;

  const mostActiveHours = Object.entries(hourCounts)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 3)
    .map(([h]) => Number(h));

  const mostActiveDays = Object.entries(dayCounts)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 3)
    .map(([d]) => d);

  return { avgPostsPerDay, mostActiveHours, mostActiveDays };
}

function calculateEngagement(
  posts: AnalyzablePost[],
): EngagementMetrics {
  if (posts.length === 0) {
    return {
      avgLikes: 0,
      avgReposts: 0,
      avgReplies: 0,
      engagementRate: 0,
      totalPosts: 0,
      topPost: null,
    };
  }

  const totalLikes = posts.reduce((sum, p) => sum + p.likeCount, 0);
  const totalReposts = posts.reduce((sum, p) => sum + p.repostCount, 0);
  const totalReplies = posts.reduce((sum, p) => sum + p.replyCount, 0);
  const totalEngagement = totalLikes + totalReposts + totalReplies;

  const topPost = posts.reduce((best, p) => {
    const score = p.likeCount + p.repostCount;
    const bestScore = best.likeCount + best.repostCount;
    return score > bestScore ? p : best;
  }, posts[0]);

  return {
    avgLikes: Math.round((totalLikes / posts.length) * 100) / 100,
    avgReposts: Math.round((totalReposts / posts.length) * 100) / 100,
    avgReplies: Math.round((totalReplies / posts.length) * 100) / 100,
    engagementRate:
      posts.length > 0
        ? Math.round((totalEngagement / posts.length) * 100) / 100
        : 0,
    totalPosts: posts.length,
    topPost: {
      text: topPost.text,
      likes: topPost.likeCount,
      reposts: topPost.repostCount,
    },
  };
}

// --- Persona generation from posts ---

export async function generatePersonaFromPosts(
  posts: AnalyzablePost[],
  platform: string,
): Promise<PersonaData> {
  const formattedPosts = posts.map((p) => ({
    text: p.text,
    likes: p.likeCount,
    reposts: p.repostCount,
  }));

  return generatePersona(formattedPosts, platform);
}

// --- Main insights builder ---
// credential1 = access_token column, credential2 = platform_username column
// Platform usage:
//   bluesky: credential1=appPassword (stored as access_token), credential2=handle (platform_username)
//   twitter: credential1=accessToken, credential2=(unused)
//   instagram: credential1=accessToken, credential2=(unused)
//   facebook: credential1=accessToken, credential2=(unused)

export async function buildUserInsights(
  accountId: string,
  userId: string,
  platform: string,
  credential1: string,
  credential2: string,
): Promise<void> {
  const supabase = createServiceClient();

  try {
    // Mark as fetching
    await supabase
      .from('social_accounts')
      .update({ insights_status: 'fetching' })
      .eq('id', accountId);

    let analyzablePosts: AnalyzablePost[] = [];
    let profileData: InsightsData['profile'] = null;

    if (platform === 'bluesky') {
      const appPassword = credential1;  // access_token column stores appPassword for Bluesky
      const handle = credential2;       // platform_username column stores the handle

      const [profile, recentPosts] = await Promise.all([
        bluesky.fetchUserProfile(handle, appPassword),
        bluesky.fetchRecentPosts(handle, appPassword, 50),
      ]);

      profileData = {
        followersCount: profile.followersCount,
        followsCount: profile.followsCount,
        postsCount: profile.postsCount,
        description: profile.description,
      };

      analyzablePosts = recentPosts;
    } else if (platform === 'twitter') {
      const accessToken = credential1;
      const me = await twitter.getMe(accessToken);

      const [twitterProfile, tweets] = await Promise.all([
        twitter.fetchUserProfileData(accessToken, me.id),
        twitter.fetchRecentTweets(accessToken, me.id, 50),
      ]);

      profileData = {
        followersCount: twitterProfile.public_metrics.followers_count,
        followsCount: twitterProfile.public_metrics.following_count,
        postsCount: twitterProfile.public_metrics.tweet_count,
        description: twitterProfile.description ?? '',
      };

      analyzablePosts = tweetsToAnalyzable(tweets);
    } else if (platform === 'instagram') {
      const accessToken = credential1;

      // Discover Instagram Business account via Facebook pages
      let igUserId = '';
      try {
        const accounts = await instagram.getInstagramAccounts(accessToken);
        if (accounts.length > 0) {
          igUserId = accounts[0].igAccountId;
        }
      } catch {
        // If discovery fails, we'll save minimal profile
      }

      if (igUserId) {
        const [igProfile, media] = await Promise.all([
          instagram.getInstagramProfile(accessToken, igUserId),
          instagram.getRecentMedia(accessToken, igUserId, 50),
        ]);

        profileData = {
          followersCount: igProfile.followers_count,
          followsCount: igProfile.follows_count,
          postsCount: igProfile.media_count,
          description: igProfile.biography ?? '',
        };

        analyzablePosts = media.map((m) => ({
          text: m.caption ?? '',
          createdAt: m.timestamp,
          likeCount: m.like_count,
          repostCount: 0,
          replyCount: m.comments_count,
        }));
      } else {
        // No IG business account — fall back to Facebook Page posts for analysis
        try {
          const fbProfile = await facebook.getFacebookProfile(accessToken);
          const pages = await facebook.getFacebookPages(accessToken);

          profileData = {
            followersCount: pages.reduce((sum, p) => sum + (p.fan_count ?? 0), 0),
            followsCount: 0,
            postsCount: 0,
            description: fbProfile.name + ' (personal Instagram — using Facebook data)',
          };

          for (const page of pages) {
            try {
              const posts = await facebook.getPagePosts(page.access_token, page.id, 25);
              for (const post of posts) {
                analyzablePosts.push({
                  text: post.message ?? '',
                  createdAt: post.created_time,
                  likeCount: post.likes?.summary?.total_count ?? 0,
                  repostCount: post.shares?.count ?? 0,
                  replyCount: post.comments?.summary?.total_count ?? 0,
                });
              }
            } catch (pageErr) {
              console.error(`[insights] Failed to fetch page posts for IG fallback:`, pageErr);
            }
          }
          profileData.postsCount = analyzablePosts.length;
        } catch {
          profileData = {
            followersCount: 0,
            followsCount: 0,
            postsCount: 0,
            description: 'Instagram account connected (personal account)',
          };
        }
      }
    } else if (platform === 'facebook') {
      const accessToken = credential1;

      const fbProfile = await facebook.getFacebookProfile(accessToken);
      const pages = await facebook.getFacebookPages(accessToken);

      profileData = {
        followersCount: pages.reduce((sum, p) => sum + (p.fan_count ?? 0), 0),
        followsCount: 0,
        postsCount: 0,
        description: fbProfile.name,
      };

      const allPagePosts: AnalyzablePost[] = [];
      for (const page of pages) {
        try {
          const posts = await facebook.getPagePosts(page.access_token, page.id, 25);
          for (const post of posts) {
            allPagePosts.push({
              text: post.message ?? '',
              createdAt: post.created_time,
              likeCount: post.likes?.summary?.total_count ?? 0,
              repostCount: post.shares?.count ?? 0,
              replyCount: post.comments?.summary?.total_count ?? 0,
            });
          }
        } catch (pageErr) {
          console.error(`[insights] Failed to fetch posts for page ${page.id}:`, pageErr);
        }
      }

      profileData.postsCount = allPagePosts.length;
      analyzablePosts = allPagePosts;
    } else if (platform === 'linkedin') {
      const accessToken = credential1;
      const personSub = credential2; // LinkedIn sub from userinfo

      try {
        const profile = await linkedin.getProfile(accessToken);
        profileData = {
          followersCount: 0,
          followsCount: 0,
          postsCount: 0,
          description: profile.name ?? 'LinkedIn User',
        };

        // Try to fetch posts (may fail with basic scopes)
        const personUrn = `urn:li:person:${personSub}`;
        const posts = await linkedin.getRecentPosts(accessToken, personUrn, 50);

        analyzablePosts = posts.map((p) => ({
          text: p.commentary ?? '',
          createdAt: p.publishedAt,
          likeCount: p.likeCount,
          repostCount: p.shareCount,
          replyCount: p.commentCount,
        }));
        profileData.postsCount = analyzablePosts.length;
      } catch (liErr) {
        console.error('[insights] LinkedIn profile/posts fetch failed:', liErr);
        profileData = {
          followersCount: 0,
          followsCount: 0,
          postsCount: 0,
          description: 'LinkedIn account connected',
        };
      }
    }

    // Analyze patterns and engagement
    const postingPatterns = analyzePostingPatterns(analyzablePosts);
    const engagement = calculateEngagement(analyzablePosts);

    const insightsData: InsightsData = {
      profile: profileData,
      postingPatterns,
      engagement,
      recentPosts: analyzablePosts.map((p) => ({
        text: p.text,
        createdAt: p.createdAt,
        likes: p.likeCount,
        reposts: p.repostCount,
        replies: p.replyCount,
      })),
      fetchedAt: new Date().toISOString(),
    };

    // Save insights
    await supabase
      .from('social_accounts')
      .update({
        insights_data: insightsData,
        insights_fetched_at: new Date().toISOString(),
        insights_status: 'complete',
      })
      .eq('id', accountId);

    // Generate persona if we have posts
    if (analyzablePosts.length > 0) {
      try {
        const persona = await generatePersonaFromPosts(analyzablePosts, platform);

        await supabase.from('personas').upsert(
          {
            user_id: userId,
            platform,
            persona_data: persona,
            posts_analyzed: analyzablePosts.length,
            generated_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,platform' },
        );
      } catch (personaErr) {
        console.error('[insights] Persona generation failed:', personaErr);
      }
    }
  } catch (err) {
    console.error('[insights] Failed to build insights:', err);
    await supabase
      .from('social_accounts')
      .update({ insights_status: 'error' })
      .eq('id', accountId);
  }
}
