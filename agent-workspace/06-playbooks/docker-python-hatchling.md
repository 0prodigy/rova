# Docker builds for Python projects using hatchling / pyproject.toml

## Symptoms
- `docker build` fails during `pip install -e .` with:
  ```
  OSError: Readme file does not exist: README.md
  error: metadata-generation-failed
  ```
- Build logs show `hatchling.build` trying to read `README.md` during "Preparing editable metadata".
- Agents try to fix by removing the `readme` field from `pyproject.toml` (wrong — breaks packaging), or by copying `src/` earlier (wasteful — invalidates the dep cache).

## Root cause
Hatchling (and most modern Python build backends) reads metadata fields at install time. If `pyproject.toml` has `readme = "README.md"`, the README file must exist in the build context at `pip install` time.

The common Docker optimisation — "copy pyproject.toml first, install deps, THEN copy src/ so dep layer caches across source edits" — silently breaks this when the readme file isn't copied alongside.

## Exact working procedure

In any Dockerfile that installs a Python project with hatchling (or any PEP 621 metadata):

```dockerfile
# GOOD — copy every file hatchling reads at metadata time alongside pyproject.toml
COPY pyproject.toml README.md ./
RUN pip install --no-cache-dir -e .

COPY src/ ./src/
```

If the project has a `LICENSE` referenced in `pyproject.toml` `license.file = "LICENSE"`, copy that too:

```dockerfile
COPY pyproject.toml README.md LICENSE ./
```

## Why this works
Hatchling validates the full metadata block at `build_editable` time, including resolving file paths for `readme` and `license`. It does NOT defer this to post-src-copy. So every file the metadata block references must be present in the image at install time.

Copying `README.md` as a separate layer before `pip install` keeps the dep cache valid: Docker only re-runs `pip install` when `pyproject.toml` OR `README.md` changes, which is still rare.

## Known gotchas
- Don't move the readme field out of `pyproject.toml` to "fix" this — it breaks PyPI / wheel publishing later. Fix the Dockerfile instead.
- If the project has a `dynamic = ["version"]` field with `[tool.hatch.version] path = "src/.../version.py"`, you DO need `src/` at install time. In that case, either pin the version statically, or accept that the src/ COPY must precede install (losing the dep cache).
- `setuptools` with `setup.cfg` has the same issue if `long_description_content_type` points at a file.
- `poetry`-based projects using `poetry-core` have the same issue.

## Attribution
Discovered 2026-04-25 during T-P0 first live E2E run. Fixed in one line: `COPY pyproject.toml README.md ./`.
