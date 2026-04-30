/**
 * Jobright UI shared types.
 *
 * Historical note: this file used to also export `mockMatches`, `mockContacts`,
 * and `mockSalary` synthetic-data generators. Those were removed once the
 * Jobright surface was wired to real backend endpoints. Filename kept to avoid
 * churning import paths; the file now contains only type definitions.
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
