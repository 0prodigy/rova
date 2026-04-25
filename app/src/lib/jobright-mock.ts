/**
 * Mock data for the Jobright surface. Until the real crawler + matcher
 * pipelines land (P5+), these stand in so the UI is fully exercisable.
 *
 * MISSING TOOLS this stub stands in for:
 *  - linkedin_jobs_search (intent: search public LinkedIn jobs)
 *  - greenhouse_lever_crawler (intent: scrape Greenhouse/Lever boards)
 *  - resume_match_scorer (intent: score resume vs JD with embeddings)
 *  - linkedin_alumni_search (intent: 2nd-degree people @ target companies)
 *  - salary_data_provider (intent: real comp ranges by role + location)
 */

export type JobMatch = {
  id: string;
  title: string;
  company: string;
  location: string;
  remote: "remote" | "hybrid" | "onsite";
  level: "entry" | "mid" | "senior" | "staff" | "principal";
  salary_min: number;
  salary_max: number;
  posted_days_ago: number;
  visa: boolean;
  employer_tier: "FAANG" | "BigTech" | "Startup" | "Public" | "Unicorn";
  match_score: number;
  tags: string[];
  jd: string;
  skills: { name: string; have: boolean }[];
};

export type Contact = {
  id: string;
  name: string;
  title: string;
  company: string;
  profile_url: string;
  source: "linkedin" | "alumni" | "manual";
  relevance_score: number;
};

export type SalaryRow = {
  role: string;
  location: string;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  source: string;
};

export function mockMatches(): JobMatch[] {
  return [
    {
      id: "m_001",
      title: "Senior Backend Engineer",
      company: "Stripe",
      location: "Remote (US)",
      remote: "remote",
      level: "senior",
      salary_min: 210_000,
      salary_max: 285_000,
      posted_days_ago: 1,
      visa: true,
      employer_tier: "Unicorn",
      match_score: 92,
      tags: ["remote", "visa", "Go", "Postgres"],
      jd: "Build payment-rail services in Go. Own latency SLOs. Partner with Risk + Issuing.",
      skills: [
        { name: "Go", have: true },
        { name: "Postgres", have: true },
        { name: "gRPC", have: true },
        { name: "Kafka", have: false },
        { name: "OpenTelemetry", have: true },
      ],
    },
    {
      id: "m_002",
      title: "Staff ML Engineer",
      company: "Anthropic",
      location: "San Francisco, CA",
      remote: "hybrid",
      level: "staff",
      salary_min: 320_000,
      salary_max: 430_000,
      posted_days_ago: 3,
      visa: true,
      employer_tier: "FAANG",
      match_score: 88,
      tags: ["hybrid", "visa", "Python", "PyTorch"],
      jd: "Train + ship safety-critical models. Own evals. Drive RLHF infra.",
      skills: [
        { name: "PyTorch", have: true },
        { name: "Distributed training", have: false },
        { name: "Python", have: true },
        { name: "Evals", have: true },
      ],
    },
    {
      id: "m_003",
      title: "Founding Engineer",
      company: "Lattice Labs (YC W26)",
      location: "New York, NY",
      remote: "onsite",
      level: "senior",
      salary_min: 180_000,
      salary_max: 230_000,
      posted_days_ago: 5,
      visa: false,
      employer_tier: "Startup",
      match_score: 84,
      tags: ["onsite", "equity", "TypeScript"],
      jd: "Ship the v1. Hire engineers 2–6. You will be in the product trenches.",
      skills: [
        { name: "TypeScript", have: true },
        { name: "Postgres", have: true },
        { name: "Founding-team grit", have: true },
        { name: "Stripe billing", have: false },
      ],
    },
    {
      id: "m_004",
      title: "Senior Platform Engineer",
      company: "Datadog",
      location: "Remote (Worldwide)",
      remote: "remote",
      level: "senior",
      salary_min: 195_000,
      salary_max: 260_000,
      posted_days_ago: 2,
      visa: true,
      employer_tier: "Public",
      match_score: 81,
      tags: ["remote", "visa", "Kubernetes"],
      jd: "Operate large multi-region Kubernetes. Build platform abstractions.",
      skills: [
        { name: "Kubernetes", have: true },
        { name: "Terraform", have: true },
        { name: "Go", have: true },
        { name: "eBPF", have: false },
      ],
    },
    {
      id: "m_005",
      title: "Principal Engineer, Search",
      company: "Pinecone",
      location: "Remote (US)",
      remote: "remote",
      level: "principal",
      salary_min: 285_000,
      salary_max: 370_000,
      posted_days_ago: 7,
      visa: true,
      employer_tier: "Unicorn",
      match_score: 78,
      tags: ["remote", "search", "C++"],
      jd: "Lead vector-search engine work. Own perf benchmarks.",
      skills: [
        { name: "Vector DBs", have: true },
        { name: "C++", have: false },
        { name: "Rust", have: true },
        { name: "Distributed systems", have: true },
      ],
    },
    {
      id: "m_006",
      title: "Mid-level Frontend Engineer",
      company: "Linear",
      location: "Remote (EU)",
      remote: "remote",
      level: "mid",
      salary_min: 130_000,
      salary_max: 170_000,
      posted_days_ago: 0,
      visa: false,
      employer_tier: "Startup",
      match_score: 73,
      tags: ["remote", "TypeScript", "design-eng"],
      jd: "Polish the issue tracker UX. Pair with design daily.",
      skills: [
        { name: "TypeScript", have: true },
        { name: "React", have: true },
        { name: "Design-eng taste", have: true },
        { name: "WebGL", have: false },
      ],
    },
    {
      id: "m_007",
      title: "Senior Data Engineer",
      company: "Databricks",
      location: "Bangalore, IN",
      remote: "hybrid",
      level: "senior",
      salary_min: 70_000,
      salary_max: 95_000,
      posted_days_ago: 4,
      visa: false,
      employer_tier: "Public",
      match_score: 70,
      tags: ["hybrid", "Spark", "SQL"],
      jd: "Own large Delta tables. Optimize merges. Mentor juniors.",
      skills: [
        { name: "Spark", have: true },
        { name: "SQL", have: true },
        { name: "Delta Lake", have: false },
      ],
    },
    {
      id: "m_008",
      title: "Entry-level Software Engineer",
      company: "Notion",
      location: "Remote (US/CA)",
      remote: "remote",
      level: "entry",
      salary_min: 110_000,
      salary_max: 140_000,
      posted_days_ago: 9,
      visa: true,
      employer_tier: "Unicorn",
      match_score: 64,
      tags: ["remote", "new-grad"],
      jd: "Ship product features alongside an experienced team.",
      skills: [
        { name: "TypeScript", have: true },
        { name: "React", have: true },
        { name: "Postgres", have: false },
      ],
    },
  ];
}

export function mockContacts(): Contact[] {
  return [
    { id: "c_001", name: "Priya Mehta", title: "Engineering Manager",
      company: "Stripe", profile_url: "https://www.linkedin.com/in/priya-mehta",
      source: "alumni", relevance_score: 0.93 },
    { id: "c_002", name: "Alex Chen", title: "Staff ML Engineer",
      company: "Anthropic", profile_url: "https://www.linkedin.com/in/alex-chen",
      source: "linkedin", relevance_score: 0.88 },
    { id: "c_003", name: "Marco Bianchi", title: "VP of Engineering",
      company: "Datadog", profile_url: "https://www.linkedin.com/in/marco-bianchi",
      source: "linkedin", relevance_score: 0.81 },
    { id: "c_004", name: "Sam Park", title: "Principal Engineer",
      company: "Pinecone", profile_url: "https://www.linkedin.com/in/sam-park",
      source: "alumni", relevance_score: 0.79 },
    { id: "c_005", name: "Jordan Reyes", title: "Founding Engineer",
      company: "Lattice Labs", profile_url: "https://www.linkedin.com/in/jordan-reyes",
      source: "manual", relevance_score: 0.74 },
  ];
}

export function mockSalary(role: string, location: string): SalaryRow[] {
  const base = 180_000;
  const locFactor =
    /SF|San Francisco|NYC|New York/i.test(location) ? 1.25 :
    /Remote/i.test(location) ? 1.0 :
    /London|Berlin|Dublin/i.test(location) ? 0.85 :
    /Bangalore|Hyderabad/i.test(location) ? 0.35 : 0.9;
  const roleFactor =
    /Principal/i.test(role) ? 1.6 :
    /Staff/i.test(role) ? 1.4 :
    /Senior/i.test(role) ? 1.15 :
    /Mid/i.test(role) ? 0.9 : 0.7;
  const m = base * locFactor * roleFactor;
  const round = (n: number) => Math.round(n / 1000) * 1000;
  return [
    { role, location, p25: round(m * 0.85), p50: round(m), p75: round(m * 1.18), p90: round(m * 1.35), source: "Mock" },
  ];
}
