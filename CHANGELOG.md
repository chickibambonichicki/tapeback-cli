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
