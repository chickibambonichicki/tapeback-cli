# Tapeback CLI

Replays recorded conversations against your changed agent **in your own CI**, then sends the candidate steps to
your Tapeback workspace, which compares every step with the recorded one, groups the steps that changed the same
way and waits for a named decision on each group. Your agent calls your model provider under your own key; that
traffic never passes through Tapeback.

## Install

Install the public GitHub release tarball. This checks the distributed package itself, not an `npm install tapeback`
shortcut, which is not this project.

```bash
npm install --global https://github.com/chickibambonichicki/tapeback-cli/releases/download/v0.4.0/chickibambonichicki-tapeback-0.4.0.tgz
tapeback --version
```

For local source development:

```bash
git clone https://github.com/chickibambonichicki/tapeback-cli.git
cd tapeback-cli
npm test
npm install --global .
```

Package name: `@chickibambonichicki/tapeback`, version `0.4.0`; public registry availability is not asserted.
Distribution is a GitHub release from the publisher account, not a cryptographic signature.

## Log in

1. Sign up or sign in to your Tapeback workspace.
2. In Settings → CLI access, generate a named key. You see the full key once; Tapeback stores its SHA-256 digest.
3. Log in and confirm the workspace:

```bash
tapeback login --key tbk_…
tapeback whoami
```

`TAPEBACK_URL` changes the API endpoint. It defaults to `https://tapeback.codes`; HTTP is allowed only on loopback for
local development. Keys use 32 random bytes and a 90-day expiry. `tapeback logout` revokes the key and removes the
local session file; `tapeback logout --local` removes local state only.

## Save redaction, then import tapes

`redaction.json`:

```json
{"email":true,"cards":true}
```

```bash
tapeback rules save redaction.json
tapeback import --file tapes.jsonl
```

`import` sends **every** line of the file, in parts of up to 200 tapes, after removing secret-looking fields and
email/card text locally; the server applies the same rules again before anything is stored. If any line cannot be
read, nothing is imported and every bad line is named.

## Replay against your changed agent

```bash
tapeback replay --agent "node ci/agent.mjs" --pr "$PR_TITLE" --fail-on-change
```

The CLI fetches a sample of the workspace's tapes (`--scope week` by default: the last 7 days; `latest-import` or
`all`; `--sample 100`, at most 500), then for **every recorded agent step** starts your agent command once and writes
the conversation up to that step to its stdin:

```json
{"tape":"<id>","step":3,"messages":[
  {"role":"user","content":"Please check order 48213"},
  {"role":"agent","tool":"lookup_order","args":{"order":"48213"}},
  {"role":"tool","tool":"lookup_order","result":{"items":3,"shipped":2}}]}
```

Tool results come from the tape, so no real tool is called. Your command prints the agent's next step on stdout:
plain text, `{"content":"…"}`, or `{"tool":"…","args":{…}}`. A minimal agent:

```js
// ci/agent.mjs — reads the conversation, asks your model for the next step with the changed prompt
let input = '';
process.stdin.on('data', (c) => (input += c)).on('end', async () => {
  const {messages} = JSON.parse(input);
  const reply = await myAgent.nextStep(messages); // your code, your model provider, your key
  console.log(JSON.stringify(reply));             // {"content":"…"} or {"tool":"…","args":{…}}
});
```

Options: `--concurrency 4`, `--timeout 60` (seconds per step), `--fail-on-change` (exit code 2 while any changed
group is unmarked or marked Regression, so the pull request waits for review). The command prints each changed group
with its mark and the report URL; open it to give every changed group your name, Expected or Regression, and a
reason. After a full review you can publish a read-only link.

## GitHub Actions

The repository is also a GitHub Action. With `mode: status` (the default) it puts a **Tapeback** commit
status on the pull request's head commit. The status waits while a changed group needs a mark, fails while one is
marked Regression, and turns green once every changed group is marked Expected. It updates as people mark the
groups in the report, so nobody has to re-run the job.

```yaml
on: pull_request
jobs:
  tapeback:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - uses: chickibambonichicki/tapeback-cli@v0.4.0
        with:
          key: ${{ secrets.TAPEBACK_KEY }}
          agent: node ci/agent.mjs
```

Then:

1. In Tapeback, Settings → GitHub check: save a fine-grained personal access token for the repository with
   **Commit statuses: Read and write** and nothing else. It is stored encrypted.
2. On GitHub, add **Tapeback** as a required status check in the branch protection rules.

`mode: exit` instead fails the job while a group is unmarked or marked Regression (then re-run the job after the
review). Other inputs: `pr`, `scope`, `sample`, `concurrency`, `timeout`, `url`.

Outside the Action: `tapeback replay --github` in GitHub Actions, or `--github-repo owner/name --github-sha <commit>`
anywhere else.

## The pull-request check

The check passes only when every changed group of the run is marked **Expected**. An unmarked group waits for a
person; a **Regression** keeps the change out until the agent is fixed and replayed again.

Marks carry to later runs. When a later run shows the same kind of change on the same recorded steps, that group
starts with the earlier mark, with the original reviewer and reason, and the report says which run it came from.
So the usual loop is:

1. CI runs `tapeback replay --agent … --fail-on-change` and fails with exit code 2.
2. Someone opens the report and marks each group.
3. Re-run the CI job: the replay finds the same groups, they start with those marks, and the job passes.

A group that also contains steps nobody has marked, or steps that were marked both ways, is not carried and waits
for a person. To re-read the marks without spending a new replay:

```bash
tapeback check --run tb-…   # exit 0 when the check passes, 2 while it is blocked; without --run, the latest run
```

Without `--agent`, `tapeback replay` compares candidate steps you already attached to the latest import (see below).

## Tape format

One JSON object per line:

```json
{"messages":[{"role":"user","content":"Where is my parcel?"},{"role":"agent","content":"What is the order number?"}]}
```

- `messages`: the recorded conversation. Roles `user`, `agent` (or `assistant`) and `tool`. An agent message has
  `content`, or `tool` with `args`; a tool message has `result`.
- `candidates` (optional): steps your own runner already produced, keyed by the index of the recorded agent message
  they replace: `{"1":{"content":"…"}}`. Tapes with candidates can be compared without `--agent`.
- `origin` (optional): a label such as `fixture-case-12`.

The 0.1 format still works: `{"question":"…","expectedReply":"…","candidateReply":"…"}`, where `candidateReply` is
optional when you replay with `--agent`.

## How changes are grouped

Each replayed step is compared with the recorded step and labelled: called a different tool, same tool with
different arguments, skipped a question and called a tool, called a tool instead of answering, answered without the
tool, refused or handed off, skipped a question, asked a new question, different facts stated, different answer, or
reworded. Steps that differ only in case, punctuation or spacing count as unchanged. The report lists the
conversations in every group.

## Limits

500 tapes per replay, 200 tapes and 900 KB per import request (the CLI splits larger files), 1 MB of replay
results per run, and 120 requests a minute per key. The monthly replay cap counts
replayed conversations and starts again on the first of each month (UTC).

## Test

```bash
npm test
npm run pack:verify
```

Security notes: report and authorization errors do not echo key values. The workspace API requires its matching
ownership relationship for reads, imports, replays, reviews and publication.
