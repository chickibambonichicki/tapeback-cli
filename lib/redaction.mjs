export function readJsonRules(source){
 const rules=JSON.parse(source);
 if(typeof rules.email!=='boolean')throw new Error('Redaction must explicitly set email: true or false.');return rules;
}
export function redact(value,rules={}){
 if(typeof value==='string'){
  let out=value;if(rules.email)out=out.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[redacted-email]');
  if(rules.cards)out=out.replace(/\b(?:\d[ -]*?){13,19}\b/g,'[redacted-number]');return out;
 }
 if(Array.isArray(value))return value.map(v=>redact(v,rules));
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>!['password','apiKey','authorization','accessToken','secret'].includes(key)).map(([k,v])=>[k,redact(v,rules)]));
 return value;
}
export function expectedUrl(value){if(!value)return 'https://tapeback.codes';const url=new URL(value);if(!['http:','https:'].includes(url.protocol))throw new Error('TAPEBACK_URL must use http or https.');if(url.protocol!=='https:'&&!['127.0.0.1','localhost'].includes(url.hostname))throw new Error('Use HTTPS except on localhost.');return url.origin;}
// One JSONL line: a tape with messages (user, agent, tool), or the 0.1 explicit format.
// candidateReply is optional: without it, replay the tape with --agent.
export function normalizeTrace(line,index){
 let trace;try{trace=JSON.parse(line)}catch{throw new Error(`Trace ${index}: not valid JSON.`)}
 if(!trace||typeof trace!=="object"||Array.isArray(trace))throw new Error(`Trace ${index}: must be a JSON object.`);
 if(Array.isArray(trace.messages)){
  if(!trace.messages.length)throw new Error(`Trace ${index}: messages is empty.`);
  const roles=trace.messages.map(m=>String(m?.role||"").toLowerCase());
  const known=["user","human","customer","agent","assistant","ai","bot","tool","function"];
  const bad=roles.findIndex(r=>!known.includes(r));
  if(bad>=0)throw new Error(`Trace ${index}, message ${bad+1}: role must be user, agent or tool.`);
  if(!roles.some(r=>["agent","assistant","ai","bot"].includes(r)))throw new Error(`Trace ${index}: needs at least one agent step to replay.`);
  return {...trace,origin:trace.origin||"cli-import"};
 }
 if(typeof trace.question!=="string")throw new Error(`Trace ${index}: send messages[], or question with expectedReply.`);
 if(typeof trace.expectedReply!=="string")throw new Error(`Trace ${index}: expectedReply is required with question; candidateReply is optional when you replay with --agent.`);
 if(trace.candidateReply!==undefined&&typeof trace.candidateReply!=="string")throw new Error(`Trace ${index}: candidateReply must be a string.`);
 return {...trace,origin:trace.origin||"cli-import"};
}
