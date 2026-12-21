// Replays tapes against the customer's changed agent, in the customer's CI.
//
// For every recorded agent step, the CLI starts the agent command once and writes the
// conversation up to that step to its stdin as JSON:
//   {"tape":"<id>","step":3,"messages":[{"role":"user","content":"…"},
//     {"role":"agent","tool":"lookup_order","args":{…}},{"role":"tool","tool":"lookup_order","result":{…}}]}
// Tool results come from the tape, so no real tool is called. The command prints the
// agent's next step on stdout: plain text, or JSON {"content":"…"} or {"tool":"…","args":{…}}.
// The command calls the customer's model under the customer's key; nothing goes through us.
import {spawn} from 'node:child_process';

const MAX_OUTPUT = 1_000_000;

export function parseStep(stdout) {
  const text = String(stdout).trim();
  if (!text) throw new Error('the agent printed nothing');
  if (text.startsWith('{')) {
    let v;
    try { v = JSON.parse(text); } catch { return {content: text}; }
    if (v && typeof v === 'object') {
      if (v.tool || v.name) return {tool: String(v.tool || v.name), args: v.args ?? v.arguments ?? {}};
      if (v.content !== undefined) return {content: typeof v.content === 'string' ? v.content : JSON.stringify(v.content)};
    }
  }
  return {content: text};
}

export function runAgent(command, payload, {timeoutMs = 60_000, env = process.env} = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, {shell: true, env, stdio: ['pipe', 'pipe', 'pipe']});
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error(`the agent did not answer within ${Math.round(timeoutMs / 1000)}s`)); }, timeoutMs);
    child.stdout.on('data', (b) => { out += b; if (out.length > MAX_OUTPUT) { child.kill(); reject(new Error('the agent printed more than 1 MB')); } });
    child.stderr.on('data', (b) => { err = (err + b).slice(-2000); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`the agent exited with ${code}${err.trim() ? `: ${err.trim().split('\n').slice(-3).join(' | ')}` : ''}`));
      try { resolve(parseStep(out)); } catch (e) { reject(e); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(payload));
  });
}

/** Runs every agent step of every tape; returns results for the replay upload. */
export async function replayTapes(tapes, command, {timeoutMs, concurrency = 4, onProgress = () => {}, run = runAgent} = {}) {
  const jobs = [];
  for (const tape of tapes) {
    tape.messages.forEach((m, index) => {
      if (m.role === 'agent') jobs.push({tape, index});
    });
  }
  // Results come back in the order of the tapes, whichever agent step finishes first.
  const byTape = new Map(tapes.filter((t) => t.messages.some((m) => m.role === 'agent')).map((t) => [t.id, []]));
  let done = 0;
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const {tape, index} = jobs[next++];
      let candidate;
      try {
        candidate = await run(command, {tape: tape.id, step: index, messages: tape.messages.slice(0, index)}, {timeoutMs});
      } catch (e) {
        throw new Error(`Tape ${tape.id}, step ${index}: ${e.message}`);
      }
      const steps = byTape.get(tape.id) || [];
      steps.push({index, candidate});
      byTape.set(tape.id, steps);
      onProgress(++done, jobs.length);
    }
  }
  await Promise.all(Array.from({length: Math.max(1, Math.min(concurrency, jobs.length))}, worker));
  return {steps: jobs.length, results: [...byTape.entries()].map(([traceId, steps]) => ({traceId, steps: steps.sort((a, b) => a.index - b.index)}))};
}
