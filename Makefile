SHELL := /bin/bash
.DEFAULT_GOAL := help

ROOT    := $(shell pwd)
APP_DIR := $(ROOT)/app
AGENT_DIR := $(ROOT)/rova-agent
SCRIPTS := $(ROOT)/scripts

CYAN   := \033[36m
GREEN  := \033[32m
YELLOW := \033[33m
RED    := \033[31m
BOLD   := \033[1m
RESET  := \033[0m

.PHONY: help up down restart ps logs logs-agent logs-web migrate test lint health clean nuke kill-host

help: ## show targets
	@printf "\n$(BOLD)$(CYAN)Rova — dev commands$(RESET)\n\n"
	@awk 'BEGIN{FS=":.*?## "}; /^[a-zA-Z_-]+:.*?## / {printf "  $(GREEN)%-12s$(RESET) %s\n", $$1, $$2}' $(MAKEFILE_LIST)
	@printf "\n"

up: ## start docker-compose stack (delegates to scripts/dev-up.sh)
	$(SCRIPTS)/dev-up.sh

down: ## stop docker-compose stack
	docker compose down

restart: down up ## down + up

ps: ## docker compose ps
	docker compose ps

logs: ## tail all docker compose logs (ctrl-c to exit)
	docker compose logs -f

logs-agent: ## tail rova-agent logs only
	docker compose logs -f rova-agent

logs-web: ## tail rova-web logs only
	docker compose logs -f rova-web

migrate: ## supabase db reset --no-seed (re-applies all migrations against local stack)
	supabase db reset --no-seed

test: ## pytest in rova-agent + npm run build in app
	cd $(AGENT_DIR) && uv run pytest -q
	cd $(APP_DIR) && npm run build

lint: ## eslint in app + ruff in rova-agent (non-fatal)
	@cd $(APP_DIR) && npm run lint || true
	@cd $(AGENT_DIR) && uv run ruff check . || true

health: ## curl /health on each service + LiteLLM round-trip (color-coded)
	@printf "$(BOLD)$(CYAN)── Health ──$(RESET)\n"
	@for entry in "rova-agent|http://localhost:8000/health" \
	             "rova-web|http://localhost:3000/api/health" \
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
	    -d '{"model":"rova-classify","messages":[{"role":"user","content":"reply ok"}],"max_tokens":1}' \
	    "http://localhost:4000/v1/chat/completions" 2>/dev/null; then \
	  printf "  $(GREEN)✓$(RESET) rova-classify  → real LLM round-trip ok\n"; \
	else \
	  printf "  $(RED)✗$(RESET) rova-classify  round-trip failed\n"; \
	fi

clean: ## docker compose down + remove dangling containers (preserves volumes)
	-docker compose down --remove-orphans
	-docker container prune -f
	@printf "$(GREEN)✓ cleaned$(RESET)\n"

kill-host: ## kill stray HOST processes on dev ports (3000-3002, 4000, 8000, 8288)
	@for p in 3000 3001 3002 4000 8000 8288; do \
	  pids=$$(lsof -ti:$$p 2>/dev/null); \
	  if [ -n "$$pids" ]; then \
	    printf "  $(YELLOW)kill$(RESET) :$$p $$pids\n"; \
	    kill $$pids 2>/dev/null || true; \
	    sleep 1; \
	    pids2=$$(lsof -ti:$$p 2>/dev/null); \
	    if [ -n "$$pids2" ]; then \
	      printf "  $(RED)force$(RESET) :$$p $$pids2\n"; \
	      kill -9 $$pids2 2>/dev/null || true; \
	    fi; \
	  fi; \
	done
	@printf "$(GREEN)✓ host ports cleared$(RESET)\n"

nuke: ## DESTRUCTIVE — clean + remove docker volumes (requires typing 'nuke')
	@printf "$(RED)$(BOLD)This will WIPE all docker volumes (Postgres, Redis, Langfuse, etc).$(RESET)\n"
	@printf "$(YELLOW)Sleeping 5s — ctrl-c to abort...$(RESET)\n"
	@sleep 5
	@read -r -p "Type 'nuke' to confirm: " confirm; \
	  if [[ "$$confirm" == "nuke" ]]; then \
	    docker compose down -v --remove-orphans; \
	    docker container prune -f; \
	    printf "$(GREEN)✓ nuked$(RESET)\n"; \
	  else \
	    printf "$(YELLOW)aborted$(RESET)\n"; exit 1; \
	  fi
