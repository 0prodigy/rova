/**
 * Orchestrator utility: activate a goal for the test user via the same path the
 * wizard uses (POST /api/goals/activate) and tail the agent_runs state as it ticks.
 *
 *   node scripts/drive-goal.js <goalKey>
 *
 * goalKey ∈ { B, A, C }  — shortcuts for the three canonical v1 goals.
 */
const fs = require('fs');
const { createClient } = require('@supabase/supabase-js');

fs.readFileSync('.env.local','utf8').split(/\r?\n/)
  .filter(l => l && !l.startsWith('#'))
  .forEach(l => { const [k, ...v] = l.split('='); if (k) process.env[k.trim()] = v.join('=').trim(); });

const USER_ID = '35020d31-0951-476c-8c63-9684922c6eee';
const APP_BASE = 'http://localhost:3000';
const supa = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

const GOALS = {
  B: {
    goal_type: 'get_interviews',
    platforms: ['linkedin'],
    custom_title: 'Get 10 interview calls in 30 days',
    description: 'I want to get 10 interview call invites from senior engineering roles (Staff / Principal / Eng Manager) at Series B+ startups over the next 30 days. Build a short-list of hiring managers and recruiters, draft warm connection requests with tailored context, follow up with value-forward DMs, and track response rate.',
    target_value: 10,
    target_timeframe: '30 days',
    metric_name: 'interview_invites',
    quiz_answers: {
      audience: 'Staff / Principal engineers and engineering managers at Series B+ startups in the US & India',
      voice_tone: 'Direct, warm, low-ego. Never salesy.',
      cadence: '5 connection requests per day, 2 follow-up DMs per day',
      constraints: 'No public complaining about previous employers. Never fake familiarity. Always reference a concrete recent post of theirs.',
      success_criteria: 'Reply rate ≥ 15%, interview call rate ≥ 4% of sends',
      needs_visuals: 'none',
    },
  },
  A: {
    goal_type: 'grow_followers',
    platforms: ['instagram'],
    custom_title: 'Grow IG to 2K real followers in 60 days',
    description: 'Grow my Instagram @_prodigy0_ from current follower count to 2,000 genuinely engaged followers in 60 days. Niche: practical AI + indie-hacker commentary. Voice: playful, blunt, occasionally technical. Mix carousel posts, reels, and short image posts. No buying followers.',
    target_value: 2000,
    target_timeframe: '60 days',
    metric_name: 'followers',
    quiz_answers: {
      audience: 'Indie hackers, solo founders, and technical creators 25-40',
      voice_tone: 'Playful, blunt, occasionally technical. Uses light sarcasm. No corporate tone.',
      cadence: '4 posts per week: 2 carousels + 1 reel + 1 image',
      constraints: 'No sponsored content in v1. No overly long captions.',
      success_criteria: 'Avg engagement rate ≥ 6%. Follow-through on reels > 40%.',
      needs_visuals: 'mixed',  // hits T-W5-03b's auto-invoke path
    },
  },
  C: {
    goal_type: 'land_collabs',
    platforms: ['instagram'],
    custom_title: 'Land 5 brand collabs via IG DMs in 45 days',
    description: 'Pitch 5 brand collaborations via Instagram DMs in 45 days. Target: mid-size AI productivity tools (10k–500k followers) whose audience overlaps with my tech-curious indie-hacker niche. Warm up first (comment on 3 posts over a week before DMing). Draft collab DMs with a concrete angle: "here is a post I would make for you, here is the ask."',
    target_value: 5,
    target_timeframe: '45 days',
    metric_name: 'collab_deals',
    quiz_answers: {
      audience: 'Mid-size AI productivity brands (10k–500k IG followers) in the indie-tool space',
      voice_tone: 'Professional but personable. Lead with specifics, not flattery.',
      cadence: '3 warm-up engagements per brand before DM. 2 brand DMs per week.',
      constraints: 'No mass-templated DMs. Every pitch must reference one concrete recent post of theirs.',
      success_criteria: 'Reply rate ≥ 25%, deal-close rate ≥ 10% of replies.',
      needs_visuals: 'image',
    },
  },
};

async function activateGoal(spec) {
  const r = await fetch(`${APP_BASE}/api/goals/activate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-user-id': USER_ID,  // middleware + lib/auth both honor this in non-production
    },
    body: JSON.stringify({
      goal_type: spec.goal_type,
      platforms: spec.platforms,
      description: spec.description,
      custom_title: spec.custom_title,
      target_value: spec.target_value,
      target_timeframe: spec.target_timeframe,
      metric_name: spec.metric_name,
      params: { quiz_answers: spec.quiz_answers },
    }),
  });
  const body = await r.json().catch(() => null);
  return { status: r.status, body };
}

async function tail(runId, maxSeconds = 90) {
  const start = Date.now();
  let lastTick = -1;
  while (Date.now() - start < maxSeconds * 1000) {
    const { data: run } = await supa.from('agent_runs').select('status,tick,status_summary,total_cost_usd,error_message').eq('id', runId).single();
    if (!run) { console.log(`  [t+${Math.round((Date.now()-start)/1000)}s] run row missing`); break; }
    if (run.tick !== lastTick) {
      console.log(`  [t+${Math.round((Date.now()-start)/1000)}s] tick=${run.tick} status=${run.status} cost=$${(run.total_cost_usd||0).toFixed(4)}  ${run.status_summary || ''}`);
      lastTick = run.tick;
    }
    if (['complete','error','cancelled'].includes(run.status)) {
      if (run.error_message) console.log('  error:', run.error_message);
      break;
    }
    await new Promise(r => setTimeout(r, 3000));
  }
  const { data: obs } = await supa.from('agent_observations').select('tick,thought,action,outcome,cost_usd').eq('run_id', runId).order('tick');
  console.log(`  observations: ${obs?.length ?? 0}`);
  obs?.forEach(o => console.log(`    tick=${o.tick}  thought="${(o.thought||'').slice(0,80)}"  action.type=${o.action?.type || o.action?.action_type}`));
  const { data: approvals } = await supa.from('approval_queue').select('action_type,status,draft_content').eq('run_id', runId);
  console.log(`  approvals: ${approvals?.length ?? 0}`);
  approvals?.forEach(a => console.log(`    ${a.action_type}  status=${a.status}  content="${(a.draft_content||'').slice(0,60)}"`));
  const { data: questions } = await supa.from('agent_questions').select('question_text,status').eq('run_id', runId);
  console.log(`  HITL questions: ${questions?.length ?? 0}`);
  questions?.forEach(q => console.log(`    ${q.status}  "${q.question_text.slice(0,80)}"`));
  const { data: media } = await supa.from('media_assets').select('kind,status,prompt').eq('run_id', runId);
  console.log(`  media_assets: ${media?.length ?? 0}`);
  media?.forEach(m => console.log(`    ${m.kind}  ${m.status}  "${m.prompt.slice(0,60)}"`));
}

(async () => {
  const key = (process.argv[2] || 'B').toUpperCase();
  const spec = GOALS[key];
  if (!spec) { console.error('Unknown goal key. Use B, A, or C.'); process.exit(1); }
  console.log(`== Driving Goal ${key}: ${spec.custom_title} ==`);
  console.log('POST /api/goals/activate ...');
  const { status, body } = await activateGoal(spec);
  console.log('  status:', status, 'body:', JSON.stringify(body).slice(0, 300));
  const runId = body?.run_id;
  if (!runId) { console.error('no run_id returned, aborting tail'); process.exit(1); }
  console.log(`tailing run_id=${runId} for 90s ...`);
  await tail(runId, 90);
})();
