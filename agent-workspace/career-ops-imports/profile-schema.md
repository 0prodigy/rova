# Career Profile Schema — Distilled

Source: https://github.com/santifer/career-ops/blob/main/config/profile.example.yml (MIT).

Use as reference when extending `profiles` or creating sibling `career_profiles` table.

## Career-ops schema (YAML)

```yaml
candidate:
  name: ""
  email: ""
  phone: ""
  location: ""
  linkedin: ""
  github: ""
  portfolio: ""

target_roles:
  primary: []          # archetype ids
  secondary: []
  adjacent: []

narrative:
  headline: ""         # one-line professional summary
  exit_story: ""       # why leaving current role
  superpowers: []      # 3-5 differentiators
  proof_points:
    - title: ""
      url: ""
      hero_metric: ""  # e.g. "Saved $4M ARR"

compensation:
  target_min_usd: 0
  target_max_usd: 0
  currency: "USD"
  geographic_flexibility: ""

location:
  city: ""
  country: ""
  timezone: ""
  visa_status: ""      # citizen | h1b | green-card | blue-card | needs-sponsor
  onsite_available_days_per_week: 0
  travel_max_pct: 0

cv:
  output_format: "pdf"
  canva_design_id: ""  # optional
  default_lang: "en"
```

## Rova mapping (proposed for Fleet CAREER)

Option A — extend existing `profiles` table:
```sql
alter table profiles add column career_target jsonb default '{}'::jsonb;
alter table profiles add column career_narrative jsonb default '{}'::jsonb;
alter table profiles add column career_comp jsonb default '{}'::jsonb;
```

Option B (preferred for cleanliness) — new sibling `career_profiles` table:
```sql
create table career_profiles (
  id uuid pk default gen_random_uuid(),
  user_id uuid not null unique references profiles(id),
  candidate jsonb not null default '{}'::jsonb,
  target_roles jsonb not null default '{"primary":[], "secondary":[], "adjacent":[]}'::jsonb,
  narrative jsonb not null default '{}'::jsonb,
  compensation jsonb not null default '{}'::jsonb,
  location jsonb not null default '{}'::jsonb,
  cv_prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz default now()
);
```

`/jobright/onboarding` writes here on completion. Agent recall pulls from this in every goal run.

## Equivalent for /creator

Fleet CREATOR's `brand_voice_profiles` is the parallel concept — same shape, different schema (archetype, niches, voice_attributes, audience_archetype, posting_cadence, goals).
