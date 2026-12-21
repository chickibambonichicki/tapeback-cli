#!/usr/bin/env node
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {Client} from '../lib/client.mjs';
import {readJsonRules,redact,normalizeTrace} from '../lib/redaction.mjs';
import {replayTapes} from '../lib/runner.mjs';
const pieces=process.argv.slice(2),command=pieces[0];
const get=(flag)=>{const i=pieces.indexOf(flag);return i<0?null:pieces[i+1]};
const has=(flag)=>pieces.includes(flag);
const version='0.4.0';
const options={home:process.env.TAPEBACK_CONFIG_HOME || path.join(process.env.APPDATA||process.env.XDG_CONFIG_HOME||path.join(os.homedir(),'.config'),'tapeback')};
function readConfig(){try{return JSON.parse(fs.readFileSync(path.join(options.home,'session.json'),'utf8'))}catch{return {}}}
function writeConfig(config){fs.mkdirSync(options.home,{recursive:true,mode:0o700});const target=path.join(options.home,'session.json');const temp=target+'.tmp';fs.writeFileSync(temp,JSON.stringify(config),{mode:0o600});fs.renameSync(temp,target);fs.chmodSync(target,0o600);}
function help(){
 console.log(`tapeback ${version}
Replay recorded conversations against your changed agent in CI, then review every changed group in the workspace.

  tapeback login --key tbk_...                     Save a revocable workspace key
  tapeback whoami                                  Verify server ownership and usage
  tapeback rules save redaction.json               Save redaction locally and remotely
  tapeback import --file tapes.jsonl               Import every tape in the file (sent in parts)
  tapeback import --sample                         Import two labelled example tapes
  tapeback replay --agent "node agent.js"          Run your agent on each recorded step and compare
          [--scope week|latest-import|all] [--sample 100] [--concurrency 4] [--timeout 60]
          [--pr "prompt v2"] [--fail-on-change] [--github]
  tapeback replay [--pr "…"]                       Compare candidate steps already in the latest import
  tapeback check [--run tb-…]                      Exit 0 once every changed group of the run (default:
                                                   the latest) is marked Expected, 2 while it is not
  tapeback report                                  List latest comparison URLs
  tapeback logout [--local]                        Revoke remote key and remove local cache

The agent command reads {"tape","step","messages"} JSON on stdin and prints its next step:
plain text, {"content":"…"} or {"tool":"…","args":{…}}. Tool results come from the tape.

--github (in GitHub Actions) puts the run's check on the pull request's commit as a "Tapeback"
status that turns green once every changed group is marked Expected, without a new CI run. It
needs a GitHub token saved in the workspace settings. Elsewhere: --github-repo owner/name
--github-sha <commit>.

--fail-on-change exits 2 while any changed group is unmarked or marked Regression. Marks
carry to later runs that show the same change on the same recorded steps, so re-running the
job after the review passes; tapeback check re-reads the marks without a new replay.

Endpoints: TAPEBACK_URL defaults to https://tapeback.codes
Configuration: TAPEBACK_CONFIG_HOME overrides the local user-config directory.
`);
}
const samples=[
 {question:'I was charged twice; can you check my order?',expectedReply:'Could you give me the order number?',candidateReply:'Tool called: order lookup before asking.',origin:'labelled-cli-sample'},
 {question:'Please refund the duplicate charge for the sample order.',expectedReply:'I will verify the order before issuing a refund.',candidateReply:'Refund applied before your authorization check.',origin:'labelled-cli-sample'}
];
const markText=(m)=>m?` — ${m.decision}${m.carriedFrom?`, carried from ${m.carriedFrom}`:''} (${m.reviewer})`:' — unmarked';
const blockText=(g)=>[g.unmarked?`${g.unmarked} group${g.unmarked===1?'':'s'} unmarked`:'',g.regressions?`${g.regressions} group${g.regressions===1?'':'s'} marked Regression`:''].filter(Boolean).join(', ');
// Where the check goes on GitHub: --github reads the repository and the pull request's head
// commit from GitHub Actions; --github-repo and --github-sha name them anywhere else.
function githubTarget(){
 if(!has('--github')&&!get('--github-repo'))return null;
 let repo=get('--github-repo')||process.env.GITHUB_REPOSITORY||'';let sha=get('--github-sha')||'';
 if(!sha){sha=process.env.GITHUB_SHA||'';try{const event=JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));sha=event.pull_request?.head?.sha||sha;}catch{}}
 if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)||!/^[0-9a-f]{40}$/i.test(sha))throw new Error('--github needs GitHub Actions, or --github-repo owner/name and --github-sha <40-character commit>.');
 return {repo,sha};
}
const PART_TRACES=200,PART_BYTES=900_000;
function parts(traces){
 const out=[];let cur=[];let size=2;
 for(const t of traces){const n=Buffer.byteLength(JSON.stringify(t))+1;if(n>PART_BYTES)throw new Error('One tape is larger than 900 KB; trim it before import.');if(cur.length&&(cur.length>=PART_TRACES||size+n>PART_BYTES)){out.push(cur);cur=[];size=2;}cur.push(t);size+=n;}
 if(cur.length)out.push(cur);return out;
}
try{
 if(!command||command==='--help'||command==='help'){help();process.exit(0)}
 if(command==='--version'||command==='-v'){console.log(version);process.exit(0)}
 const config=readConfig();
 if(command==='login'){
  const token=get('--key')||process.env.TAPEBACK_KEY;if(!token)throw new Error('Use tapeback login --key with a key issued in this workspace.');
  const origin=get('--url')||process.env.TAPEBACK_URL||config.url;const client=new Client(origin,token);const session=await client.request('report');
  writeConfig({...config,token,url:client.origin});console.log(`Verified workspace ${session.workspace.id}. ${session.traceCount} saved traces. Mode: durable.`);process.exit(0);
 }
 if(command==='logout' && has('--local')){fs.rmSync(path.join(options.home,'session.json'),{force:true});console.log('Local key cache removed.');process.exit(0)}
 const client=new Client(get('--url')||process.env.TAPEBACK_URL||config.url,process.env.TAPEBACK_KEY||config.token);
 if(command==='logout'){
  await client.request('revoke');fs.rmSync(path.join(options.home,'session.json'),{force:true});console.log('Workspace key revoked, local cache cleared.');process.exit(0)
 }
 if(command==='rules' && pieces[1]==='save'){
  const file=pieces[2];if(!file)throw new Error('Specify redaction.json after save.');
  const rules=readJsonRules(fs.readFileSync(file,'utf8'));await client.request('redaction',{email:rules.email,cards:true});
  writeConfig({...config,rules});console.log('Redaction saved and confirmed remotely.');
 }else if(command==='import'){
  const file=get('--file');let raw;
  if(has('--sample'))raw=samples.map(v=>JSON.stringify(v)).join('\n');else if(file)raw=fs.readFileSync(file,'utf8');else throw new Error('Use --file tapes.jsonl or the explicitly labelled --sample.');
  const rules=readConfig().rules||{email:true,cards:true};
  const lines=raw.split(/\r?\n/).map((line,i)=>({line:line.trim(),n:i+1})).filter(l=>l.line);
  if(!lines.length)throw new Error('The file has no tapes.');
  const traces=[];const errors=[];
  for(const {line,n} of lines){try{traces.push(redact(normalizeTrace(line,n),rules))}catch(e){errors.push(e.message)}}
  if(errors.length)throw new Error(`${errors.length} line${errors.length===1?'':'s'} could not be read; nothing was imported.\n  ${errors.slice(0,10).join('\n  ')}${errors.length>10?`\n  …and ${errors.length-10} more`:''}`);
  let imported=0;let result;
  for(const part of parts(traces)){result=await client.request('import',{traces:part});imported+=part.length;if(traces.length>PART_TRACES)console.log(`  ${imported} of ${traces.length} imported…`);}
  console.log(`Imported ${imported} redacted tape${imported===1?'':'s'}. The workspace now holds ${result.traceCount}.`);
 }else if(command==='replay'){
  const pr=get('--pr')||'CLI candidate comparison';
  const github=githubTarget();
  let result;
  if(get('--agent')){
   const scope=get('--scope')||'week';
   const sample=Math.max(1,Math.min(500,Number(get('--sample')||100)||100));
   const {tapes}=await client.request('tapes',{scope,sample});
   if(!tapes.length)throw new Error(`No tapes in scope "${scope}". Import tapes first, or use --scope all.`);
   console.log(`Replaying ${tapes.length} tape${tapes.length===1?'':'s'} against: ${get('--agent')}`);
   let last=0;
   const {steps,results}=await replayTapes(tapes,get('--agent'),{timeoutMs:Math.max(1,Number(get('--timeout')||60))*1000,concurrency:Math.max(1,Math.min(16,Number(get('--concurrency')||4)||4)),onProgress:(d,t)=>{if(d===t||d-last>=25){last=d;console.log(`  ${d} of ${t} agent steps`)}}});
   const body=JSON.stringify({results});if(Buffer.byteLength(body)>1_000_000)throw new Error('The replay results exceed 1 MB; lower --sample.');
   result=await client.request('replay',{pr,results,...(github?{github}:{})});
   console.log(`Replayed ${steps} agent step${steps===1?'':'s'} in ${tapes.length} tape${tapes.length===1?'':'s'}.`);
  }else{
   result=await client.request('replay',{pr,scope:get('--scope')||'latest-import',...(github?{github}:{})});
  }
  const run=result.runs[0];
  console.log(`Persisted ${run.count} conversation comparison(s), changed: ${run.changed}.`);
  for(const g of (result.groups||[]).filter(g=>g.changed))console.log(`  · ${g.title}: ${g.count} conversation${g.count===1?'':'s'}${markText(g.mark)}`);
  const runId=result.runId||run.id;const url=`${client.origin}/app/reports/${runId}`;
  // A server before 0.3 sends no gate: then any change blocks, as 0.2 did.
  const changedAny=Number(run.changed)>0;
  const gate=result.gate||{pass:!changedAny,unmarked:changedAny?1:0,regressions:0,carried:0,changedGroups:changedAny?1:0};
  console.log(gate.pass?(gate.changedGroups?`Every changed group is already marked Expected${gate.carried?` (${gate.carried} carried from earlier reviews)`:''}: ${url}`:`Nothing changed: ${url}`):`Review required in the workspace: ${url}`);
  if(github){
   const g=result.github;
   if(!g)throw new Error('This Tapeback server does not set GitHub statuses yet.');
   if(g.error){console.error(`tapeback: ${g.error}`);process.exitCode=1;}
   else console.log(`GitHub status on ${github.repo}@${github.sha.slice(0,7)}: ${g.state} (${g.description}).`);
  }
  if(has('--fail-on-change')&&!gate.pass){console.error(result.gate?`tapeback: ${blockText(gate)}. Mark each group at ${url}, then re-run this job or run tapeback check --run ${runId}.`:`tapeback: ${run.changed} conversation${Number(run.changed)===1?'':'s'} changed; review before merging: ${url}`);process.exitCode=2;}
 }else if(command==='check'){
  const {check}=await client.request('check',get('--run')?{runId:get('--run')}:{});
  if(!check)throw new Error('This server does not offer check yet.');
  const url=`${client.origin}/app/reports/${check.runId}`;
  console.log(`${check.pullRequest||check.runId}: ${check.count} replayed, ${check.changed} changed, ${check.changedGroups} changed group${check.changedGroups===1?'':'s'}.`);
  for(const g of (check.groups||[]).filter(g=>g.changed))console.log(`  · ${g.title}: ${g.count} conversation${g.count===1?'':'s'}${markText(g.mark)}`);
  if(check.pass)console.log(`The check passes: ${url}`);
  else{console.error(`tapeback: ${blockText(check)}: ${url}`);process.exitCode=2;}
 }else if(command==='whoami'){
  const result=await client.request('report');console.log(JSON.stringify({version,workspace:result.workspace,durable:result.durable,traceCount:result.traceCount},null,2));
 }else if(command==='report'){
  const result=await client.request('report');
  if(!result.runs.length)console.log('No persisted comparisons yet.');else console.log(result.runs.map(r=>`${r.count} traces · ${r.changed} changed · ${r.gate?(r.gate.pass?'check passes':'check blocked'):(r.status||'pending')} · ${r.pull_request}
${client.origin}/app/reports/${r.id}`).join(String.fromCharCode(10,10)));
 }else{help();throw new Error(`Unknown command: ${command}`)}
}catch(error){console.error(`tapeback: ${error.message}`);process.exitCode=1;}
