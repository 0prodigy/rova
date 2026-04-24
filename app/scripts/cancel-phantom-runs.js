/**
 * Orchestrator utility: cancel stuck agent_runs with status=running|waiting_approval.
 * Run from app/ dir:  node scripts/cancel-phantom-runs.js
 */
const { createClient } = require('@supabase/supabase-js');
require('fs').readFileSync('.env.local','utf8').split(/\r?\n/).filter(l=>l && !l.startsWith('#')).forEach(l=>{const[k,...v]=l.split('=');if(k)process.env[k.trim()]=v.join('=').trim();});
const c = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
(async () => {
  const { data } = await c.from('agent_runs').select('id,status,goal_type,tick,started_at').in('status',['running','waiting_approval']);
  console.log('stuck runs:', data?.length ?? 0);
  data?.forEach(r => console.log('  ', r.id.slice(0,8), r.status, r.goal_type, 'tick='+r.tick));
  if (data?.length) {
    const { error } = await c.from('agent_runs').update({ status: 'cancelled', finished_at: new Date().toISOString() }).in('id', data.map(r=>r.id));
    console.log('cancelled:', data.length, 'err:', error?.message||'none');
  }
  const { data: goals } = await c.from('goals').select('id,goal_type,target_description,is_active,status').eq('is_active', true);
  console.log('active goals:', goals?.length ?? 0);
  goals?.forEach(g => console.log('  ', g.id.slice(0,8), g.goal_type, 'status='+g.status, '"'+(g.target_description||'').slice(0,60)+'"'));
})();
