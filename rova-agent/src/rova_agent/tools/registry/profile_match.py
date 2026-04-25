"""
T-CODER-03 — profile_match.

Deterministic resume-vs-JD scorer. Output format is stable across calls so the
match feed and digest don't flip rankings on every refresh.

Scoring blend (default weights):
  60%  skill_score    — Jaccard over canonicalized skill sets, with optional
                        embedding-based "soft match" for skills that don't
                        appear verbatim but are semantically close (e.g.,
                        "go" ↔ "golang", "k8s" ↔ "kubernetes").
  20%  seniority_score — ladder-fit between resume top title and JD level.
  20%  location_score  — substring/region-match; remote JDs always = match.

Returns:
  {
    "schema_version": "v1",
    "score": int (0..100),
    "matched_skills": [str],
    "missing_skills": [str],   # required JD skills NOT covered (hard or soft)
    "soft_matched": [{"jd_skill": str, "resume_skill": str, "similarity": float}],
    "seniority_fit": "match" | "stretch" | "reach" | "mismatch",
    "location_fit": "match" | "partial" | "mismatch",
    "rationale": str,           # one paragraph
    "weights": {...used weights...}
  }

Deterministic: with fixed inputs (and OPENAI_API_KEY present or absent
consistently), output is bit-stable apart from the rationale wording.
"""
from __future__ import annotations

import re
from typing import Any, ClassVar

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, ConfigDict, Field

logger = structlog.get_logger(__name__)


# ── Skill canonicalization ─────────────────────────────────────────────────

_SKILL_ALIASES: dict[str, str] = {
    # languages / runtimes
    "node.js": "node", "nodejs": "node", "node js": "node",
    "javascript": "javascript", "js": "javascript", "ecmascript": "javascript",
    "typescript": "typescript", "ts": "typescript",
    "go": "golang", "golang": "golang",
    "py": "python", "python3": "python",
    "c++": "cpp", "cplusplus": "cpp",
    "c#": "csharp",
    # infra / cloud
    "k8s": "kubernetes",
    "tf": "terraform",
    "pg": "postgres", "postgresql": "postgres", "postgres": "postgres",
    "aws lambda": "aws", "amazon web services": "aws",
    "gcp": "google cloud", "google cloud platform": "google cloud",
    # frontend
    "react.js": "react", "reactjs": "react",
    "vue.js": "vue", "vuejs": "vue",
    "next.js": "next", "nextjs": "next",
    # data / ml
    "ml": "machine learning",
    "ai": "artificial intelligence",
    "tf2": "tensorflow", "torch": "pytorch",
    # other common
    "rest": "rest api",
    "graphql": "graphql",
}


def _canon(skill: str) -> str:
    """Lowercase + alias-map a skill string."""
    s = (skill or "").strip().lower()
    s = re.sub(r"\s+", " ", s)
    return _SKILL_ALIASES.get(s, s)


def _canon_set(skills: list[str] | None) -> set[str]:
    if not skills:
        return set()
    return {_canon(s) for s in skills if isinstance(s, str) and s.strip()}


# ── Seniority ladder ───────────────────────────────────────────────────────

_LEVEL_ORDER = ["intern", "entry", "mid", "senior", "staff", "principal"]


def _parse_resume_level(resume: dict) -> str:
    work = resume.get("work") or []
    titles = [w.get("title", "") for w in work if isinstance(w, dict)]
    text = " ".join(titles).lower()
    if any(k in text for k in ("principal", "distinguished")):
        return "principal"
    if any(k in text for k in ("staff", "lead architect")):
        return "staff"
    if any(k in text for k in ("senior", " sr.", " sr ", "sr.")):
        return "senior"
    if any(k in text for k in ("intern",)):
        return "intern"
    if any(k in text for k in ("junior", "jr", "associate", "graduate")):
        return "entry"
    return "mid"


def _seniority_fit(resume_level: str, jd_level: str | None) -> str:
    if not jd_level or jd_level not in _LEVEL_ORDER:
        return "match"
    r = _LEVEL_ORDER.index(resume_level) if resume_level in _LEVEL_ORDER else 2
    j = _LEVEL_ORDER.index(jd_level)
    diff = r - j
    if diff == 0:
        return "match"
    if diff == 1:
        return "stretch"
    if diff >= 2:
        return "reach"
    # resume below JD requirement
    return "mismatch"


_SENIORITY_SCORE = {"match": 100, "stretch": 80, "reach": 50, "mismatch": 30}


# ── Location fit ────────────────────────────────────────────────────────────


def _location_fit(resume: dict, jd: dict) -> str:
    if (jd.get("remote_mode") or "").lower() == "remote":
        return "match"
    rloc = (resume.get("location") or "").lower().strip()
    jloc = (jd.get("location") or "").lower().strip()
    if not jloc or not rloc:
        return "partial"
    if rloc == jloc:
        return "match"
    # substring / token overlap
    rtok = set(re.split(r"[,\s/]+", rloc))
    jtok = set(re.split(r"[,\s/]+", jloc))
    rtok.discard("")
    jtok.discard("")
    if rtok & jtok:
        return "partial"
    return "mismatch"


_LOCATION_SCORE = {"match": 100, "partial": 70, "mismatch": 30}


# ── Skill scoring ──────────────────────────────────────────────────────────


def _jd_skill_lists(jd: dict) -> tuple[set[str], set[str]]:
    """Return (required, preferred) canonical skill sets from a parsed JD.

    Tolerates the documented schema variants:
      jd.required_skills, jd.nice_to_have      (jd_parse v1)
      jd.skills_required, jd.skills_preferred  (older brief form)
    """
    req = jd.get("required_skills") or jd.get("skills_required") or []
    pref = jd.get("nice_to_have") or jd.get("skills_preferred") or []
    return _canon_set(req), _canon_set(pref)


def _hard_match(
    resume_skills: set[str],
    jd_required: set[str],
    jd_preferred: set[str],
) -> tuple[set[str], set[str], set[str]]:
    """Return (matched_required, matched_preferred, missing_required)."""
    matched_req = resume_skills & jd_required
    matched_pref = resume_skills & jd_preferred
    missing_req = jd_required - resume_skills
    return matched_req, matched_pref, missing_req


async def _soft_match(
    missing: set[str],
    resume_skills: set[str],
    *,
    threshold: float = 0.78,
) -> tuple[list[dict], set[str]]:
    """Use embeddings (if available) to find resume skills semantically close
    to JD skills the resume doesn't list verbatim.

    Returns (soft_match_records, soft_matched_jd_skills).

    Deterministic fallback: if OPENAI_API_KEY is not set, return ([], set()).
    """
    if not missing or not resume_skills:
        return [], set()
    try:
        from rova_agent.embeddings import embed_batch
        miss_list = sorted(missing)
        rs_list = sorted(resume_skills)
        miss_vecs = await embed_batch(miss_list)
        rs_vecs = await embed_batch(rs_list)
    except Exception as e:
        logger.info("profile_match.embed_fallback", reason=str(e))
        return [], set()

    def _cos(a: list[float], b: list[float]) -> float:
        num = sum(x * y for x, y in zip(a, b))
        den = (sum(x * x for x in a) ** 0.5) * (sum(y * y for y in b) ** 0.5)
        return num / den if den else 0.0

    soft_records: list[dict] = []
    soft_jd: set[str] = set()
    for j_idx, j_sk in enumerate(miss_list):
        best_sim = 0.0
        best_rs = None
        for r_idx, r_sk in enumerate(rs_list):
            sim = _cos(miss_vecs[j_idx], rs_vecs[r_idx])
            if sim > best_sim:
                best_sim = sim
                best_rs = r_sk
        if best_sim >= threshold and best_rs:
            soft_records.append({
                "jd_skill": j_sk,
                "resume_skill": best_rs,
                "similarity": round(best_sim, 3),
            })
            soft_jd.add(j_sk)
    return soft_records, soft_jd


def _skill_score(
    matched_req: set[str],
    matched_pref: set[str],
    soft_matched_req: set[str],
    jd_required: set[str],
    jd_preferred: set[str],
) -> float:
    """0..100 weighted skill score.

    Weighting:
      required hard match  = 1.0 each
      required soft match  = 0.6 each
      preferred hard match = 0.4 each
    Denominator: |required| + 0.4 * |preferred|.
    """
    req_total = len(jd_required) + 0.4 * len(jd_preferred)
    if req_total <= 0:
        return 100.0
    num = (
        1.0 * len(matched_req)
        + 0.6 * len(soft_matched_req - matched_req)
        + 0.4 * len(matched_pref)
    )
    return max(0.0, min(100.0, 100.0 * num / req_total))


# ── Default weight blend ──────────────────────────────────────────────────


_DEFAULT_WEIGHTS = {"skill": 0.6, "seniority": 0.2, "location": 0.2}


def _normalize_weights(w: dict | None) -> dict:
    base = dict(_DEFAULT_WEIGHTS)
    if not w:
        return base
    for k in ("skill", "seniority", "location"):
        if k in w:
            try:
                base[k] = max(0.0, float(w[k]))
            except (TypeError, ValueError):
                pass
    s = sum(base.values()) or 1.0
    return {k: v / s for k, v in base.items()}


# ── Tool ───────────────────────────────────────────────────────────────────


class ProfileMatchArgs(BaseModel):
    model_config = ConfigDict(arbitrary_types_allowed=True)
    resume: dict = Field(..., description="Output of resume_parse")
    jd: dict = Field(..., description="Output of jd_parse")
    weights: dict | None = Field(
        default=None,
        description="Optional weight overrides {skill,seniority,location}; normalized to sum to 1.",
    )


class Tool(BaseTool):
    """Deterministic resume↔JD match scorer."""

    name: str = "profile_match"
    description: str = "Score a parsed resume against a parsed JD; return score and skill gaps."
    args_schema: ClassVar[type[BaseModel]] = ProfileMatchArgs

    def _run(self, *args, **kwargs):
        raise NotImplementedError("profile_match is async-only; use ainvoke.")

    async def _arun(
        self,
        resume: dict,
        jd: dict,
        weights: dict | None = None,
        **_: Any,
    ) -> dict:
        weights_n = _normalize_weights(weights)

        resume_skills = _canon_set(resume.get("skills") or [])
        jd_req, jd_pref = _jd_skill_lists(jd)

        matched_req, matched_pref, missing_req = _hard_match(
            resume_skills, jd_req, jd_pref,
        )
        soft_records, soft_jd_set = await _soft_match(missing_req, resume_skills)

        skill_pts = _skill_score(
            matched_req, matched_pref, soft_jd_set, jd_req, jd_pref,
        )
        resume_level = _parse_resume_level(resume)
        s_fit = _seniority_fit(resume_level, jd.get("level"))
        l_fit = _location_fit(resume, jd)
        seniority_pts = _SENIORITY_SCORE[s_fit]
        location_pts = _LOCATION_SCORE[l_fit]

        score = round(
            skill_pts * weights_n["skill"]
            + seniority_pts * weights_n["seniority"]
            + location_pts * weights_n["location"]
        )

        # Effective missing = required NOT covered hard or soft
        effective_missing = sorted(missing_req - soft_jd_set)
        rationale = self._rationale(
            score=score, skill=skill_pts, sen=s_fit, loc=l_fit,
            matched=sorted(matched_req | matched_pref),
            missing=effective_missing, soft=soft_records,
        )

        return {
            "schema_version": "v1",
            "score": int(score),
            "matched_skills": sorted(matched_req | matched_pref),
            "missing_skills": effective_missing,
            "soft_matched": soft_records,
            "seniority_fit": s_fit,
            "location_fit": l_fit,
            "rationale": rationale,
            "weights": weights_n,
        }

    @staticmethod
    def _rationale(
        *, score: int, skill: float, sen: str, loc: str,
        matched: list[str], missing: list[str], soft: list[dict],
    ) -> str:
        parts: list[str] = []
        if matched:
            parts.append(f"Strong skill overlap on {', '.join(matched[:5])}.")
        if missing:
            parts.append(f"Missing required: {', '.join(missing[:5])}.")
        if soft:
            ex = ", ".join(f"{r['jd_skill']}~{r['resume_skill']}" for r in soft[:3])
            parts.append(f"Soft matches via embedding: {ex}.")
        parts.append(f"Seniority fit {sen}, location fit {loc}.")
        parts.append(f"Final {int(score)}/100 (skill {int(skill)}/100).")
        return " ".join(parts)
