-- =============================================================================
-- Migration 036 — companies + curated portal seed (FLEET CAREER)
-- Wave: P1.5
-- Depends on: 001_baseline_schema.sql (profiles)
-- =============================================================================
-- Adds the `companies` registry plus a curated seed list of 45+ employers used
-- by the new portal-scan adapter (rova_agent.tools.registry.portals_scan).
--
-- Source-of-truth for the seed: santifer/career-ops `templates/portals.example.yml`
--   https://github.com/santifer/career-ops/blob/main/templates/portals.example.yml
--   (MIT — fetched 2026-04-30, sha 4c931ea2e3a2b4762b5e866b48b0530d03c5a966)
--
-- For every row the greenhouse_token / lever_slug / workday_tenant is taken
-- VERBATIM from career-ops' careers_url. When the portal is Ashby / Workable /
-- bespoke we leave the relevant ATS column null and just record career_url.
-- =============================================================================

-- ── Table: companies ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.companies (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name              text NOT NULL UNIQUE,
  archetype         text,                 -- 'ai-lab' | 'voice-ai' | 'fintech' | etc.
  greenhouse_token  text,                 -- e.g. 'anthropic'
  lever_slug        text,                 -- e.g. 'mistral'
  workday_tenant    text,
  career_url        text,
  notes             text,
  enabled           boolean NOT NULL DEFAULT true,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_companies_archetype  ON public.companies(archetype);
CREATE INDEX IF NOT EXISTS idx_companies_greenhouse ON public.companies(greenhouse_token)
  WHERE greenhouse_token IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_companies_lever      ON public.companies(lever_slug)
  WHERE lever_slug IS NOT NULL;

ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;

-- companies is a global registry — readable by every authenticated user, write
-- restricted to service_role. (No per-user RLS predicate; this is curated data.)
DO $$ BEGIN
  CREATE POLICY "companies_read_all" ON public.companies
    FOR SELECT USING (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

GRANT SELECT ON public.companies TO authenticated, anon;
GRANT ALL    ON public.companies TO service_role;

-- ── Seed: tracked_companies (verbatim from career-ops portals.example.yml) ───
-- Tokens left NULL where the source had no matching ATS slug verifiable from
-- the careers_url. Idempotent via ON CONFLICT (name).

INSERT INTO public.companies (name, archetype, greenhouse_token, lever_slug, career_url, notes) VALUES
  -- AI Labs & LLM providers
  ('Anthropic',         'ai-lab',     'anthropic',         NULL,            'https://job-boards.greenhouse.io/anthropic',          'Frontier LLM lab'),
  ('OpenAI',            'ai-lab',     NULL,                NULL,            'https://openai.com/careers',                          'Bespoke careers portal'),
  -- Voice AI & Conversational AI
  ('PolyAI',            'voice-ai',   'polyai',            NULL,            'https://job-boards.eu.greenhouse.io/polyai',          'UK enterprise voice AI'),
  ('Parloa',            'voice-ai',   'parloa',            NULL,            'https://job-boards.eu.greenhouse.io/parloa',          'Berlin EMEA voice AI'),
  ('Intercom',          'cx-ai',      'intercom',          NULL,            'https://job-boards.greenhouse.io/intercom',           'Dublin EMEA, Fin AI agent'),
  ('Hume AI',           'voice-ai',   'humeai',            NULL,            'https://job-boards.greenhouse.io/humeai',             'NYC empathic voice AI'),
  ('ElevenLabs',        'voice-ai',   NULL,                NULL,            'https://jobs.ashbyhq.com/elevenlabs',                 'Ashby — TTS leader'),
  ('Deepgram',          'voice-ai',   NULL,                NULL,            'https://jobs.ashbyhq.com/deepgram',                   'Ashby — STT/TTS APIs'),
  ('Vapi',              'voice-ai',   NULL,                NULL,            'https://jobs.ashbyhq.com/vapi',                       'Ashby — voice AI infra'),
  ('Bland AI',          'voice-ai',   NULL,                NULL,            'https://jobs.ashbyhq.com/bland',                      'Ashby — voice phone agents'),
  -- AI-native platforms (FDE/SA teams)
  ('Retool',            'ai-platform', NULL,               NULL,            'https://retool.com/careers',                          'Bespoke careers portal'),
  ('Airtable',          'ai-platform', 'airtable',         NULL,            'https://job-boards.greenhouse.io/airtable',           'No-code + AI'),
  ('Vercel',            'ai-platform', 'vercel',           NULL,            'https://job-boards.greenhouse.io/vercel',             'AI SDK, v0.dev'),
  ('Temporal',          'infra',       'temporal',         NULL,            'https://job-boards.greenhouse.io/temporal',           'Workflow orchestration'),
  ('Arize AI',          'llmops',      'arizeai',          NULL,            'https://job-boards.greenhouse.io/arizeai',            'AI observability'),
  ('RunPod',            'infra',       'runpod',           NULL,            'https://job-boards.greenhouse.io/runpod',             'GPU cloud'),
  ('Glean',             'enterprise-ai','gleanwork',       NULL,            'https://job-boards.greenhouse.io/gleanwork',          'Enterprise AI search'),
  -- Contact Center AI & CX
  ('Ada',               'cx-ai',       'ada',              NULL,            'https://job-boards.greenhouse.io/ada',                'Toronto CX agents'),
  ('Sierra',            'cx-ai',       NULL,               NULL,            'https://jobs.ashbyhq.com/sierra',                     'Bret Taylor CX agents'),
  ('Decagon',           'cx-ai',       NULL,               NULL,            'https://jobs.ashbyhq.com/decagon',                    'AI customer support'),
  -- Enterprise comms & contact center
  ('Talkdesk',          'cx-ai',       NULL,               NULL,            'https://www.talkdesk.com/careers',                    'Lisbon contact center AI'),
  ('Twilio',            'comms',       NULL,               NULL,            'https://www.twilio.com/en-us/company/jobs',           'Voice/messaging infra'),
  ('Dialpad',           'voice-ai',    NULL,               NULL,            'https://www.dialpad.com/careers',                     'Voice AI for business'),
  ('Gong',              'cx-ai',       NULL,               NULL,            'https://www.gong.io/careers',                         'Revenue intelligence'),
  ('Genesys',           'cx-ai',       NULL,               NULL,            'https://www.genesys.com/careers',                     'Contact center cloud'),
  ('Salesforce',        'enterprise-ai', NULL,             NULL,            'https://careers.salesforce.com',                      'Agentforce platform'),
  -- AI infra & LLMOps
  ('Langfuse',          'llmops',      NULL,               NULL,            'https://langfuse.com/careers',                        'Berlin observability'),
  ('Lindy',             'agent-platform', NULL,            NULL,            'https://jobs.ashbyhq.com/lindy',                      'Agent management'),
  ('Cognigy',           'voice-ai',    NULL,               NULL,            'https://careers.cognigy.com',                         'Dusseldorf conversational AI'),
  ('Speechmatics',      'voice-ai',    'speechmatics',     NULL,            'https://job-boards.greenhouse.io/speechmatics',       'Cambridge UK speech'),
  -- No-Code / Low-Code & Automation
  ('n8n',               'automation',  NULL,               NULL,            'https://jobs.ashbyhq.com/n8n',                        'Berlin workflow automation'),
  ('Zapier',            'automation',  NULL,               NULL,            'https://jobs.ashbyhq.com/zapier',                     'Remote-first automation'),
  ('Make.com',          'automation',  NULL,               NULL,            'https://www.make.com/en/careers',                     'Celonis-owned automation'),
  ('Boomi',             'automation',  'boomilp',          NULL,            'https://job-boards.greenhouse.io/boomilp',            'Integration platform'),
  -- Ashby/Lever AI labs
  ('Cohere',            'ai-lab',      NULL,               NULL,            'https://jobs.ashbyhq.com/cohere',                     'Toronto AI/LLM provider'),
  ('LangChain',         'ai-platform', NULL,               NULL,            'https://jobs.ashbyhq.com/langchain',                  'LangChain/LangSmith'),
  ('Pinecone',          'infra',       NULL,               NULL,            'https://jobs.ashbyhq.com/pinecone',                   'Vector database'),
  ('Mistral AI',        'ai-lab',      NULL,               'mistral',       'https://jobs.lever.co/mistral',                       'Paris European AI lab'),
  ('Weights & Biases',  'llmops',      NULL,               'wandb',         'https://jobs.lever.co/wandb',                         'MLOps platform'),
  ('Palantir',          'enterprise-ai', NULL,             'palantir',      'https://jobs.lever.co/palantir',                      'FDE roles US/London'),
  -- Canada / Vancouver
  ('Later',             'creator',     'later',            NULL,            'https://job-boards.greenhouse.io/later',              'Vancouver social'),
  ('Safari AI',         'cv-ai',       'safariai',         NULL,            'https://job-boards.greenhouse.io/safariai',           'Miami / Vancouver CV'),
  ('Hootsuite',         'creator',     'hootsuite',        NULL,            'https://job-boards.greenhouse.io/hootsuite',          'Vancouver social'),
  ('Klue',              'enterprise-ai', NULL,             NULL,            'https://jobs.ashbyhq.com/klue',                       'Vancouver competitive intel'),
  ('Sanctuary AI',      'robotics',    NULL,               'sanctuary',     'https://jobs.lever.co/sanctuary',                     'Vancouver humanoid robotics'),
  -- European tech
  ('Factorial',         'fintech',     'factorial',        NULL,            'https://job-boards.greenhouse.io/factorial',          'Barcelona HR SaaS'),
  ('Attio',             'enterprise-ai', NULL,             NULL,            'https://jobs.ashbyhq.com/attio',                      'Remote EU AI-native CRM'),
  ('Tinybird',          'infra',       NULL,               NULL,            'https://jobs.ashbyhq.com/tinybird',                   'Real-time data platform'),
  ('Clarity AI',        'fintech',     NULL,               'clarity-ai',    'https://jobs.lever.co/clarity-ai',                    'Madrid sustainability AI'),
  ('Travelperk',        'consumer',    NULL,               NULL,            'https://jobs.ashbyhq.com/travelperk',                 'Barcelona travel'),
  -- DACH AI labs
  ('Aleph Alpha',       'ai-lab',      NULL,               NULL,            'https://jobs.ashbyhq.com/AlephAlpha',                 'Heidelberg sovereign LLM'),
  ('DeepL',             'ai-lab',      NULL,               NULL,            'https://jobs.ashbyhq.com/DeepL',                      'Cologne translation AI'),
  ('Black Forest Labs', 'ai-lab',      'blackforestlabs',  NULL,            'https://job-boards.greenhouse.io/blackforestlabs',    'FLUX image models'),
  ('Helsing',           'defence-ai',  'helsing',          NULL,            'https://job-boards.greenhouse.io/helsing',            'Munich defence AI'),
  -- DACH enterprise
  ('Celonis',           'enterprise-ai', 'celonis',        NULL,            'https://job-boards.greenhouse.io/celonis',            'Munich process intelligence'),
  ('Contentful',        'cms',         'contentful',       NULL,            'https://job-boards.greenhouse.io/contentful',         'Berlin headless CMS'),
  ('GetYourGuide',      'consumer',    'getyourguide',     NULL,            'https://job-boards.greenhouse.io/getyourguide',       'Berlin travel marketplace'),
  ('HelloFresh',        'consumer',    'hellofresh',       NULL,            'https://job-boards.greenhouse.io/hellofresh',         'Berlin meal kit'),
  -- DACH fintech
  ('N26',               'fintech',     'n26',              NULL,            'https://job-boards.greenhouse.io/n26',                'Berlin neobank'),
  ('Trade Republic',    'fintech',     'traderepublicbank',NULL,            'https://job-boards.greenhouse.io/traderepublicbank',  'Berlin neobroker'),
  ('SumUp',             'fintech',     'sumup',            NULL,            'https://job-boards.greenhouse.io/sumup',              'Berlin payments'),
  ('Qonto',             'fintech',     NULL,               'qonto',         'https://jobs.lever.co/qonto',                         'Paris SMB neobank'),
  ('Forto',             'logistics',   NULL,               'forto',         'https://jobs.lever.co/forto',                         'Berlin freight'),
  -- Switzerland / Austria
  ('Lakera',            'ai-security', NULL,               NULL,            'https://jobs.ashbyhq.com/lakera.ai',                  'Zurich AI guardrails'),
  ('Scandit',           'cv-ai',       'scandit',          NULL,            'https://job-boards.greenhouse.io/scandit',            'Zurich computer vision'),
  -- France
  ('Hugging Face',      'ai-lab',      NULL,               NULL,            'https://apply.workable.com/huggingface/',             'Paris/NYC ML hub'),
  ('Photoroom',         'ai-creator',  NULL,               NULL,            'https://jobs.ashbyhq.com/photoroom',                  'Paris AI photo editor'),
  ('Pigment',           'fintech',     NULL,               'pigment',       'https://jobs.lever.co/pigment',                       'Paris FP&A AI'),
  -- UK / Ireland
  ('Wayve',             'robotics',    'wayve',            NULL,            'https://job-boards.greenhouse.io/wayve',              'London self-driving'),
  ('Isomorphic Labs',   'ai-lab',      'isomorphiclabs',   NULL,            'https://job-boards.greenhouse.io/isomorphiclabs',     'London drug discovery'),
  ('PhysicsX',          'ai-lab',      'physicsx',         NULL,            'https://job-boards.greenhouse.io/physicsx',           'London physics ML'),
  ('Stability AI',      'ai-lab',      'stabilityai',      NULL,            'https://job-boards.greenhouse.io/stabilityai',        'London/SF gen AI'),
  ('Synthesia',         'ai-creator',  NULL,               NULL,            'https://jobs.ashbyhq.com/synthesia',                  'London AI video'),
  ('Faculty',           'enterprise-ai', NULL,             NULL,            'https://jobs.ashbyhq.com/faculty',                    'London applied AI'),
  ('Causaly',           'biomed',      NULL,               NULL,            'https://jobs.ashbyhq.com/causaly',                    'London biomed knowledge'),
  -- Nordics
  ('Lovable',           'ai-platform', NULL,               NULL,            'https://jobs.ashbyhq.com/lovable',                    'Stockholm text-to-app'),
  ('Legora',            'legal-ai',    NULL,               NULL,            'https://jobs.ashbyhq.com/legora',                     'Stockholm legal AI'),
  ('Spotify',           'consumer',    NULL,               'spotify',       'https://jobs.lever.co/spotify',                       'Stockholm audio platform'),
  ('Vinted',            'consumer',    NULL,               'vinted',        'https://jobs.lever.co/vinted',                        'Vilnius marketplace'),
  -- Iberia
  ('Amplemarket',       'gtm-ai',      'amplemarket',      NULL,            'https://job-boards.greenhouse.io/amplemarket',        'Lisbon AI sales'),
  -- AI / Developer Tools
  ('Perplexity',        'ai-lab',      NULL,               NULL,            'https://jobs.ashbyhq.com/perplexity',                 'AI-native search'),
  ('Clay Labs',         'gtm-ai',      NULL,               NULL,            'https://jobs.ashbyhq.com/claylabs',                   'AI GTM/automation'),
  ('Runway',            'ai-creator',  'runwayml',         NULL,            'https://job-boards.greenhouse.io/runwayml',           'Generative AI video'),
  ('Hightouch',         'data-platform', 'hightouch',      NULL,            'https://job-boards.greenhouse.io/hightouch',          'Data activation'),
  ('WorkOS',            'devtools',    NULL,               NULL,            'https://jobs.ashbyhq.com/workos',                     'Enterprise auth APIs'),
  ('Supabase',          'devtools',    NULL,               NULL,            'https://jobs.ashbyhq.com/supabase',                   'Postgres + Auth + Storage'),
  ('Resend',            'devtools',    NULL,               NULL,            'https://jobs.ashbyhq.com/resend',                     'Email API'),
  ('Clerk',             'devtools',    NULL,               NULL,            'https://jobs.ashbyhq.com/clerk',                      'Auth platform'),
  ('Inngest',           'devtools',    NULL,               NULL,            'https://jobs.ashbyhq.com/inngest',                    'Durable workflow engine'),
  ('PlanetScale',       'devtools',    'planetscale',      NULL,            'https://job-boards.greenhouse.io/planetscale',        'Serverless MySQL')
ON CONFLICT (name) DO NOTHING;

-- =============================================================================
-- End migration 036
-- =============================================================================
