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
        sb-start sb-stop sb-status sb-reset migrate seed \
        test test-agent test-web lint build-web \
        bare-agent bare-web bare-stop bare-logs \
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

bare-logs: ## [bare] tail bare-metal dev logs
	@test -d $(LOG_DIR) || (printf "no logs yet\n" && exit 1)
	@tail -F $(LOG_DIR)/*.log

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

doctor: ## [ops] check required tooling is available
	@printf "$(CYAN)Checking tooling...$(RESET)\n"
	@ok=1; \
	for cmd in docker supabase uv node npm psql jq curl git; do \
	  if command -v $$cmd >/dev/null 2>&1; then \
	    printf "  $(GREEN)✓$(RESET) %s ($$($$cmd --version 2>&1 | head -1))\n" $$cmd; \
	  else \
	    printf "  $(RED)✗$(RESET) %s NOT FOUND\n" $$cmd; ok=0; \
	  fi; \
	done; \
	if docker info >/dev/null 2>&1; then \
	  printf "  $(GREEN)✓$(RESET) docker daemon running\n"; \
	else \
	  printf "  $(RED)✗$(RESET) docker daemon NOT running\n"; ok=0; \
	fi; \
	if [ -f .env.local ]; then \
	  printf "  $(GREEN)✓$(RESET) .env.local present\n"; \
	else \
	  printf "  $(YELLOW)⚠$(RESET) .env.local missing (copy from .env.example)\n"; \
	fi; \
	[ $$ok -eq 1 ] && printf "$(GREEN)✓ ready$(RESET)\n" || (printf "$(RED)✗ fix the above first$(RESET)\n" && exit 1)
