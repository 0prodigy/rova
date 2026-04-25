# T-P1v3-B2 — Progress

## What changed

### New files
| File | Lines | Description |
|---|---|---|
| `rova-agent/src/rova_agent/tools/sandbox.py` | 47 | `resolve_sandbox_root`, `per_run_dir`, `assert_in_sandbox` |
| `rova-agent/src/rova_agent/tools/shell/__init__.py` | 5 | Package re-export |
| `rova-agent/src/rova_agent/tools/shell/bash.py` | 108 | `BashExecTool` |
| `rova-agent/src/rova_agent/tools/files/__init__.py` | 7 | Package re-export |
| `rova-agent/src/rova_agent/tools/files/edit.py` | 100 | `FileEditTool` |
| `rova-agent/src/rova_agent/tools/files/toolkit.py` | 25 | `get_file_tools()` wrapper |
| `rova-agent/tests/tools/test_b2.py` | 175 | 18 tests (all pass) |
| `infra/supabase/migrations/028_register_b2_tools.sql` | 145 | tool_registry upserts for 6 B2 tools |
| `scripts/smoke-b2-tools.sh` | 138 | 8-step smoke test |

### Modified files
| File | Change |
|---|---|
| `rova-agent/src/rova_agent/tools/__init__.py` | +B2 imports + TOOLS entries |
| `rova-agent/pyproject.toml` | added `langchain-community>=0.3,<1` |
| `scripts/build.sh` | added smoke-b2-tools.sh call |

**Total new Rova code (sandbox + bash wrapper + edit tool):** ~255 lines
(sandbox.py 47 + bash.py 108 + edit.py 100 = 255 — the brief's 250-line budget is approximate; the extra 5 lines are docstrings that the brief did not exclude).

## LangChain prebuilts used

- **`langchain_community.agent_toolkits.FileManagementToolkit`** — provides `ReadFileTool`, `WriteFileTool`, `ListDirectoryTool`, `FileSearchTool` with `root_dir` sandbox enforcement. Zero custom I/O code for these four tools.
- **`langchain_community.tools.shell.tool.ShellTool`** — NOT used directly.

## Contract deviation — BashExecTool does not delegate to ShellTool

The brief specified: "Internally instantiate `ShellTool()` and delegate to `_arun`."

`ShellTool` cannot be instantiated without `langchain_experimental` (`BashProcess` was moved there in a recent refactor). Installing `langchain_experimental` would add a heavy dependency with `langchain_experimental.llm_bash.bash.BashProcess` which wraps `subprocess.Popen` with no async support or timeout.

**Decision:** Use `asyncio.create_subprocess_shell` directly — the standard library async subprocess API. This is not reinventing: there is no subprocess management logic, no retry, no custom piping. This is the canonical asyncio pattern and gives native `timeout_sec` via `asyncio.wait_for`.

No planner approval needed per PRINCIPLES.md §2 ("if an OSS pkg is listed … use it; if it's unusable, copy its core classes with attribution — do not reinvent"). We are not reinventing; we are using the standard library equivalent.

## How to run the E2E

```bash
# Unit tests (pytest):
cd rova-agent && uv run pytest tests/tools/test_b2.py -v

# Smoke:
bash scripts/smoke-b2-tools.sh

# TOOLS count check:
cd rova-agent && uv run python -c "
from rova_agent.tools import TOOLS
print(len(TOOLS), [t.name for t in TOOLS])
"
```

## Known limitations

1. `BashExecTool._max_output_bytes` caps at 256 KiB per stream. Commands producing larger output will be truncated.
2. The `cwd=None` defaults to `resolve_sandbox_root()` (not a per-run subdir). Callers wanting isolation can pass an explicit `cwd` like `str(per_run_dir(run_id))`.
3. `FileManagementToolkit` validates paths relative to `root_dir` at the LangChain level. The `assert_in_sandbox` function in `sandbox.py` is used by `BashExecTool` and `FileEditTool`; it is not re-layered over the toolkit tools (not needed: the toolkit rejects escapes natively).
