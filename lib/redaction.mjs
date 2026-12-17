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
export function normalizeTrace(line,index){const trace=JSON.parse(line);if(!trace||typeof trace!=='object'||Array.isArray(trace))throw new Error(`Trace ${index}: must be a JSON object.`);if(typeof trace.question!=='string')throw new Error(`Trace ${index}: question is required.`);if(typeof trace.expectedReply!=='string'||typeof trace.candidateReply!=='string')throw new Error(`Trace ${index}: expectedReply and candidateReply are required for this deterministic comparison.`);return {...trace,origin:trace.origin||'cli-import'};}
