#!/usr/bin/env bash
# scripts/verify-litellm-fallback.sh — LiteLLM fallback chain verification (Wave A1)
#
# Tests that LiteLLM routes each role through its fallback chain when upstream
# providers fail (simulated via invalid API key injection).
#
# Requires:
#   - Docker daemon running
#   - .env.local present (OPENAI_API_KEY and ANTHROPIC_API_KEY must be real)
#   - docker compose v2
#
# Pass criteria (9 checks = 3 roles × 3 providers):
#   1. Gemini primary: each role resolves on Gemini (or SKIP if key is placeholder)
#   2. OpenAI fallback: force Gemini failure (bad key) → each role uses GPT-4o/4o-mini
#   3. Anthropic fallback: force Gemini + OpenAI failure → each role uses Claude
#
# Strategy for forcing failures:
#   - Invalid key approach: pass a bad GEMINI_API_KEY / OPENAI_API_KEY at docker compose up
#   - LiteLLM receives 401 from the provider, which triggers the fallback chain
#   - We inspect response.model to confirm which provider actually served the call
#
# Exit codes: 0 = all checks passed (or expected SKIPs), 1 = any unexpected failure
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT}"

LITELLM_URL="${LITELLM_URL:-http://localhost:4000}"
LITELLM_MASTER_KEY="${LITELLM_MASTER_KEY:-sk-rova-local-master}"
POLL_INTERVAL=3
MAX_WAIT=90

PASS=0
FAIL=0
SKIP=0

log()  { echo "[verify-litellm-fallback] $*"; }
pass() { log "  PASS: $*"; (( PASS++ )) || true; }
fail() { log "  FAIL: $*"; (( FAIL++ )) || true; }
skip() { log "  SKIP: $*"; (( SKIP++ )) || true; }

# ── Load .env.local ────────────────────────────────────────────────────────────
ENV_FILE="${ROOT}/.env.local"
if [[ ! -f "${ENV_FILE}" ]]; then
  ENV_FILE="${ROOT}/.env.example"
  log "No .env.local found — using .env.example"
fi
# Source env file for variable extraction (skip lines with shell-incompatible syntax)
set +u
while IFS='=' read -r key val; do
  [[ "${key}" =~ ^[[:space:]]*# ]] && continue
  [[ -z "${key}" ]] && continue
  # Strip leading/trailing whitespace from key and val
  key="${key// /}"
  val="${val%%#*}"  # strip inline comments
  val="${val%"${val##*[![:space:]]}"}"  # rtrim
  export "${key}=${val}" 2>/dev/null || true
done < "${ENV_FILE}"
set -u

REAL_GEMINI_KEY="${GEMINI_API_KEY:-}"
REAL_OPENAI_KEY="${OPENAI_API_KEY:-}"
REAL_ANTHROPIC_KEY="${ANTHROPIC_API_KEY:-}"
REAL_LITELLM_KEY="${LITELLM_MASTER_KEY:-sk-rova-local-master}"

# Detect placeholder keys
GEMINI_IS_PLACEHOLDER=false
OPENAI_IS_PLACEHOLDER=false
ANTHROPIC_IS_PLACEHOLDER=false
if [[ "${REAL_GEMINI_KEY}" == "your_gemini_api_key" ]] || [[ -z "${REAL_GEMINI_KEY}" ]]; then
  GEMINI_IS_PLACEHOLDER=true
fi
if [[ -z "${REAL_OPENAI_KEY}" ]] || [[ "${REAL_OPENAI_KEY}" == "your_openai_api_key" ]]; then
  OPENAI_IS_PLACEHOLDER=true
fi
if [[ -z "${REAL_ANTHROPIC_KEY}" ]] || [[ "${REAL_ANTHROPIC_KEY}" == "your_anthropic_api_key" ]]; then
  ANTHROPIC_IS_PLACEHOLDER=true
fi

log "Key status:"
log "  GEMINI_API_KEY:    $( ${GEMINI_IS_PLACEHOLDER} && echo 'PLACEHOLDER (Gemini checks will SKIP)' || echo 'set' )"
log "  OPENAI_API_KEY:    $( ${OPENAI_IS_PLACEHOLDER} && echo 'NOT SET (OpenAI checks will SKIP)' || echo 'set' )"
log "  ANTHROPIC_API_KEY: $( ${ANTHROPIC_IS_PLACEHOLDER} && echo 'NOT SET (Anthropic checks will SKIP)' || echo 'set' )"

# ── Helper: wait for LiteLLM to be ready ──────────────────────────────────────
wait_for_litellm() {
  local url="$1"
  local deadline=$(( $(date +%s) + MAX_WAIT ))
  log "Waiting for LiteLLM at ${url}/health/liveliness ..."
  while true; do
    if curl -sf --max-time 5 "${url}/health/liveliness" > /dev/null 2>&1; then
      log "LiteLLM is ready"
      return 0
    fi
    if (( $(date +%s) >= deadline )); then
      log "FATAL: LiteLLM did not become ready within ${MAX_WAIT}s"
      exit 1
    fi
    sleep "${POLL_INTERVAL}"
  done
}

# ── Helper: send a chat completion request and return the actual model used ────
# Returns: the model string from the response (reflects which provider served it)
call_role() {
  local role="$1"
  local base_url="$2"
  local api_key="$3"

  local response
  # Note: -s (silent) without -f so that HTTP 4xx/5xx bodies are still returned
  # and parsed. -f would make curl return empty string on any non-2xx status.
  response=$(curl -s --max-time 35 \
    -X POST "${base_url}/v1/chat/completions" \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer ${api_key}" \
    -H "x-rova-run-id: verify-$(date +%s)-${RANDOM}" \
    -H "x-rova-user-id: verify-user-001" \
    -H "x-rova-role: ${role}" \
    -d "{
      \"model\": \"${role}\",
      \"messages\": [{\"role\": \"user\", \"content\": \"Reply with only the word: pong\"}],
      \"max_tokens\": 10,
      \"temperature\": 0
    }" 2>&1) || true

  if [[ -z "${response}" ]]; then
    echo "ERROR:no_response"
    return
  fi

  # Extract model field from response JSON
  local model_used
  model_used=$(echo "${response}" | python3 -c "
import sys, json
try:
    d = json.load(sys.stdin)
    # LiteLLM puts actual model in response.model
    print(d.get('model', 'unknown'))
except Exception as e:
    print(f'ERROR:{e}')
" 2>/dev/null || echo "ERROR:parse_failed")

  echo "${model_used}"
}

# ── Helper: start LiteLLM with specific env overrides ─────────────────────────
start_litellm() {
  local gemini_key="$1"
  local openai_key="$2"
  local anthropic_key="$3"

  log "Starting LiteLLM (gemini=${gemini_key:0:8}..., openai=${openai_key:0:8}..., anthropic=${anthropic_key:0:8}...)"

  # Stop any running litellm container
  docker compose \
    --project-directory "${ROOT}" \
    stop litellm 2>/dev/null || true
  docker compose \
    --project-directory "${ROOT}" \
    rm -f litellm 2>/dev/null || true

  # Start with overridden keys
  GEMINI_API_KEY="${gemini_key}" \
  OPENAI_API_KEY="${openai_key}" \
  ANTHROPIC_API_KEY="${anthropic_key}" \
  LITELLM_MASTER_KEY="${REAL_LITELLM_KEY}" \
    docker compose \
      --project-directory "${ROOT}" \
      --env-file "${ENV_FILE}" \
      up -d litellm redis 2>&1 | tail -5

  wait_for_litellm "${LITELLM_URL}"
}

# ── Helper: check model string contains expected provider substring ────────────
check_provider() {
  local role="$1"
  local actual_model="$2"
  local expected_provider="$3"  # "gemini", "gpt-4o", "claude"

  if [[ "${actual_model}" == ERROR* ]]; then
    fail "${role} — expected ${expected_provider} but got error: ${actual_model}"
    return
  fi

  if echo "${actual_model}" | grep -qi "${expected_provider}"; then
    pass "${role} → ${actual_model} (contains '${expected_provider}')"
  else
    fail "${role} — expected provider '${expected_provider}' but got model: ${actual_model}"
  fi
}

# =============================================================================
# SCENARIO 1: Normal — all keys valid (Gemini should serve as primary)
# =============================================================================
log ""
log "════════════════════════════════════════════════════════════"
log "Scenario 1: Gemini primary (all keys valid)"
log "════════════════════════════════════════════════════════════"

if ${GEMINI_IS_PLACEHOLDER}; then
  log "GEMINI_API_KEY is placeholder — skipping Gemini-primary checks (3 SKIPs)"
  skip "rova-plan    Gemini primary (GEMINI_API_KEY not set)"
  skip "rova-exec    Gemini primary (GEMINI_API_KEY not set)"
  skip "rova-classify Gemini primary (GEMINI_API_KEY not set)"
else
  start_litellm "${REAL_GEMINI_KEY}" "${REAL_OPENAI_KEY}" "${REAL_ANTHROPIC_KEY}"

  for role in rova-plan rova-exec rova-classify; do
    model=$(call_role "${role}" "${LITELLM_URL}" "${REAL_LITELLM_KEY}")
    check_provider "${role}" "${model}" "gemini"
  done
fi

# =============================================================================
# SCENARIO 2: Gemini fails — OpenAI should be used as fallback-1
# =============================================================================
log ""
log "════════════════════════════════════════════════════════════"
log "Scenario 2: Gemini failure → OpenAI fallback"
log "════════════════════════════════════════════════════════════"

INVALID_KEY="sk-invalid-key-synthetic-5xx-test-$(date +%s)"

if ${OPENAI_IS_PLACEHOLDER}; then
  log "OPENAI_API_KEY not set — skipping OpenAI fallback checks (3 SKIPs)"
  skip "rova-plan    OpenAI fallback (OPENAI_API_KEY not set)"
  skip "rova-exec    OpenAI fallback (OPENAI_API_KEY not set)"
  skip "rova-classify OpenAI fallback (OPENAI_API_KEY not set)"
else
  start_litellm "${INVALID_KEY}" "${REAL_OPENAI_KEY}" "${REAL_ANTHROPIC_KEY}"

  for role in rova-plan rova-exec rova-classify; do
    model=$(call_role "${role}" "${LITELLM_URL}" "${REAL_LITELLM_KEY}")
    check_provider "${role}" "${model}" "gpt-4o"
  done
fi

# =============================================================================
# SCENARIO 3: Gemini + OpenAI fail — Anthropic should be used as fallback-2
# =============================================================================
log ""
log "════════════════════════════════════════════════════════════"
log "Scenario 3: Gemini + OpenAI failure → Anthropic fallback"
log "════════════════════════════════════════════════════════════"

if ${ANTHROPIC_IS_PLACEHOLDER}; then
  log "ANTHROPIC_API_KEY is placeholder — skipping Anthropic fallback checks (3 SKIPs)"
  skip "rova-plan    Anthropic fallback (ANTHROPIC_API_KEY not set)"
  skip "rova-exec    Anthropic fallback (ANTHROPIC_API_KEY not set)"
  skip "rova-classify Anthropic fallback (ANTHROPIC_API_KEY not set)"
else
  start_litellm "${INVALID_KEY}" "${INVALID_KEY}" "${REAL_ANTHROPIC_KEY}"

  for role in rova-plan rova-exec rova-classify; do
    model=$(call_role "${role}" "${LITELLM_URL}" "${REAL_LITELLM_KEY}")
    check_provider "${role}" "${model}" "claude"
  done
fi

# =============================================================================
# Results
# =============================================================================
TOTAL=$(( PASS + FAIL + SKIP ))
log ""
log "════════════════════════════════════════════════════════════"
log "Results: ${PASS} PASS / ${FAIL} FAIL / ${SKIP} SKIP (of ${TOTAL} checks)"
log "════════════════════════════════════════════════════════════"

if [[ ${FAIL} -gt 0 ]]; then
  log "FAILED: ${FAIL} check(s) did not route to the expected provider."
  log "See output above for details."
  exit 1
fi

if [[ ${SKIP} -gt 0 ]]; then
  log "WARNING: ${SKIP} check(s) were skipped due to missing/placeholder API keys."
  log "Set GEMINI_API_KEY and OPENAI_API_KEY in .env.local to run all 9 checks."
fi

log "PASSED: All ${PASS} executed checks routed correctly."
exit 0
