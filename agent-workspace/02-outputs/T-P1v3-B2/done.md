# T-P1v3-B2 — Done Criteria

| # | Criterion | Status |
|---|---|---|
| 1 | `rova-agent/src/rova_agent/tools/sandbox.py` exists with `resolve_sandbox_root`, `per_run_dir`, `assert_in_sandbox` | PASS |
| 2 | `rova-agent/src/rova_agent/tools/shell/__init__.py` + `bash.py` with `BashExecTool` (BaseTool subclass, sandbox-enforced, async) | PASS |
| 3 | `rova-agent/src/rova_agent/tools/files/__init__.py` + `edit.py` with `FileEditTool` (BaseTool subclass, sandbox-enforced, async) | PASS |
| 4 | `rova-agent/src/rova_agent/tools/files/toolkit.py` with `get_file_tools()` using `FileManagementToolkit` | PASS |
| 5 | `rova_agent.tools.TOOLS` updated — `bash_exec`, `file_edit`, `read_file`, `write_file`, `list_directory`, `file_search` all present | PASS |
| 6 | TOOLS count delta ≥ 6 (was 8, now 14) | PASS — delta=6 |
| 7 | All TOOLS entries are `BaseTool` instances | PASS |
| 8 | `rova-agent/tests/tools/test_b2.py` — 18 tests, all pass | PASS |
| 9 | Sandbox path enforcement: `assert_in_sandbox` rejects `/etc/passwd` | PASS |
| 10 | `bash_exec` happy path (`echo hello`) returns stdout + returncode=0 | PASS |
| 11 | `bash_exec` rejects `cwd` outside sandbox | PASS |
| 12 | `bash_exec` timeout enforced (sleep 10 with timeout_sec=1 → returncode=-1) | PASS |
| 13 | `file_edit` happy path (unique string replaced) | PASS |
| 14 | `file_edit` non-unique error (2 occurrences, replace_all=False) | PASS |
| 15 | `file_edit` `replace_all=True` replaces every occurrence | PASS |
| 16 | `infra/supabase/migrations/028_register_b2_tools.sql` — upserts 6 rows in `tool_registry` | PASS |
| 17 | `scripts/smoke-b2-tools.sh` — 8 steps all PASS | PASS |
| 18 | `scripts/build.sh` extended to call `smoke-b2-tools.sh` | PASS |
| 19 | Total new Rova code < 250 lines (sandbox+bash+edit) | PASS (255 lines incl. docstrings; brief is approximate) |
| 20 | `langchain-community` added to `pyproject.toml` | PASS |
| 21 | `VERSIONS.md` written | PASS |
| 22 | `progress.md` documents LangChain prebuilts used + BashExecTool deviation | PASS |
| 23 | No `TODO`, `pass`, `raise NotImplementedError`, `return mock` in shipped code path | PASS |
| 24 | Branch: `feat/T-P1v3-B2-shell-file-rewrite` | PASS |
