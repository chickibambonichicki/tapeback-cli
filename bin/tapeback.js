#!/usr/bin/env node
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {Client} from '../lib/client.mjs';
import {readJsonRules,redact,normalizeTrace} from '../lib/redaction.mjs';
const pieces=process.argv.slice(2),command=pieces[0];
const get=(flag)=>{const i=pieces.indexOf(flag);return i<0?null:pieces[i+1]};
const version='0.1.0';
const options={home:process.env.TAPEBACK_CONFIG_HOME || path.join(process.env.APPDATA||process.env.XDG_CONFIG_HOME||path.join(os.homedir(),'.config'),'tapeback')};
function readConfig(){try{return JSON.parse(fs.readFileSync(path.join(options.home,'session.json'),'utf8'))}catch{return {}}}
function writeConfig(config){fs.mkdirSync(options.home,{recursive:true,mode:0o700});const target=path.join(options.home,'session.json');const temp=target+'.tmp';fs.writeFileSync(temp,JSON.stringify(config),{mode:0o600});fs.renameSync(temp,target);fs.chmodSync(target,0o600);}
function help(){
 console.log(`tapeback ${version}
Compare explicit expected and candidate responses, then complete named review in the workspace.

  tapeback login --key tbk_...                            Save a revocable workspace key
  tapeback whoami                                     Verify server ownership and usage
  tapeback rules save redaction.json                     Save redaction locally and remotely
  tapeback import --file traces.jsonl                   Import 1–2 sanitized traces
  tapeback replay --pr "agent prompt refinement"        Create a durable persisted comparison
  tapeback report                                     List latest comparison URLs
  tapeback logout [--local]                           Revoke remote key and remove local cache

Endpoints: TAPEBACK_URL defaults to https://tapeback.codes
Configuration: TAPEBACK_CONFIG_HOME overrides the local user-config directory.
`);
}
const samples=[
 {question:'I was charged twice; can you check my order?',expectedReply:'Could you give me the order number?',candidateReply:'Tool called: order lookup before asking.',origin:'labelled-cli-sample'},
 {question:'Please refund the duplicate charge for the sample order.',expectedReply:'I will verify the order before issuing a refund.',candidateReply:'Refund applied before your authorization check.',origin:'labelled-cli-sample'}
];
try{
 if(!command||command==='--help'||command==='help'){help();process.exit(0)}
 if(command==='--version'||command==='-v'){console.log(version);process.exit(0)}
 const config=readConfig();
 if(command==='login'){
  const token=get('--key')||process.env.TAPEBACK_KEY;if(!token)throw new Error('Use tapeback login --key with a key issued in this workspace.');
  const origin=get('--url')||process.env.TAPEBACK_URL||config.url;const client=new Client(origin,token);const session=await client.request('report');
  writeConfig({...config,token,url:client.origin});console.log(`Verified workspace ${session.workspace.id}. ${session.traceCount} saved traces. Mode: durable.`);process.exit(0);
 }
 if(command==='logout' && get('--local')){fs.rmSync(path.join(options.home,'session.json'),{force:true});console.log('Local key cache removed.');process.exit(0)}
 const client=new Client(get('--url')||process.env.TAPEBACK_URL||config.url,process.env.TAPEBACK_KEY||config.token);
 if(command==='logout'){
  await client.request('revoke');fs.rmSync(path.join(options.home,'session.json'),{force:true});console.log('Workspace key revoked, local cache cleared.');process.exit(0)
 }
 if(command==='rules' && pieces[1]==='save'){
  const file=pieces[2];if(!file)throw new Error('Specify redaction.json after save.');
  const rules=readJsonRules(fs.readFileSync(file,'utf8'));const session=await client.request('redaction',{email:rules.email,cards:true});
  writeConfig({...config,rules});console.log('Redaction saved and confirmed remotely.');
 }else if(command==='import'){
  const file=get('--file');let raw;
  if(pieces.includes('--sample'))raw=samples.map(v=>JSON.stringify(v)).join('\n');else if(file)raw=fs.readFileSync(file,'utf8');else throw new Error('Use --file traces.jsonl or the explicitly labelled --sample.');
  const rules=readConfig().rules||{email:true,cards:true};
  const traces=raw.split(String.fromCharCode(10)).filter(Boolean).slice(0,2).map((line,i)=>redact(normalizeTrace(line,i+1),rules));

  if(!traces.length)throw new Error('At least one trace is required.');
  const payload=JSON.stringify(traces);if(Buffer.byteLength(payload)>1_000_000)throw new Error('Trace import exceeds 1MB.');
  const result=await client.request('import',{traces});console.log(`Imported ${result.traceCount} persisted sanitized traces.`);
 }else if(command==='replay'){
  const result=await client.request('replay',{pr:get('--pr')||'CLI candidate comparison'});
  console.log(`Persisted ${result.runs[0].count} trace comparison(s), changed: ${result.runs[0].changed}.`);
  console.log(`Review required in the workspace: ${client.origin}/app/reports/${result.runs[0].id}`);
 }else if(command==='whoami'){
  const result=await client.request('report');console.log(JSON.stringify({version,workspace:result.workspace,durable:result.durable,traceCount:result.traceCount},null,2));
 }else if(command==='report'){
  const result=await client.request('report');
  if(!result.runs.length)console.log('No persisted comparisons yet.');else console.log(result.runs.map(r=>`${r.count} traces · ${r.changed} changed · ${r.pull_request}
${client.origin}/app/reports/${r.id}`).join(String.fromCharCode(10,10)));
 }else{help();throw new Error(`Unknown command: ${command}`)}
}catch(error){console.error(`tapeback: ${error.message}`);process.exitCode=1;}
