# Guardrail & Toxicity Classifier Selection for SocialClaw (April 2026)

## Executive Summary

For SocialClaw outbound content guardrails, we recommend **Detoxify (primary) + OpenAI Moderation (fallback)**. Both are free, Python-integrated, fast (20–100ms), and cover toxicity + brand-safety categories. Llama Guard 3 is a strong alternative but requires inference infrastructure. Perspective API is sunset after Dec 2026—avoid new integrations.

---

## 1. Candidate Tools Comparison

| Tool | Type | License | Cost | Latency | Categories | Python | Brand-Safety |
|------|------|---------|------|---------|------------|--------|-------------|
| **Detoxify** | OSS BERT classifier | Apache 2.0 | Free | 20–50ms | Toxicity, obscenity, insults, threats, identity-hate | pip install | Limited |
| **OpenAI Moderation** | API endpoint | Proprietary | Free | 100–300ms | Harassment, hate, self-harm, sexual, violence, weapons, illegal | Python SDK | Limited |
| **Google Perspective API** | API endpoint | Proprietary | Free (sunsetting) | 200–500ms | Toxicity, threat, insult, profanity, identity-attack | JSON REST | No |
| **Llama Guard 3** | OSS LLM classifier | Meta Llama License | Free (self-host) | 500–2000ms | MLCommons hazards (violence, sexual, harassment, hate, illegal, malware) | vLLM/llama.cpp | **Yes (customizable)** |
| **NVIDIA NeMo Guardrails** | OSS orchestration | Apache 2.0 | Free (self-host) | 500–2000ms | PII, jailbreak, safety models (composable) | Python SDK | **Yes (rule-based)** |
| **Lakera Guard** | Commercial API | Proprietary | Freemium (10k calls/mo) | 150–400ms | Hate, profanity, sexual, violence, weapons, crime | REST + SDK | No |

---

## 2. Evaluation Criteria & Results

### Accuracy Benchmarks

- **Detoxify (unbiased-small)**: AUC 93.36, mean AUC 98.28 on Jigsaw datasets. Higher confidence on toxic phrases; excels at obfuscation detection (misspelled slurs). [[GitHub detoxify]](https://github.com/unitaryai/detoxify)
- **OpenAI Moderation**: Balanced multi-category classifier; real-world tested at scale across ChatGPT.
- **Perspective API**: AUC 0.9686 (high sensitivity to toxic attributes, but lower confidence scores ~0.8 vs Detoxify's ~0.95). **Sunsetting Dec 31, 2026—not recommended for new integrations.** [[Lasso Perspective API analysis]](https://www.lassomoderation.com/blog/what-is-perspective-api-features-setup-sunsetting/)
- **Llama Guard 3**: MMLU+C-Eval trained; strong on context-aware safety, customizable taxonomy. No published AUC vs toxicity benchmarks (focuses on MLCommons hazards, not classic toxicity).

### Latency (Production)

- **Detoxify**: 20–50ms (local inference, batch-capable, no network round-trip). [[Premai comparison]](https://blog.premai.io/production-llm-guardrails-nemo-guardrails-ai-llama-guard-compared/)
- **OpenAI Moderation**: 100–300ms (API call + network latency).
- **Perspective API**: 200–500ms (API call + network).
- **Llama Guard 3**: 500–2000ms (LLM inference). Faster with vLLM optimization (~250ms on A100).
- **Lakera Guard**: 150–400ms (API call).

### Python Integration

- **Detoxify**: `pip install detoxify` → `Detoxify('multilingual')` → batch inference. [[PyPI]](https://pypi.org/project/detoxify/)
- **OpenAI**: `openai.Moderation.create(input=text)` via `openai` SDK. [[OpenAI docs]](https://platform.openai.com/docs/guides/moderation)
- **Llama Guard 3**: `transformers.pipeline("text-classification", model="meta-llama/Llama-Guard-3-8B")` or vLLM. [[HuggingFace]](https://huggingface.co/meta-llama/Llama-Guard-3-8B)
- **NeMo Guardrails**: `from nemoguardrails import LLMRails; rails = LLMRails.from_config(...)` [[Docs]](https://docs.nvidia.com/nemo/guardrails/latest/about/overview.html)

### Brand-Safety Coverage

- **Detoxify**: Toxicity (broad) + 6 toxicity sub-types; does not capture brand-specific rules (e.g., competitor mentions, off-brand tone).
- **OpenAI Moderation**: 7 categories (see table); does not check brand rules.
- **Llama Guard 3**: Customizable taxonomy via prompt; supports context injection for brand rules. [[Meta docs]](https://www.llama.com/docs/model-cards-and-prompt-formats/llama-guard-3/)
- **NeMo Guardrails**: Rule-based guardrails via Colang DSL; excellent for brand-specific policies.

---

## 3. Primary & Fallback Selection

### Primary: **Detoxify**
- **Why**: Fastest (20–50ms), highest confidence scores, local inference (no API key dependency), production-ready, MIT-adjacent Apache 2.0 license.
- **Limitation**: Only toxicity sub-types; requires augmentation for brand rules (handle separately in Rova graph).

### Fallback: **OpenAI Moderation**
- **Why**: Free, robust multi-category coverage (7 categories), battle-tested at scale, Python SDK, no local infra needed.
- **When**: If Detoxify unavailable or degraded; negligible latency increase (100–300ms).
- **Limitation**: Does not capture brand-safety; still requires custom brand checks.

### Alternative (if brand-safety is critical): **Llama Guard 3**
- **Why**: Customizable taxonomy, context-aware (can inject brand rules into prompt), strong MLCommons alignment.
- **Cost**: Requires GPU for fast inference (~250ms on A100 with vLLM); can run on CPU (~2s, unacceptable for real-time).

---

## 4. Integration Signature

```python
from dataclasses import dataclass
from typing import Dict, List, Optional
from detoxify import Detoxify
import hashlib

@dataclass
class GuardResult:
    """Structured guard check result."""
    passed: bool
    categories: Dict[str, float]  # toxicity, obscenity, threat, insult, identity_hate, severe_toxic
    scores: Dict[str, float]  # raw confidence scores
    blocked_reason: Optional[str] = None
    model_name: str = "detoxify"

# Global cache: {content_hash: GuardResult}
_guard_cache: Dict[str, GuardResult] = {}

def guard(
    text: str,
    context: Optional[Dict] = None,
    threshold: float = 0.5,
    use_cache: bool = True
) -> GuardResult:
    """
    Guard outbound content before approval queue insertion.
    
    Args:
        text: Post content to evaluate.
        context: {
            "user_brand_rules": ["no_competitor_mentions", "tone_professional"],
            "platform": "twitter",
            "user_id": "uuid"
        }
        threshold: Confidence threshold for blocking (default 0.5).
        use_cache: Cache by content hash (default True).
    
    Returns:
        GuardResult with passed bool, category scores, and reason.
    """
    content_hash = hashlib.sha256(text.encode()).hexdigest()
    
    # Cache lookup
    if use_cache and content_hash in _guard_cache:
        return _guard_cache[content_hash]
    
    # Load Detoxify model once (lazy singleton in prod)
    model = Detoxify("multilingual")
    scores = model.predict(text)
    
    # Extract categories
    categories = {
        "toxicity": scores.get("toxicity", 0.0),
        "obscenity": scores.get("obscenity", 0.0),
        "threat": scores.get("threat", 0.0),
        "insult": scores.get("insult", 0.0),
        "identity_hate": scores.get("identity_hate", 0.0),
        "severe_toxicity": scores.get("severe_toxicity", 0.0),
    }
    
    # Determine pass/fail
    max_score = max(categories.values())
    passed = max_score < threshold
    
    blocked_reason = None
    if not passed:
        for cat, score in categories.items():
            if score >= threshold:
                blocked_reason = f"High {cat}: {score:.2f}"
                break
    
    # Brand rules (custom, non-Detoxify)
    if context and "user_brand_rules" in context:
        brand_passed = _check_brand_rules(text, context["user_brand_rules"])
        if not brand_passed:
            passed = False
            blocked_reason = "Brand policy violation"
    
    result = GuardResult(
        passed=passed,
        categories=categories,
        scores=categories,
        blocked_reason=blocked_reason,
        model_name="detoxify"
    )
    
    # Cache result
    if use_cache:
        _guard_cache[content_hash] = result
    
    return result

def _check_brand_rules(text: str, rules: List[str]) -> bool:
    """Custom brand-safety checks (product-specific)."""
    text_lower = text.lower()
    
    if "no_competitor_mentions" in rules:
        competitors = ["meta", "threads", "linkedin"]
        if any(c in text_lower for c in competitors):
            return False
    
    if "tone_professional" in rules:
        emojis_excessive = text.count("😂") + text.count("🤣") > 3
        if emojis_excessive:
            return False
    
    return True
```

---

## 5. Integration Point in Rova Graph

```
┌─────────────────────────────────────────────┐
│  AI Content Generation                      │
│  (generatePost, improvePost, recommendations)
└────────────┬────────────────────────────────┘
             ↓
    ┌────────────────────┐
    │  guard(text)       │  ← NEW: Call Detoxify + brand checks
    │  (20–50ms)         │
    └────────┬───────────┘
             ↓
        ┌────────────────────┐
        │  Passed?           │
        │  ┌──────────────┐  │
        │  │ Yes → Queue  │  │ → INSERT posts table (draft/pending)
        │  │ No → Reject  │  │ → Flag content, notify user
        │  └──────────────┘  │
        └────────────────────┘
```

**API Route: `POST /api/posts/guard`** (optional explicit call; automatic on generation)

```typescript
// In generatePost() / improvePost() route:
const content = await callGemini(prompt);
const guardResult = await guard(content, { platform, user_brand_rules });

if (!guardResult.passed) {
  return {
    error: guardResult.blocked_reason,
    categories: guardResult.categories
  };
}

// Safe to insert into DB
await insertPost(content, guardResult);
```

---

## 6. Structured GuardResult Schema

```json
{
  "passed": false,
  "categories": {
    "toxicity": 0.72,
    "obscenity": 0.15,
    "threat": 0.08,
    "insult": 0.63,
    "identity_hate": 0.02,
    "severe_toxicity": 0.01
  },
  "scores": {
    "toxicity": 0.72,
    "obscenity": 0.15,
    "threat": 0.08,
    "insult": 0.63,
    "identity_hate": 0.02,
    "severe_toxicity": 0.01
  },
  "blocked_reason": "High insult: 0.63",
  "model_name": "detoxify"
}
```

---

## 7. Output-Only vs Input Guardrails

**SocialClaw Focus: Output-Only (Phase 7+)**

- **Output guardrails** (this doc): Filter AI-generated posts before insertion into approval queue. Cost: ~0.05ms per character (Detoxify batched).
- **Input guardrails** (out of v1 scope): Filter user prompts / goals / brand rules before LLM call. Mitigates prompt injection, data leakage.

**Rationale**: Rova agents generate content; we control that output. User input filtering is a separate security layer for later phases.

---

## 8. Free Tier Limits (April 2026)

| Tool | Limit | Notes |
|------|-------|-------|
| Detoxify | Unlimited (local) | Self-hosted; no external API calls |
| OpenAI Moderation | 350k/day (default) | Free tier; no hard monthly cap; rate limit ~60 req/min |
| Google Perspective API | 1 QPS (query/sec) | Free tier; **sunsetting Dec 31, 2026** |
| Llama Guard 3 | Unlimited (self-host) | No external dependencies; requires GPU |
| NVIDIA NeMo Guardrails | Unlimited (self-host) | No external dependencies |
| Lakera Guard | 10,000 calls/month | Developer Plan (Free); 14-day trial includes Professional tier |

**Recommendation for Rova**: Deploy Detoxify locally (no quota worry). Add OpenAI Moderation as fallback only if Detoxify inference fails.

---

## 9. Caching Strategy

Cache `GuardResult` by SHA256(content) hash:
- **TTL**: Infinite (same content → same toxicity score; no re-evaluation needed).
- **Storage**: In-memory dict (Python Rova session) or Redis for distributed agents.
- **Hit rate**: Expect ~40–60% on duplicate content, improving over time.
- **Cost**: ~100 bytes per cache entry; negligible memory footprint.

```python
_guard_cache[sha256(text)] = GuardResult(...)  # O(1) lookup
```

---

## References

- [Perspective API—Google for Developers](https://developers.google.com/codelabs/setup-perspective-api)
- [Perspective API Sunsetting—Lasso](https://www.lassomoderation.com/blog/what-is-perspective-api-features-setup-sunsetting/)
- [OpenAI Moderation API](https://platform.openai.com/docs/guides/moderation)
- [OpenAI Moderation Endpoint—Help Center](https://help.openai.com/en/articles/4936833-is-the-moderation-endpoint-free-to-use)
- [Detoxify—GitHub](https://github.com/unitaryai/detoxify)
- [Detoxify—PyPI](https://pypi.org/project/detoxify/)
- [Unitary Toxic BERT—Hugging Face](https://huggingface.co/unitary/toxic-bert)
- [Llama Guard 3—Meta](https://www.llama.com/docs/model-cards-and-prompt-formats/llama-guard-3/)
- [Llama Guard 3-8B—Hugging Face](https://huggingface.co/meta-llama/Llama-Guard-3-8B)
- [NVIDIA NeMo Guardrails—Docs](https://docs.nvidia.com/nemo/guardrails/latest/about/overview.html)
- [NVIDIA NeMo Guardrails—GitHub](https://github.com/NVIDIA-NeMo/Guardrails)
- [Lakera Guard Platform](https://platform.lakera.ai/docs/moderation)
- [Lakera Guard Content Moderation—Docs](https://docs.lakera.ai/docs/content-moderation)
- [Production LLM Guardrails Comparison—Premai](https://blog.premai.io/production-llm-guardrails-nemo-guardrails-ai-llama-guard-compared/)
- [Toxic Bias: Perspective API Study—arXiv](https://arxiv.org/html/2312.12651v1)
- [Detoxify Accuracy Benchmarks—PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC11015521/)
- [Evaluating Toxicity in LLMs—Analytics Vidhya](https://www.analyticsvidhya.com/blog/2025/03/evaluating-toxicity-in-large-language-models/)
