/**
 * Orchestrator utility: validate a Zernio key, save it to the user's profile,
 * then sync Zernio-connected accounts into social_accounts.
 *
 *   node scripts/zernio-setup-and-sync.js <userId>
 */
const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');

fs.readFileSync('.env.local','utf8').split(/\r?\n/)
  .filter(l => l && !l.startsWith('#'))
  .forEach(l => { const [k, ...v] = l.split('='); if (k) process.env[k.trim()] = v.join('=').trim(); });

const USER_ID = process.argv[2] || '35020d31-0951-476c-8c63-9684922c6eee';
const PRIMARY_KEY = 'REDACTED_ZERNIO_PRIMARY_KEY';
const FALLBACK_KEY = 'REDACTED_ZERNIO_FALLBACK_KEY';
const ZERNIO_BASE = 'https://zernio.com/api/v1';

const supa = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

async function validate(key) {
  try {
    const r = await fetch(`${ZERNIO_BASE}/profiles`, { headers: { Authorization: `Bearer ${key}` } });
    if (r.ok) {
      const j = await r.json();
      return { ok: true, profiles: j };
    }
    return { ok: false, status: r.status, body: await r.text() };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

async function getAccounts(key) {
  const r = await fetch(`${ZERNIO_BASE}/accounts`, { headers: { Authorization: `Bearer ${key}` } });
  if (!r.ok) throw new Error(`GET /accounts ${r.status}: ${await r.text()}`);
  return r.json();
}

(async () => {
  console.log(`[1/4] user_id = ${USER_ID}`);

  console.log('[2/4] validating primary key...');
  let key = PRIMARY_KEY;
  let v = await validate(key);
  if (!v.ok) {
    console.log('  primary failed:', v.status || v.error);
    console.log('  trying fallback key...');
    key = FALLBACK_KEY;
    v = await validate(key);
    if (!v.ok) {
      console.error('  fallback failed:', v.status || v.error, v.body?.slice(0, 200));
      process.exit(1);
    }
  }
  console.log('  validated. profiles:', Array.isArray(v.profiles) ? v.profiles.length : JSON.stringify(v.profiles).slice(0, 200));

  console.log('[3/4] saving key to profiles.zernio_api_key...');
  const { error: upErr } = await supa.from('profiles').update({ zernio_api_key: key }).eq('id', USER_ID);
  if (upErr) { console.error('  update error:', upErr.message); process.exit(1); }
  console.log('  saved.');

  console.log('[4/4] fetching Zernio accounts + upserting into social_accounts...');
  const accounts = await getAccounts(key);
  const list = Array.isArray(accounts) ? accounts : (accounts.accounts || accounts.data || []);
  console.log('  zernio returned', list.length, 'accounts');
  list.forEach(a => console.log('   ', a.platform || a.type, a.username || a.handle || a.name, 'id='+(a.id || a._id || '').toString().slice(0, 12)));

  // Replace strategy: delete any legacy non-Zernio rows for this user,
  // then insert fresh Zernio-linked ones.
  const { data: existing } = await supa.from('social_accounts').select('id,platform,zernio_account_id').eq('user_id', USER_ID);
  console.log('  existing rows:', existing?.length ?? 0);
  if (existing?.length) {
    const { error: delErr } = await supa.from('social_accounts').delete().eq('user_id', USER_ID);
    if (delErr) { console.error('  delete error:', delErr.message); process.exit(1); }
    console.log('  cleared legacy rows');
  }

  let upsertOk = 0, upsertErr = 0;
  for (const a of list) {
    const platform = (a.platform || a.type || '').toLowerCase();
    if (!['linkedin','instagram','twitter','facebook','bluesky','tiktok','threads','x'].includes(platform)) {
      console.log('   skip unknown platform:', platform);
      continue;
    }
    const record = {
      user_id: USER_ID,
      platform: platform === 'x' ? 'twitter' : platform,
      platform_username: a.username || a.handle || a.name || 'unknown',
      zernio_account_id: (a.id || a._id || '').toString(),
      access_token: '',  // managed by Zernio
      connected_at: new Date().toISOString(),
    };
    const { error } = await supa.from('social_accounts').insert(record);
    if (error) { upsertErr++; console.log('   insert err:', platform, error.message); }
    else { upsertOk++; }
  }
  console.log('  upserted:', upsertOk, 'errors:', upsertErr);

  const { data: final } = await supa.from('social_accounts').select('platform,platform_username,zernio_account_id').eq('user_id', USER_ID);
  console.log('final social_accounts for user:');
  final?.forEach(r => console.log('  ', r.platform, '@'+r.platform_username, 'zernio='+(r.zernio_account_id||'null')));
})();
