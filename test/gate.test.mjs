// The pull-request check: --fail-on-change and `tapeback check` block while a changed group is
// unmarked or marked Regression, and pass once every group is marked Expected, carried or not.
import test from 'node:test';
import {spawn} from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const dir=path.dirname(fileURLToPath(import.meta.url));const cli=path.resolve(dir,'../bin/tapeback.js');
const testKey='tbk_'+'y'.repeat(43);
let server,reply=()=>({}),requests=[];
function run(args,extraEnv={}){return new Promise((resolve,reject)=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tapeback-gate-'));
 const env={...process.env,TAPEBACK_CONFIG_HOME:home,TAPEBACK_KEY:testKey,TAPEBACK_URL:`http://127.0.0.1:${server.address().port}`,...extraEnv};
 for(const k of ['GITHUB_REPOSITORY','GITHUB_SHA','GITHUB_EVENT_PATH'])if(!(k in extraEnv))delete env[k];
 const child=spawn(process.execPath,[cli,...args],{env,stdio:['ignore','pipe','pipe']});let output='';
 child.stdout.on('data',b=>output+=b.toString());child.stderr.on('data',b=>output+=b.toString());child.on('error',reject);
 child.on('exit',code=>{fs.rmSync(home,{recursive:true,force:true});resolve({code,output});});
})}
const base={workspace:{id:'ws_gate',state:'active',cap:10000,usage:2},traceCount:2,durable:true,runs:[{id:'tb-run-2',count:2,changed:2,status:'pending',pull_request:'prompt v2'}]};
const group=(mark)=>({id:1,title:'Skipped a question',changed:true,count:2,mark});
test.before(async()=>{
 server=http.createServer(async(req,res)=>{
  let text='';for await(const c of req)text+=c;const body=JSON.parse(text||'{}');requests.push(body);
  res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({...base,...reply(body)}));
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));
});
test.after(()=>new Promise(r=>server.close(r)));

test('an unmarked group blocks the replay with exit code 2 and says how to clear it',async()=>{
 reply=()=>({runId:'tb-run-2',groups:[group(null)],gate:{pass:false,changedGroups:1,unmarked:1,regressions:0,carried:0}});
 const {code,output}=await run(['replay','--pr','prompt v2','--fail-on-change']);
 assert.equal(code,2);
 assert.match(output,/Skipped a question: 2 conversations — unmarked/);
 assert.match(output,/1 group unmarked\. Mark each group at http:\/\/127\.0\.0\.1:\d+\/app\/reports\/tb-run-2/);
 assert.match(output,/tapeback check --run tb-run-2/);
});

test('a group whose mark was carried from an earlier review lets the replay pass',async()=>{
 reply=()=>({runId:'tb-run-2',groups:[group({decision:'expected',reviewer:'Mikaela G.',carriedFrom:'tb-run-1'})],gate:{pass:true,changedGroups:1,unmarked:0,regressions:0,carried:1}});
 const {code,output}=await run(['replay','--pr','prompt v2','--fail-on-change']);
 assert.equal(code,0,output);
 assert.match(output,/expected, carried from tb-run-1 \(Mikaela G\.\)/);
 assert.match(output,/Every changed group is already marked Expected \(1 carried from earlier reviews\)/);
});

test('a Regression mark keeps the check blocked',async()=>{
 reply=(body)=>body.action==='check'?{check:{runId:'tb-run-2',pullRequest:'prompt v2',count:2,changed:2,pass:false,changedGroups:1,unmarked:0,regressions:1,carried:0,groups:[group({decision:'regression',reviewer:'Mikaela G.',carriedFrom:null})]}}:{};
 const {code,output}=await run(['check','--run','tb-run-2']);
 assert.equal(code,2);
 assert.match(output,/1 group marked Regression/);
 assert.equal(requests.at(-1).runId,'tb-run-2');
});

test('check passes once every group is marked Expected, and reads the latest run by default',async()=>{
 reply=(body)=>body.action==='check'?{check:{runId:'tb-run-2',pullRequest:'prompt v2',count:2,changed:2,pass:true,changedGroups:1,unmarked:0,regressions:0,carried:0,groups:[group({decision:'expected',reviewer:'Mikaela G.',carriedFrom:null})]}}:{};
 const {code,output}=await run(['check']);
 assert.equal(code,0,output);
 assert.match(output,/The check passes/);
 assert.equal(requests.at(-1).runId,undefined);
});

test('against a server without a gate, any change still blocks, as in 0.2',async()=>{
 reply=()=>({groups:[{id:1,title:'Skipped a question',changed:true,count:2}]});
 const {code}=await run(['replay','--fail-on-change']);
 assert.equal(code,2);
});

test('--github sends the pull request head commit and reports the status it set',async()=>{
 const event=path.join(os.tmpdir(),`tapeback-event-${process.pid}.json`);
 const head='b'.repeat(40);fs.writeFileSync(event,JSON.stringify({pull_request:{head:{sha:head}}}));
 reply=()=>({runId:'tb-run-2',groups:[group(null)],gate:{pass:false,changedGroups:1,unmarked:1,regressions:0,carried:0},github:{state:'pending',description:'1 of 1 changed group needs a mark',error:null}});
 const env={GITHUB_REPOSITORY:'acme/agent',GITHUB_SHA:'c'.repeat(40),GITHUB_EVENT_PATH:event};
 const {code,output}=await run(['replay','--pr','prompt v2','--github'],env);
 assert.equal(code,0,output);
 assert.deepEqual(requests.at(-1).github,{repo:'acme/agent',sha:head},'the head of the pull request, not the merge commit');
 assert.match(output,/GitHub status on acme\/agent@bbbbbbb: pending \(1 of 1 changed group needs a mark\)/);
 reply=()=>({runId:'tb-run-2',groups:[group(null)],gate:{pass:false,changedGroups:1,unmarked:1,regressions:0,carried:0},github:{error:'No GitHub token is saved in Settings, so the commit status was not set.'}});
 const missing=await run(['replay','--github'],env);
 assert.equal(missing.code,1,'an unset status must not pass silently');
 assert.match(missing.output,/No GitHub token/);
 fs.rmSync(event,{force:true});
});

test('--github outside GitHub Actions needs the repository and commit named',async()=>{
 const {code,output}=await run(['replay','--github']);
 assert.equal(code,1);assert.match(output,/--github-repo owner\/name and --github-sha/);
 reply=()=>({runId:'tb-run-2',groups:[],gate:{pass:true,changedGroups:0,unmarked:0,regressions:0,carried:0},github:{state:'success',description:'Nothing changed',error:null}});
 const named=await run(['replay','--github-repo','acme/agent','--github-sha','d'.repeat(40)]);
 assert.equal(named.code,0,named.output);assert.deepEqual(requests.at(-1).github,{repo:'acme/agent',sha:'d'.repeat(40)});
});

test('the GitHub Action passes its inputs through the environment, never into the script',()=>{
 const action=fs.readFileSync(path.resolve(dir,'../action.yml'),'utf8');
 const script=action.split('run: |')[1]||'';
 assert.ok(!script.includes('${{'),'no expression inside the shell script');
 assert.match(action,/TB_AGENT: \$\{\{ inputs.agent \}\}/);
 assert.match(action,/status\) args\+=\(--github\)/);
});
