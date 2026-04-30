SHELL := /bin/bash
.DEFAULT_GOAL := help

ROOT := $(shell pwd)
APP_DIR := $(ROOT)/app
AGENT_DIR := $(ROOT)/rova-agent
SCRIPTS := $(ROOT)/scripts
LOG_DIR := $(ROOT)/.dev-logs

# ─── colours ────────────────────────────────────────────────────────────
CYAN   := \033[36m
GREEN  := \033[32m
YELLOW := \033[33m
RED    := \033[31m
BOLD   := \033[1m
RESET  := \033[0m

.PHONY: help \
        up down restart ps logs logs-agent logs-web logs-litellm logs-langfuse build images \
        run-user-flow e2e smoke \
        sb-start sb-stop sb-status sb-reset migrate migrate-local seed \
        test test-agent test-web lint build-web \
        bare-agent bare-web bare-stop bare-logs bare-logs-agent bare-logs-web \
        cloud-dev cloud-stop cloud-restart cloud-status cloud-logs cloud-logs-agent cloud-logs-web \
        cloud-ingest cloud-match cloud-litellm cloud-litellm-stop \
        dev dev-stop stop status health goal \
        clean nuke doctor

# ─── help ───────────────────────────────────────────────────────────────

help:  ## show this help
	@printf "\n$(BOLD)$(CYAN)Rova — post-pivot dev commands$(RESET)\n"
	@printf "$(BOLD)Core-path: LLM key + OSS self-host. Core invariant above all.$(RESET)\n\n"
	@printf "$(BOLD)Canonical flow (Docker + Supabase-local):$(RESET)\n"
	@awk 'BEGIN{FS=":.*?## "}; /^[a-zA-Z_-]+:.*?## \[canonical\] / {sub(/\[canonical\] /, "", $$2); printf "  $(GREEN)%-16s$(RESET) %s\n", $$1, $$2}' $(MAKEFILE_LIST)
	@printf "\n$(BOLD)Database (Supabase local):$(RESET)\n"
	@awk 'BEGIN{FS=":.*?## "}; /^[a-zA-Z_-]+:.*?## \[db\] / {sub(/\[db\] /, "", $$2); printf "  $(GREEN)%-16s$(RESET) %s\n", $$1, $$2}' $(MAKEFILE_LIST)
	@printf "\n$(BOLD)Test / build / lint:$(RESET)\n"
	@awk 'BEGIN{FS=":.*?## "}; /^[a-zA-Z_-]+:.*?## \[check\] / {sub(/\[check\] /, "", $$2); printf "  $(GREEN)%-16s$(RESET) %s\n", $$1, $$2}' $(MAKEFILE_LIST)
	@printf "\n$(BOLD)Bare-metal dev (fast single-service iteration, skips Docker):$(RESET)\n"
	@awk 'BEGIN{FS=":.*?## "}; /^[a-zA-Z_-]+:.*?## \[bare\] / {sub(/\[bare\] /, "", $$2); printf "  $(GREEN)%-16s$(RESET) %s\n", $$1, $$2}' $(MAKEFILE_LIST)
	@printf "\n$(BOLD)Cloud-DB dev (cloud Supabase + bare-metal agent + web, no docker):$(RESET)\n"
	@awk 'BEGIN{FS=":.*?## "}; /^[a-zA-Z_-]+:.*?## \[cloud\] / {sub(/\[cloud\] /, "", $$2); printf "  $(GREEN)%-20s$(RESET) %s\n", $$1, $$2}' $(MAKEFILE_LIST)
	@printf "\n$(BOLD)Ops:$(RESET)\n"
	@awk 'BEGIN{FS=":.*?## "}; /^[a-zA-Z_-]+:.*?## \[ops\] / {sub(/\[ops\] /, "", $$2); printf "  $(GREEN)%-16s$(RESET) %s\n", $$1, $$2}' $(MAKEFILE_LIST)
	@printf "\n$(BOLD)Typical first run:$(RESET)\n"
	@printf "  cp .env.example .env.local   # edit, set ANTHROPIC_API_KEY or OPENAI_API_KEY\n"
	@printf "  make doctor                  # check tooling\n"
	@printf "  make run-user-flow           # full E2E: supabase + docker stack + smoke goal\n\n"

# ─── canonical docker-compose flow ──────────────────────────────────────

up: ## [canonical] start core-OSS docker-compose stack (supabase + all services)
	$(SCRIPTS)/dev-up.sh

down: ## [canonical] stop core-OSS docker-compose stack
	$(SCRIPTS)/dev-down.sh

restart: down up ## [canonical] down + up

ps: ## [canonical] docker compose ps
	docker compose ps

logs: ## [canonical] tail all docker compose logs (ctrl-c to exit)
	docker compose logs -f

logs-agent: ## [canonical] tail rova-agent logs only
	docker compose logs -f rova-agent

logs-web: ## [canonical] tail rova-web logs only
	docker compose logs -f rova-web

logs-litellm: ## [canonical] tail litellm logs only
	docker compose logs -f litellm

logs-langfuse: ## [canonical] tail langfuse (web+worker) logs
	docker compose logs -f langfuse-web langfuse-worker

build: ## [canonical] build all deployable images (calls scripts/build.sh)
	$(SCRIPTS)/build.sh

images: ## [canonical] list local rova images
	@docker image ls --filter reference='rova-*' --format 'table {{.Repository}}\t{{.Tag}}\t{{.Size}}\t{{.CreatedSince}}'

run-user-flow: ## [canonical] full E2E: supabase up + compose up + migrate + seed + smoke goal + teardown
	$(SCRIPTS)/run-user-flow.sh

e2e: run-user-flow ## [canonical] alias for run-user-flow

smoke: ## [canonical] POST /goal smoke (requires stack already up via `make up`)
	@curl -fsS -X POST http://localhost:8000/goal \
	  -H 'content-type: application/json' \
	  -d '{"user_id":"00000000-0000-0000-0000-000000000001","prompt":"smoke goal from makefile"}' \
	  | python3 -m json.tool

# ─── supabase local ────────────────────────────────────────────────────

sb-start: ## [db] supabase start (local stack on ports 54321-54324)
	supabase start

sb-stop: ## [db] supabase stop
	supabase stop

sb-status: ## [db] supabase status (shows local URLs + keys)
	supabase status

sb-reset: ## [db] supabase db reset --no-seed (re-applies all migrations)
	supabase db reset --no-seed

migrate: sb-reset ## [db] alias for sb-reset

migrate-local: ## [db] apply all supabase/migrations/*.sql to local docker DB (idempotent)
	@if docker ps --format '{{.Names}}' | grep -q supabase_db_social-agent; then \
	  CONTINUE_ON_ERROR=1 DATABASE_URL='postgresql://postgres:postgres@localhost:54322/postgres' \
	    bash $(SCRIPTS)/db/apply-local-migrations.sh; \
	else \
	  printf "$(YELLOW)supabase_db_social-agent container not running — start it with `make sb-start` or `make dev`$(RESET)\n"; \
	  exit 1; \
	fi

seed: ## [db] seed deterministic test user (via scripts/seed-test-user.sh)
	$(SCRIPTS)/seed-test-user.sh

# ─── test / build / lint ───────────────────────────────────────────────

test-agent: ## [check] pytest in rova-agent
	cd $(AGENT_DIR) && uv run pytest -q

test-web: ## [check] npm run build in app (build = type-check + compile)
	cd $(APP_DIR) && npm run build

test: test-agent test-web ## [check] run all tests

lint: ## [check] lint both services (non-fatal — see T-BACKLOG-001 for legacy errors)
	@cd $(APP_DIR) && npm run lint || true
	@cd $(AGENT_DIR) && uv run ruff check . || true

build-web: ## [check] build next.js app
	cd $(APP_DIR) && npm run build

# ─── bare-metal dev (no Docker) ────────────────────────────────────────

$(LOG_DIR):
	@mkdir -p $(LOG_DIR)

bare-agent: $(LOG_DIR) ## [bare] run rova-agent locally (uvicorn on :8000, no Docker)
	@pid=$$(lsof -ti:8000 2>/dev/null); [ -n "$$pid" ] && kill -9 $$pid 2>/dev/null || true
	@cd $(AGENT_DIR) && nohup uv run uvicorn rova_agent.main:app --host 0.0.0.0 --port 8000 --reload > $(LOG_DIR)/agent.log 2>&1 & echo $$! > $(LOG_DIR)/agent.pid
	@printf "$(GREEN)✓ rova-agent$(RESET) → http://localhost:8000  (log: $(LOG_DIR)/agent.log)\n"
	@printf "  health: $$(sleep 2; curl -s http://localhost:8000/health 2>/dev/null || echo 'not yet')\n"

bare-web: $(LOG_DIR) ## [bare] run Next.js locally (npm dev on :3000, no Docker)
	@pid=$$(lsof -ti:3000 2>/dev/null); [ -n "$$pid" ] && kill -9 $$pid 2>/dev/null || true
	@cd $(APP_DIR) && nohup npm run dev > $(LOG_DIR)/app.log 2>&1 & echo $$! > $(LOG_DIR)/app.pid
	@printf "$(GREEN)✓ next.js$(RESET)    → http://localhost:3000 (log: $(LOG_DIR)/app.log)\n"

bare-stop: ## [bare] stop bare-metal dev processes (agent + web)
	@for svc in agent app; do \
	  if [ -f $(LOG_DIR)/$$svc.pid ]; then \
	    pid=$$(cat $(LOG_DIR)/$$svc.pid); \
	    if kill -0 $$pid 2>/dev/null; then kill $$pid && printf "$(YELLOW)stopped $$svc (pid $$pid)$(RESET)\n"; fi; \
	    rm -f $(LOG_DIR)/$$svc.pid; \
	  fi; \
	done
	@for p in 3000 8000; do \
	  pid=$$(lsof -ti:$$p 2>/dev/null); \
	  if [ -n "$$pid" ]; then kill -9 $$pid 2>/dev/null && printf "$(YELLOW)cleaned port $$p (pid $$pid)$(RESET)\n"; fi; \
	done

bare-logs: ## [bare] tail bare-metal dev logs (agent + web)
	@test -d $(LOG_DIR) || (printf "no logs yet\n" && exit 1)
	@tail -F $(LOG_DIR)/*.log

bare-logs-agent: ## [bare] tail rova-agent log only
	@test -f $(LOG_DIR)/agent.log || (printf "agent not running\n" && exit 1)
	@tail -F $(LOG_DIR)/agent.log

bare-logs-web: ## [bare] tail next.js log only
	@test -f $(LOG_DIR)/app.log || (printf "web not running\n" && exit 1)
	@tail -F $(LOG_DIR)/app.log

# ─── cloud dev mode (recommended): cloud Supabase + bare-metal agent+web ─
# Use when:  app/.env.local + rova-agent/.env.local point at cloud Supabase.
# What runs: Next.js on :3000, rova-agent on :8000. Nothing in docker.
# Optional:  litellm + inngest dev as Python processes (see `cloud-litellm`).

cloud-dev: $(LOG_DIR) ## [cloud] start agent + web bare-metal (cloud DB, no docker)
	@printf "$(CYAN)1/3 stopping any existing processes on :3000 and :8000...$(RESET)\n"
	@for p in 3000 8000; do \
	  pid=$$(lsof -ti:$$p 2>/dev/null); \
	  [ -n "$$pid" ] && kill -9 $$pid 2>/dev/null || true; \
	done
	@printf "$(CYAN)2/3 starting rova-agent on :8000...$(RESET)\n"
	@cd $(AGENT_DIR) && nohup uv run uvicorn rova_agent.main:app --host 0.0.0.0 --port 8000 --reload > $(LOG_DIR)/agent.log 2>&1 & echo $$! > $(LOG_DIR)/agent.pid
	@printf "$(CYAN)3/3 starting next.js on :3000...$(RESET)\n"
	@cd $(APP_DIR) && nohup npm run dev > $(LOG_DIR)/app.log 2>&1 & echo $$! > $(LOG_DIR)/app.pid
	@printf "$(YELLOW)waiting for health (~10s)...$(RESET)\n"
	@for i in 1 2 3 4 5 6 7 8 9 10; do \
	  agent_ok=$$(curl -fsS --max-time 1 http://localhost:8000/health 2>/dev/null | grep -c '"ok"' || echo 0); \
	  web_ok=$$(curl -fsS --max-time 1 http://localhost:3000/api/health 2>/dev/null | grep -c '"ok"' || echo 0); \
	  if [ "$$agent_ok" = "1" ] && [ "$$web_ok" = "1" ]; then break; fi; \
	  sleep 1; \
	done
	@$(MAKE) --no-print-directory cloud-status

cloud-stop: ## [cloud] stop agent + web bare-metal
	@for svc in agent app; do \
	  if [ -f $(LOG_DIR)/$$svc.pid ]; then \
	    pid=$$(cat $(LOG_DIR)/$$svc.pid); \
	    if kill -0 $$pid 2>/dev/null; then kill $$pid && printf "$(YELLOW)stopped $$svc (pid $$pid)$(RESET)\n"; fi; \
	    rm -f $(LOG_DIR)/$$svc.pid; \
	  fi; \
	done
	@for p in 3000 8000; do \
	  pid=$$(lsof -ti:$$p 2>/dev/null); \
	  if [ -n "$$pid" ]; then kill -9 $$pid 2>/dev/null && printf "$(YELLOW)cleaned port $$p (pid $$pid)$(RESET)\n"; fi; \
	done
	@printf "$(GREEN)✓ cloud-dev stopped$(RESET)\n"

cloud-restart: cloud-stop cloud-dev ## [cloud] stop + start agent + web

cloud-status: ## [cloud] check :3000 and :8000 listening + DB-connected
	@printf "$(BOLD)$(CYAN)── Cloud-dev status ──$(RESET)\n"
	@for entry in "rova-agent:8000:/health" "next.js:3000:/api/health"; do \
	  name=$${entry%%:*}; rest=$${entry#*:}; port=$${rest%%:*}; path=$${rest##*:}; \
	  body=$$(curl -fsS --max-time 2 "http://localhost:$$port$$path" 2>/dev/null || true); \
	  if [ -n "$$body" ]; then \
	    printf "  $(GREEN)●$(RESET) %-12s :%s  $(GREEN)%.60s$(RESET)\n" "$$name" "$$port" "$$body"; \
	  else \
	    printf "  $(RED)○$(RESET) %-12s :%s  $(RED)not responding$(RESET)\n" "$$name" "$$port"; \
	  fi; \
	done
	@printf "\n  logs: $(LOG_DIR)/agent.log + $(LOG_DIR)/app.log\n"
	@printf "  tail: $(BOLD)make cloud-logs$(RESET)  |  open: http://localhost:3000\n"

cloud-logs: ## [cloud] tail both rova-agent + next.js logs
	@test -d $(LOG_DIR) || (printf "no logs yet — run 'make cloud-dev' first\n" && exit 1)
	@tail -F $(LOG_DIR)/agent.log $(LOG_DIR)/app.log

cloud-logs-agent: ## [cloud] tail rova-agent only
	@test -f $(LOG_DIR)/agent.log || (printf "agent not running\n" && exit 1)
	@tail -F $(LOG_DIR)/agent.log

cloud-logs-web: ## [cloud] tail next.js only
	@test -f $(LOG_DIR)/app.log || (printf "web not running\n" && exit 1)
	@tail -F $(LOG_DIR)/app.log

cloud-ingest: ## [cloud] POST /api/jobs/ingest — pulls real jobs from Greenhouse + Lever into cloud DB
	@printf "$(CYAN)hitting /api/jobs/ingest (cloud DB, ~15-30s)...$(RESET)\n"
	@resp=$$(curl -fsS --max-time 300 -X POST http://localhost:3000/api/jobs/ingest -H 'Content-Type: application/json' -d '{}' 2>&1); \
	  if [ -z "$$resp" ]; then \
	    printf "$(RED)ingest failed — is next.js running on :3000?$(RESET)\n"; exit 1; \
	  fi; \
	  printf "  $(GREEN)response:$(RESET) $$resp\n" | head -c 800; printf "\n"

cloud-match: ## [cloud] POST /api/jobright/match — score user's primary resume against jobs (needs LiteLLM up)
	@printf "$(CYAN)hitting /api/jobright/match (LLM scoring, ~60s for 100 jobs)...$(RESET)\n"
	@curl -fsS --max-time 300 -X POST http://localhost:3000/api/jobright/match \
	  -H 'Content-Type: application/json' -d '{}' \
	  || printf "$(RED)match failed — is LiteLLM proxy up on :4000?$(RESET)\n"

cloud-litellm: $(LOG_DIR) ## [cloud] start LiteLLM proxy as Python process on :4000 (no docker)
	@pid=$$(lsof -ti:4000 2>/dev/null); [ -n "$$pid" ] && kill -9 $$pid 2>/dev/null || true
	@cd $(AGENT_DIR) && (uv run python -c "import litellm.proxy" 2>/dev/null || (printf "$(YELLOW)installing litellm[proxy] into rova-agent venv…$(RESET)\n" && uv pip install -q 'litellm[proxy]' 2>&1 | tail -3))
	@cd $(AGENT_DIR) && nohup uv run litellm --config $(ROOT)/infra/litellm/config.yaml --port 4000 > $(LOG_DIR)/litellm.log 2>&1 & echo $$! > $(LOG_DIR)/litellm.pid
	@sleep 5 && printf "$(GREEN)✓ litellm$(RESET)    → http://localhost:4000 (log: $(LOG_DIR)/litellm.log)\n"
	@printf "  health: $$(curl -fsS --max-time 2 http://localhost:4000/health/liveliness 2>/dev/null || echo 'starting — check log: tail -F $(LOG_DIR)/litellm.log')\n"

cloud-litellm-stop: ## [cloud] stop LiteLLM proxy
	@if [ -f $(LOG_DIR)/litellm.pid ]; then \
	  pid=$$(cat $(LOG_DIR)/litellm.pid); \
	  kill $$pid 2>/dev/null && printf "$(YELLOW)stopped litellm$(RESET)\n" || true; \
	  rm -f $(LOG_DIR)/litellm.pid; \
	fi
	@pid=$$(lsof -ti:4000 2>/dev/null); [ -n "$$pid" ] && kill -9 $$pid 2>/dev/null && printf "$(YELLOW)cleaned port 4000$(RESET)\n" || true

# ─── dev mode (recommended): DB+LiteLLM in Docker, agent+web bare-metal ─

dev: ## [bare] start dev stack: DB + LiteLLM in Docker, agent + web bare-metal (hot reload)
	@printf "$(CYAN)1/4 ensuring Docker stack (DB + LiteLLM + Inngest + Langfuse)...$(RESET)\n"
	@docker compose -f docker-compose-supabase-free.yml up -d supabase-db litellm inngest langfuse-web langfuse-worker langfuse-postgres langfuse-redis langfuse-clickhouse langfuse-minio otel-collector envoy-egress 2>/dev/null || \
	  docker compose up -d supabase_db_social-agent rova-free-litellm rova-free-inngest 2>/dev/null || true
	@printf "$(CYAN)2/4 applying migrations to local DB...$(RESET)\n"
	@$(MAKE) --no-print-directory migrate-local
	@printf "$(CYAN)3/4 starting rova-agent bare-metal on :8000...$(RESET)\n"
	@$(MAKE) --no-print-directory bare-agent
	@printf "$(CYAN)4/4 starting next.js bare-metal on :3000...$(RESET)\n"
	@$(MAKE) --no-print-directory bare-web
	@sleep 3
	@$(MAKE) --no-print-directory health

dev-stop: bare-stop ## [bare] stop dev mode (alias for bare-stop)

stop: ## [ops] stop everything (bare-metal + docker compose)
	@$(MAKE) --no-print-directory bare-stop
	@-docker compose down 2>/dev/null
	@printf "$(GREEN)✓ all stopped$(RESET)\n"

# ─── status / health / goal ───────────────────────────────────────────────

status: ## [ops] one-page summary: ports, containers, processes
	@printf "$(BOLD)$(CYAN)── Services ──$(RESET)\n"
	@for entry in "next.js:3000" "rova-agent:8000" "litellm:4000" "supabase_db:54322" "langfuse:3002" "inngest:8288"; do \
	  name=$${entry%%:*}; port=$${entry##*:}; \
	  if lsof -i:$$port -P -sTCP:LISTEN >/dev/null 2>&1; then \
	    printf "  $(GREEN)●$(RESET) %-15s :%s\n" "$$name" "$$port"; \
	  else \
	    printf "  $(RED)○$(RESET) %-15s :%s  (not listening)\n" "$$name" "$$port"; \
	  fi; \
	done
	@printf "\n$(BOLD)$(CYAN)── Docker (rova-* + supabase_*) ──$(RESET)\n"
	@docker ps --filter 'name=rova-' --filter 'name=supabase_' --format 'table {{.Names}}\t{{.Status}}' 2>/dev/null | head -20 || printf "  docker not running\n"
	@printf "\n$(BOLD)$(CYAN)── Bare-metal PIDs ──$(RESET)\n"
	@for svc in agent app; do \
	  if [ -f $(LOG_DIR)/$$svc.pid ]; then \
	    pid=$$(cat $(LOG_DIR)/$$svc.pid); \
	    if kill -0 $$pid 2>/dev/null; then \
	      printf "  $(GREEN)●$(RESET) %s pid=%s\n" "$$svc" "$$pid"; \
	    else \
	      printf "  $(RED)○$(RESET) %s pid=%s (dead)\n" "$$svc" "$$pid"; \
	    fi; \
	  fi; \
	done

health: ## [ops] curl /health on every service + LiteLLM round-trip (color-coded)
	@printf "$(BOLD)$(CYAN)── Health ──$(RESET)\n"
	@for entry in "rova-agent|http://localhost:8000/health" \
	             "next.js|http://localhost:3000/api/health" \
	             "litellm|http://localhost:4000/health/liveliness" \
	             "inngest|http://localhost:8288/health" \
	             "langfuse|http://localhost:3002/api/public/health"; do \
	  name=$${entry%%|*}; url=$${entry##*|}; \
	  body=$$(curl -fsS --max-time 3 "$$url" 2>/dev/null || true); \
	  if [ -n "$$body" ]; then \
	    printf "  $(GREEN)✓$(RESET) %-12s %.80s\n" "$$name" "$$body"; \
	  else \
	    printf "  $(RED)✗$(RESET) %-12s %s (no response)\n" "$$name" "$$url"; \
	  fi; \
	done
	@printf "$(BOLD)$(CYAN)── LiteLLM round-trip ──$(RESET)\n"
	@if curl -fsS --max-time 5 -o /dev/null \
	    -H "Authorization: Bearer sk-rova-local-master" \
	    -H "Content-Type: application/json" \
	    -d '{"model":"rova-classify","messages":[{"role":"user","content":"reply ok"}],"max_tokens":3}' \
	    "http://localhost:4000/v1/chat/completions" 2>/dev/null; then \
	  printf "  $(GREEN)✓$(RESET) rova-classify  → real LLM round-trip ok\n"; \
	else \
	  printf "  $(RED)✗$(RESET) rova-classify  round-trip failed (check OPENAI_API_KEY)\n"; \
	fi

goal: ## [ops] fire a real career goal — usage: make goal PROMPT="..." RESUME=path/to/resume.pdf
	@PROMPT="$${PROMPT:-Get me 10 qualified senior backend engineer job leads with tailored cover letters as copy-paste cards}"; \
	RESUME="$${RESUME:-}"; \
	cd $(AGENT_DIR) && set -a && [ -f ../.env.local ] && . ../.env.local; set +a; \
	DATABASE_URL="$${DATABASE_URL:-postgresql://postgres:postgres@localhost:54322/postgres}" \
	INNGEST_SIGNING_KEY="$${INNGEST_SIGNING_KEY:-0000000000000000000000000000000000000000000000000000000000000000}" \
	SUPABASE_URL="$${SUPABASE_URL:-http://127.0.0.1:54321}" \
	SUPABASE_SERVICE_ROLE_KEY="$${SUPABASE_SERVICE_ROLE_KEY:-dev-service-role}" \
	LITELLM_BASE_URL="$${LITELLM_BASE_URL:-http://localhost:4000}" \
	LITELLM_MASTER_KEY="$${LITELLM_MASTER_KEY:-sk-rova-local-master}" \
	PROMPT="$$PROMPT" RESUME_PATH="$$RESUME" PYTHONUNBUFFERED=1 \
	uv run python -u $(SCRIPTS)/fire_career_goal.py

# ─── ops ───────────────────────────────────────────────────────────────

clean: ## [ops] compose down -v + supabase stop + remove logs + .next caches
	-docker compose down -v
	-supabase stop
	rm -rf $(LOG_DIR) $(APP_DIR)/.next
	find $(AGENT_DIR) -type d \( -name "__pycache__" -o -name ".pytest_cache" -o -name ".ruff_cache" \) -exec rm -rf {} + 2>/dev/null || true
	@printf "$(GREEN)✓ cleaned$(RESET)\n"

nuke: ## [ops] clean + docker volume prune (DESTRUCTIVE — wipes all docker volumes)
	@read -p "$(RED)This will wipe ALL Docker volumes on your machine. Continue? [y/N] $(RESET)" c && [ "$$c" = "y" ] || (printf "aborted\n" && exit 1)
	$(MAKE) --no-print-directory clean
	docker volume prune -f
	@printf "$(GREEN)✓ nuked$(RESET)\n"

doctor: ## [ops] full system check: tools + docker + ports + DB + .env keys
	@printf "$(BOLD)$(CYAN)── Tooling ──$(RESET)\n"
	@ok=1; \
	for cmd in docker supabase uv node npm psql jq curl git; do \
	  if command -v $$cmd >/dev/null 2>&1; then \
	    printf "  $(GREEN)✓$(RESET) %s ($$($$cmd --version 2>&1 | head -1))\n" $$cmd; \
	  else \
	    printf "  $(RED)✗$(RESET) %s NOT FOUND\n" $$cmd; ok=0; \
	  fi; \
	done; \
	printf "\n$(BOLD)$(CYAN)── Docker ──$(RESET)\n"; \
	if docker info >/dev/null 2>&1; then \
	  printf "  $(GREEN)✓$(RESET) docker daemon running\n"; \
	else \
	  printf "  $(RED)✗$(RESET) docker daemon NOT running\n"; ok=0; \
	fi; \
	for c in supabase_db_social-agent rova-free-litellm rova-free-inngest; do \
	  if docker ps --format '{{.Names}}' | grep -q "^$$c$$"; then \
	    printf "  $(GREEN)✓$(RESET) %s container running\n" "$$c"; \
	  else \
	    printf "  $(YELLOW)⚠$(RESET) %s container NOT running (run `make dev` or `make up`)\n" "$$c"; \
	  fi; \
	done; \
	printf "\n$(BOLD)$(CYAN)── Ports ──$(RESET)\n"; \
	for port in 3000 8000 4000 54322 8288 3002; do \
	  if lsof -i:$$port -P -sTCP:LISTEN >/dev/null 2>&1; then \
	    printf "  $(GREEN)✓$(RESET) :%s listening\n" "$$port"; \
	  else \
	    printf "  $(YELLOW)⚠$(RESET) :%s free (will be allocated by `make dev`)\n" "$$port"; \
	  fi; \
	done; \
	printf "\n$(BOLD)$(CYAN)── Env / keys ──$(RESET)\n"; \
	if [ -f .env.local ]; then \
	  printf "  $(GREEN)✓$(RESET) .env.local present\n"; \
	  for k in OPENAI_API_KEY DATABASE_URL LITELLM_MASTER_KEY; do \
	    if grep -qE "^$$k=.+" .env.local; then \
	      val=$$(grep -E "^$$k=" .env.local | head -1 | cut -d= -f2- | head -c 12); \
	      printf "    $(GREEN)✓$(RESET) %s=%s...\n" "$$k" "$$val"; \
	    else \
	      printf "    $(RED)✗$(RESET) %s missing or empty\n" "$$k"; ok=0; \
	    fi; \
	  done; \
	else \
	  printf "  $(YELLOW)⚠$(RESET) .env.local missing (cp .env.example .env.local)\n"; \
	fi; \
	printf "\n$(BOLD)$(CYAN)── Database ──$(RESET)\n"; \
	if docker exec supabase_db_social-agent psql -U postgres -d postgres -c 'SELECT 1' >/dev/null 2>&1; then \
	  count=$$(docker exec supabase_db_social-agent psql -U postgres -d postgres -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('agent_runs','approval_queue','skill_library','user_resumes','application_tracker')"); \
	  printf "  $(GREEN)✓$(RESET) local DB reachable, %s/5 expected tables present\n" "$$count"; \
	  if [ "$$count" != "5" ]; then \
	    printf "    $(YELLOW)⚠$(RESET) run `make migrate-local` to apply missing migrations\n"; \
	  fi; \
	else \
	  printf "  $(YELLOW)⚠$(RESET) local DB unreachable (run `make sb-start` or `make dev`)\n"; \
	fi; \
	printf "\n"; \
	[ $$ok -eq 1 ] && printf "$(GREEN)✓ ready — run `make dev` to start dev stack$(RESET)\n" || (printf "$(RED)✗ fix the above first$(RESET)\n" && exit 1)
