# rova-agent Dockerfile
# Used for local docker-compose dev or Fly.io fallback (ADR-003).
# Modal deployments use modal_app.py, not this file.

FROM python:3.12-slim

WORKDIR /app

# Install system deps for asyncpg + psycopg[binary]
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq-dev \
    gcc \
    && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml ./
RUN pip install --no-cache-dir -e .

COPY src/ ./src/

# Uvicorn with loop=asyncio (required for Langfuse/openlit compatibility)
CMD ["uvicorn", "rova_agent.main:app", "--host", "0.0.0.0", "--port", "8000", \
     "--loop", "asyncio", "--workers", "1"]
