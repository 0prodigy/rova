SHELL := /bin/bash
.DEFAULT_GOAL := help

ROOT := $(shell pwd)
APP_DIR := $(ROOT)/app
AGENT_DIR := $(ROOT)/rova-agent
LOG_DIR := $(ROOT)/.dev-logs
VENV := $(AGENT_DIR)/.venv
PY := $(VENV)/bin/python
PIP := $(VENV)/bin/pip
UVICORN := $(VENV)/bin/uvicorn

# ─── colours ────────────────────────────────────────────────────────────
CYAN := \033[36m
GREEN := \033[32m
YELLOW := \033[33m
RED := \033[31m
RESET := \033[0m

.PHONY: help setup setup-app setup-agent migrate link \
        dev dev-app dev-agent dev-inngest stop logs \
        open check env-check build test-e2e clean

help:  ## show this help
	@printf "\n$(CYAN)Rova dev commands$(RESET)\n\n"
	@awk 'BEGIN{FS=":.*?## "}; /^[a-zA-Z_-]+:.*?## / {printf "  $(GREEN)%-18s$(RESET) %s\n", $$1, $$2}' $(MAKEFILE_LIST)
	@printf "\nTypical flow:\n  1. make setup    # install deps\n  2. edit rova-agent/.env (DB password, GEMINI key)\n  3. make migrate  # push Supabase migrations (already done)\n  4. make dev      # run Next.js + rova-agent (+ inngest) and open browser\n\n"

# ─── setup ──────────────────────────────────────────────────────────────

setup: setup-app setup-agent  ## install everything (npm + python venv)

setup-app:  ## npm install for Next.js app
	@printf "$(CYAN)→ installing Next.js deps$(RESET)\n"
	cd $(APP_DIR) && npm install

setup-agent:  ## create rova-agent venv + pip install
	@printf "$(CYAN)→ creating Python venv at $(VENV)$(RESET)\n"
	@test -d $(VENV) || python3 -m venv $(VENV)
	@printf "$(CYAN)→ upgrading pip$(RESET)\n"
	$(PIP) install --upgrade pip wheel
	@printf "$(CYAN)→ installing rova-agent$(RESET)\n"
	$(PIP) install -e $(AGENT_DIR)

# ─── database migrations ────────────────────────────────────────────────

link:  ## link local supabase to the remote project
	supabase link --project-ref <project-ref>

migrate:  ## apply migrations 005–017 to the linked Supabase DB
	@printf "$(CYAN)→ supabase db push$(RESET)\n"
	supabase db push --linked --include-all

# ─── env sanity ─────────────────────────────────────────────────────────

env-check:  ## check required env vars are filled
	@printf "$(CYAN)→ checking rova-agent/.env$(RESET)\n"
	@test -f $(AGENT_DIR)/.env || (printf "$(RED)missing $(AGENT_DIR)/.env — run 'make setup-agent' first$(RESET)\n" && exit 1)
	@grep -qE '^SUPABASE_DB_URL=postgres(ql)?://' $(AGENT_DIR)/.env || (printf "$(RED)SUPABASE_DB_URL missing in $(AGENT_DIR)/.env$(RESET)\n" && exit 1)
	@grep -q 'REPLACE_WITH_DB_PASSWORD' $(AGENT_DIR)/.env && (printf "$(RED)REPLACE_WITH_DB_PASSWORD still present in $(AGENT_DIR)/.env — edit the file$(RESET)\n" && exit 1) || true
	@grep -qE '^GEMINI_API_KEY=[A-Za-z0-9]+' $(AGENT_DIR)/.env || printf "$(YELLOW)⚠ GEMINI_API_KEY looks unset in $(AGENT_DIR)/.env (LLM calls will fail)$(RESET)\n"
	@printf "$(GREEN)✓ env looks plausible$(RESET)\n"

# ─── dev runners ────────────────────────────────────────────────────────

$(LOG_DIR):
	@mkdir -p $(LOG_DIR)

dev: $(LOG_DIR) env-check  ## start Next.js + rova-agent (+ inngest if present) and open browser
	@printf "$(CYAN)→ launching services (logs in $(LOG_DIR)/)$(RESET)\n"
	@$(MAKE) --no-print-directory _spawn-all
	@sleep 3
	@$(MAKE) --no-print-directory open
	@printf "\n$(GREEN)services running$(RESET) — use $(YELLOW)make stop$(RESET) to kill or $(YELLOW)make logs$(RESET) to tail\n"

_spawn-all: _kill-stale
	@$(MAKE) --no-print-directory _spawn-agent
	@$(MAKE) --no-print-directory _spawn-app
	@$(MAKE) --no-print-directory _spawn-inngest-best-effort

_kill-stale:
	@for p in 3000 8000 8288; do \
	  pid=$$(lsof -ti:$$p 2>/dev/null); \
	  if [ -n "$$pid" ]; then printf "$(YELLOW)killing stale pid $$pid on port $$p$(RESET)\n"; kill -9 $$pid 2>/dev/null || true; fi; \
	done

_spawn-agent:
	@cd $(AGENT_DIR) && nohup $(UVICORN) rova_agent.main:app --host 0.0.0.0 --port 8000 --reload --loop asyncio > $(LOG_DIR)/agent.log 2>&1 & echo $$! > $(LOG_DIR)/agent.pid
	@printf "$(GREEN)✓ rova-agent$(RESET) → http://localhost:8000  (log: $(LOG_DIR)/agent.log)\n"

_spawn-app:
	@cd $(APP_DIR) && nohup npm run dev > $(LOG_DIR)/app.log 2>&1 & echo $$! > $(LOG_DIR)/app.pid
	@printf "$(GREEN)✓ next.js$(RESET)    → http://localhost:3000 (log: $(LOG_DIR)/app.log)\n"

_spawn-inngest-best-effort:
	@if command -v npx >/dev/null 2>&1; then \
	  nohup npx --yes inngest-cli@latest dev -u http://localhost:8000/api/inngest > $(LOG_DIR)/inngest.log 2>&1 & echo $$! > $(LOG_DIR)/inngest.pid; \
	  printf "$(GREEN)✓ inngest-dev$(RESET) → http://localhost:8288 (log: $(LOG_DIR)/inngest.log)\n"; \
	else \
	  printf "$(YELLOW)⚠ npx not found; skipping inngest-cli dev. Approvals won't resume the agent loop until you start it.$(RESET)\n"; \
	fi

dev-app: _kill-stale $(LOG_DIR) _spawn-app  ## start only Next.js
	@printf "$(GREEN)ready$(RESET) at http://localhost:3000\n"

dev-agent: _kill-stale $(LOG_DIR) _spawn-agent  ## start only rova-agent
	@printf "$(GREEN)ready$(RESET) at http://localhost:8000 (health: http://localhost:8000/health)\n"

dev-inngest: $(LOG_DIR)  ## start only Inngest dev server
	@$(MAKE) --no-print-directory _spawn-inngest-best-effort

stop:  ## kill Next.js, rova-agent, inngest-dev
	@for svc in agent app inngest; do \
	  if [ -f $(LOG_DIR)/$$svc.pid ]; then \
	    pid=$$(cat $(LOG_DIR)/$$svc.pid); \
	    if kill -0 $$pid 2>/dev/null; then kill $$pid && printf "$(YELLOW)stopped $$svc (pid $$pid)$(RESET)\n"; fi; \
	    rm -f $(LOG_DIR)/$$svc.pid; \
	  fi; \
	done
	@for p in 3000 8000 8288; do \
	  pid=$$(lsof -ti:$$p 2>/dev/null); \
	  if [ -n "$$pid" ]; then kill -9 $$pid 2>/dev/null && printf "$(YELLOW)cleaned port $$p (pid $$pid)$(RESET)\n"; fi; \
	done

logs:  ## tail all dev logs (ctrl-c to stop tailing)
	@test -d $(LOG_DIR) || (printf "no logs yet — run 'make dev' first\n" && exit 1)
	@tail -F $(LOG_DIR)/*.log

open:  ## open the app in the default browser
	@open http://localhost:3000 2>/dev/null || xdg-open http://localhost:3000 2>/dev/null || printf "open http://localhost:3000 manually\n"

check:  ## quick: lint + build Next.js + python import smoke
	cd $(APP_DIR) && npm run lint && npm run build
	$(PY) -c "import rova_agent.main; print('rova_agent imports ok')"

build:  ## production build of Next.js
	cd $(APP_DIR) && npm run build

test-e2e:  ## run Playwright E2E suite
	cd $(APP_DIR) && npx playwright test

clean:  ## remove logs + Next build + Python caches
	rm -rf $(LOG_DIR) $(APP_DIR)/.next
	find $(AGENT_DIR) -type d \( -name "__pycache__" -o -name ".pytest_cache" -o -name ".ruff_cache" \) -exec rm -rf {} + 2>/dev/null || true
	@printf "$(GREEN)✓ cleaned$(RESET)\n"
