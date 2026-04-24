# T-P0-M8-e — Versions

No new packages were installed. This ticket is a configuration fix only.

| Component | Version | Date | Notes |
|---|---|---|---|
| otel/opentelemetry-collector-contrib | 0.123.0 | 2026-04-25 | Pre-existing pin in docker-compose.yml; no change |

## OTel confmap env syntax reference

- Correct syntax for OTel collector config.yaml: `${env:VAR_NAME}`
- Incorrect (breaks confmap parser): `${VAR_NAME:-default}` — the `:-` is parsed as a URI scheme separator
- Docker Compose supports `${VAR:-default}` in its `environment:` block — use compose for defaults, OTel config for the env reference
