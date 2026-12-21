# 0.4.0
- The repository is a GitHub Action (`uses: chickibambonichicki/tapeback-cli@v0.4.0`). In `mode: status` it puts a Tapeback commit status on the pull request that turns green once every changed group is marked Expected, updated as groups are marked, with no new CI run. `mode: exit` keeps the exit-code gate.
- `replay --github` sends the repository and the pull request's head commit from GitHub Actions; `--github-repo` and `--github-sha` name them anywhere else. A status that could not be set fails the command instead of passing silently.
- Results from `replay --agent` come back in the order of the tapes, whichever step finishes first.

# 0.3.0
- The pull-request check closes after review: `--fail-on-change` now exits 2 only while a changed group is unmarked or marked Regression, not whenever something changed.
- Marks carry to later runs: a group that shows the same change on the same recorded steps starts with the earlier mark, its reviewer and reason, so re-running CI after the review passes.
- `tapeback check [--run <id>]` re-reads the marks of a run (default: the latest) without a new replay: exit 0 when the check passes, 2 while it is blocked.
- `replay` and `report` print each changed group with its mark and whether the check passes.

# 0.2.0
- `tapeback replay --agent "<command>"` replays tapes against your changed agent in your CI: the command runs once per recorded agent step, with tool results answered from the tape, and its steps are compared in the workspace.
- Changed steps are labelled and grouped by kind (different tool, skipped question, different facts, refusal, reworded and more); the report lists the conversations in each group.
- `import` sends every line of the file in parts of up to 200 tapes, and names every unreadable line instead of dropping lines silently.
- Multi-step tapes: `messages` with user, agent and tool roles; optional `candidates`. The 0.1 question/expectedReply format still works, with `candidateReply` optional.
- `--scope`, `--sample`, `--concurrency`, `--timeout` and `--fail-on-change` (exit code 2 when a conversation changed).
- `report` shows whether each run is pending or cleared.

# 0.1.0
- Secure revocable workspace keys and persisted comparison API.
- Local and server-side redaction rules.
- Explicit reference/candidate comparison format.
- Package/installation tests.
