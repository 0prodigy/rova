# rova-agent Dockerfile — Python 3.12 slim + LangGraph runtime
# Core-path stack per ADR-020/ADR-030. Modal and E2B are opt-in alternates.

FROM python:3.12-slim

WORKDIR /app

# System deps: libpq for psycopg[binary] + build-essential for any C-ext wheels
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq-dev \
    gcc \
    && rm -rf /var/lib/apt/lists/*

# Install requires src/ (hatch maps packages from pyproject) — do not `pip install` before COPY src.
COPY pyproject.toml README.md ./
COPY src/ ./src/
RUN pip install --no-cache-dir -e .

# Uvicorn with loop=asyncio (Langfuse/OTel compatibility)
CMD ["uvicorn", "rova_agent.main:app", "--host", "0.0.0.0", "--port", "8000", \
     "--loop", "asyncio", "--workers", "1"]
