# Rova Deployment Guide

> **Pre-pivot document, kept for history only.** This predates the pivot recorded in the root
> `README.md` / `NORTH-STAR.md` (e.g. it references Modal.com and a `schema.sql` layout that no
> longer exists). **`DEPLOY.md` is the current deployment guide.**

## Quick Start (EC2)

### Prerequisites
- EC2 instance: t3.medium or larger (4GB RAM recommended)
- Docker + Docker Compose installed
- Domain name (optional but recommended for HTTPS)

### Steps

1. Clone and enter the repo:
   ```bash
   git clone <your-repo-url> social-agent
   cd social-agent
   ```

2. Configure environment:
   ```bash
   cp .env.example .env
   nano .env   # Fill in all required values
   ```

3. Deploy:
   ```bash
   ./deploy.sh
   ```

4. Access at `http://<your-ec2-ip>:3000`

### Required Environment Variables
See `.env.example` for the full list. Minimum required:
- `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` + `SUPABASE_SERVICE_ROLE_KEY`
- `GEMINI_API_KEY`
- `NEXT_PUBLIC_APP_URL` (set to your EC2 IP or domain)

### Services
| Service | Port | Description |
|---------|------|-------------|
| Next.js | 3000 | Frontend + API routes |
| rova-agent | 8000 | Python FastAPI agent runtime |
| Inngest Dev | 8288 | Local event bus (dev mode) |

### Production Notes
- For HTTPS: place Nginx/Caddy in front of port 3000
- For production Inngest: replace inngest-dev with Inngest Cloud
  - Remove inngest-dev service from docker-compose.yml
  - Set `INNGEST_BASE_URL` to `https://inn.gs`
  - Set `INNGEST_SIGNING_KEY` and `INNGEST_EVENT_KEY` from Inngest dashboard
- The Python agent can alternatively be deployed to Modal.com (see `rova-agent/modal_app.py`)

### Running Database Migrations
Migrations must be applied to your Supabase project before first run:
```bash
# In Supabase SQL Editor, run in order:
# 1. app/src/lib/schema.sql
# 2. app/src/lib/migrations/001_add_insights_columns.sql
# ... (see CLAUDE.md for full order)
# Or use: ./infra/supabase/run-migrations.sh
```

### Health Checks
- Frontend: `curl http://localhost:3000/api/health`
- Agent: `curl http://localhost:8000/health`
