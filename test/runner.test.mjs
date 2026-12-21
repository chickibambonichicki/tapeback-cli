import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseStep,replayTapes,runAgent} from '../lib/runner.mjs';

const dir=path.dirname(fileURLToPath(import.meta.url));const cli=path.resolve(dir,'../bin/tapeback.js');
const key='tbk_'+'y'.repeat(43);
// A stand-in for the customer's agent: reads the conversation, asks for a tool when an order is
// mentioned and nothing was looked up yet, otherwise answers.
const agentFile=path.join(os.tmpdir(),`tapeback-agent-${process.pid}.mjs`);
fs.writeFileSync(agentFile,`let s='';process.stdin.on('data',c=>s+=c).on('end',()=>{const {messages}=JSON.parse(s);const last=messages.at(-1);
if(last.role==='user'&&/order/i.test(last.content))console.log(JSON.stringify({tool:'lookup_order',args:{}}));
else if(last.role==='tool')console.log('Your order has shipped.');else console.log('Happy to help!');});`);
const agent=`"${process.execPath}" "${agentFile}"`;

test('a step is plain text or JSON',()=>{
 assert.deepEqual(parseStep('Hello'),{content:'Hello'});
 assert.deepEqual(parseStep('{"content":"Hi"}'),{content:'Hi'});
 assert.deepEqual(parseStep('{"tool":"lookup","args":{"id":1}}'),{tool:'lookup',args:{id:1}});
 assert.throws(()=>parseStep('  '),/nothing/);
});

test('the agent runs once per recorded agent step, with the tape up to that step',async()=>{
 const tapes=[{id:'t1',messages:[{role:'user',content:'Where is order 9?'},{role:'agent',content:'Which order?'},{role:'user',content:'9'},{role:'agent',tool:'lookup_order',args:{id:9}},{role:'tool',result:{shipped:true}},{role:'agent',content:'It shipped.'}]}];
 const {steps,results}=await replayTapes(tapes,agent,{concurrency:2});
 assert.equal(steps,3);
 assert.deepEqual(results[0].steps.map(s=>s.index),[1,3,5]);
 assert.deepEqual(results[0].steps[0].candidate,{tool:'lookup_order',args:{}});
 assert.deepEqual(results[0].steps[2].candidate,{content:'Your order has shipped.'});
});

test('a failing agent names the tape and step',async()=>{
 await assert.rejects(()=>runAgent(`"${process.execPath}" -e "process.exit(3)"`,{messages:[]}),/exited with 3/);
 await assert.rejects(()=>replayTapes([{id:'tx',messages:[{role:'user',content:'a'},{role:'agent',content:'b'}]}],`"${process.execPath}" -e "process.exit(1)"`),/Tape tx, step 1/);
});

let server;const requests=[];
function cliRun(args,home){return new Promise((resolve)=>{
 const child=spawn(process.execPath,[cli,...args],{env:{...process.env,TAPEBACK_CONFIG_HOME:home,TAPEBACK_KEY:key,TAPEBACK_URL:`http://127.0.0.1:${server.address().port}`},stdio:['ignore','pipe','pipe']});
 let out='';child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>out+=b);child.on('exit',code=>resolve({code,out}));
})}
test.before(async()=>{
 server=http.createServer(async(req,res)=>{
  let text='';for await(const c of req)text+=c;const body=JSON.parse(text||'{}');requests.push(body);
  const base={workspace:{id:'ws',state:'active',usage:0,cap:10000},traceCount:requests.filter(r=>r.action==='import').reduce((n,r)=>n+r.traces.length,0),durable:true,runs:[{id:'tb-run',count:2,changed:1,status:'pending',pull_request:body.pr}]};
  let data=base;
  if(body.action==='tapes')data={...base,tapes:[{id:'a',question:'Order 5?',messages:[{role:'user',content:'Order 5?'},{role:'agent',content:'Which order?'}]},{id:'b',question:'Hi',messages:[{role:'user',content:'Hi'},{role:'agent',content:'Happy to help!'}]}]};
  if(body.action==='replay')data={...base,groups:[{id:1,title:'Skipped a question and called a tool',changed:true,count:1},{id:2,title:'No changes grouped',changed:false,count:1}]};
  res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(data));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
});
test.after(()=>{fs.rmSync(agentFile,{force:true});return new Promise(r=>server.close(r));});

test('import sends every line, in parts, and refuses a file with a bad line',async()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tb-home-'));const file=path.join(home,'tapes.jsonl');
 fs.writeFileSync(file,Array.from({length:250},(_,i)=>JSON.stringify({messages:[{role:'user',content:`q${i} write to a${i}@example.invalid`},{role:'assistant',content:'ok'}]})).join('\n'));
 const ok=await cliRun(['import','--file',file],home);
 assert.equal(ok.code,0,ok.out);
 const parts=requests.filter(r=>r.action==='import');
 assert.deepEqual(parts.map(p=>p.traces.length),[200,50]);
 assert.ok(!JSON.stringify(parts).includes('@example.invalid'));
 fs.appendFileSync(file,'\n{"messages":[{"role":"robot","content":"x"}]}\nnot json');
 const bad=await cliRun(['import','--file',file],home);
 assert.equal(bad.code,1);assert.match(bad.out,/2 lines could not be read; nothing was imported/);assert.match(bad.out,/Trace 252: not valid JSON/);
 assert.equal(requests.filter(r=>r.action==='import').length,2);
 fs.rmSync(home,{recursive:true,force:true});
});

test('replay --agent runs the agent on the workspace tapes and uploads the steps',async()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'tb-home-'));
 const res=await cliRun(['replay','--agent',agent,'--pr','prompt v2','--scope','all','--fail-on-change'],home);
 assert.equal(res.code,2,res.out);
 const tapesReq=requests.find(r=>r.action==='tapes');assert.equal(tapesReq.scope,'all');assert.equal(tapesReq.sample,100);
 const replay=requests.filter(r=>r.action==='replay').at(-1);
 assert.equal(replay.pr,'prompt v2');
 assert.deepEqual(replay.results,[{traceId:'a',steps:[{index:1,candidate:{tool:'lookup_order',args:{}}}]},{traceId:'b',steps:[{index:1,candidate:{content:'Happy to help!'}}]}]);
 assert.match(res.out,/Skipped a question and called a tool: 1 conversation/);
 assert.match(res.out,/\/app\/reports\/tb-run/);
 assert.match(res.out,/review before merging/);
 fs.rmSync(home,{recursive:true,force:true});
});
