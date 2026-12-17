# Tapeback CLI

Verified-account trace comparison with redaction before upload. **This release compares explicit `expectedReply` and `candidateReply` responses** — it does not imply that a real model was executed. Replay comparisons and named reviews are persisted in your Tapeback workspace.

## Install

Install the public GitHub release tarball. This checks the distributed package itself, not an `npm install tapeback` shortcut, which is not this project.

```bash
npm install --global https://github.com/chickibambonichicki/tapeback-cli/releases/download/v0.1.0/chickibambonichicki-tapeback-0.1.0.tgz
tapeback --version
```

For local source development:

```bash
git clone https://github.com/chickibambonichicki/tapeback-cli.git
cd tapeback-cli
npm test
npm install --global .
```

Package name: `@chickibambonichicki/tapeback`, version `0.1.0`; public registry availability is not asserted. Distribution is a GitHub release from the publisher account, not a cryptographic signature.

## First authenticated comparison

1. Sign up or sign in to your Tapeback workspace.
2. Generate a named API key in Settings. You see the full key once; Tapeback stores its SHA-256 digest, not the key itself.
3. Log in and confirm persisted workspace state. Replace `tbk_…` with your actual key—not a test key.

```bash
tapeback login --key tbk_…
tapeback whoami
```

`TAPEBACK_URL` changes the API endpoint. It defaults to `https://tapeback.codes`; HTTP is allowed only on loopback for local development.

Keys use 32 random bytes and a 90-day expiry. `tapeback logout` revokes the key and removes the local session file. `tapeback logout --local` removes local state only.

## Save redaction before trace import

`redaction.json`:

```json
{"email":true,"cards":true}
```

```bash
tapeback rules save redaction.json
```

`import` filters secret-looking fields and email/card examples locally before request payload construction. Server redaction is enforced too. Text the rules remove is not sent upstream.

```bash
tapeback import --file traces.jsonl
tapeback replay --pr "agent prompt refinement"
tapeback report
```

Limits for this release: 1–2 traces per CLI import, 1MB input. Browser sample imports may contain a labelled example dataset. Routed CLI keys are scoped to one workspace and never accept ownership fields from callers.

## Trace format

Each JSONL line is an object with an explicit comparison:

```json
{"question":"Could you find my last order?","expectedReply":"Can I have the order number?","candidateReply":"Tool called: lookup without asking first."}
```

- `question`: string, required.
- `expectedReply`: your saved reference response, required.
- `candidateReply`: a changed response your own adapter/model produced, required.
- `origin`: optional label, like `fixture-case-12`.

The CLI **does not produce `candidateReply` using a model** in this release. Provide a captured or generated response yourself. Unchanged expected/candidate replies are accepted; they require no group review. Only actual output differences form changed groups. For the generic model-runner integration, follow the product release notes rather than assuming this comparison runner executes your agent or its tools.

Return to `replay`'s printed `/app/reports/<id>` link to give every changed group your full name, Expected/Regression and a reason. After completed review, optionally publish the comparison.

## Test

```bash
npm test
npm run pack:verify
```

Security notes: report/authorization errors do not echo key values. The workspace API requires its matching ownership relationship for reads, imports, replays, reviews and publication. There is no fabricated production-user count in this package.
