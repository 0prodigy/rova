#!/bin/bash
set -e

echo "Deploying Rova to EC2..."

# Pull latest code
git pull origin main

# Ensure .env exists — refuse to start with no config
if [ ! -f .env ]; then
  cp .env.example .env
  echo ""
  echo "WARNING: Created .env from template."
  echo "         Fill in all required values, then re-run this script."
  echo ""
  exit 1
fi

# Pull the pinned inngest image so the build step is faster
docker compose pull inngest-dev

# Build application images in parallel
docker compose build --parallel

# Start (or restart) all services; remove containers for services no longer defined
docker compose up -d --remove-orphans

echo ""
echo "Rova is running!"
echo "   Frontend: http://localhost:3000"
echo "   Agent:    http://localhost:8000"
echo "   Inngest:  http://localhost:8288"
