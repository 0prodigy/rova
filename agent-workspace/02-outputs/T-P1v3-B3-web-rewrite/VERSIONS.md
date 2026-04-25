# T-P1v3-B3-web-rewrite — Package Versions

All versions pinned in `rova-agent/uv.lock`. Recorded per 20-protocols.md §1.

| Package              | Version  | Purpose                                          | Pin source        |
|----------------------|----------|--------------------------------------------------|-------------------|
| langchain-community  | 0.4.1    | DDG search, Requests fetch, Playwright toolkit   | uv.lock           |
| langchain-core       | 1.3.2    | BaseTool base class                              | uv.lock (transitive) |
| langchain            | 1.2.15   | Transitive from langchain-community              | uv.lock (transitive) |
| ddgs                 | 9.14.1   | DuckDuckGo search backend (required by lc-comm 0.4.1) | pyproject.toml |
| duckduckgo-search    | 8.1.1    | Legacy DDG wrapper (transitively used)           | pyproject.toml    |
| playwright           | 1.58.0   | Browser automation (Chromium)                    | pyproject.toml    |
| beautifulsoup4       | 4.14.3   | HTML parsing (Playwright text extractors)        | pyproject.toml    |

## Constraint notes

- `langchain-community 0.4.1` requires `ddgs` (not `duckduckgo-search`): it imports
  `from ddgs import DDGS`. Both packages are listed to satisfy transitive consumers.
- `playwright 1.58.0` requires a separate `playwright install chromium` step for the
  browser binary (not bundled in the Python wheel).
- All packages are OSS (MIT / Apache-2.0 / BSD). No paid-vendor packages on core path.
