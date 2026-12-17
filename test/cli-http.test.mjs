import test from 'node:test';
import {spawn} from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const dir=path.dirname(fileURLToPath(import.meta.url));const cli=path.resolve(dir,'../bin/tapeback.js');
const testKey='tbk_'+'x'.repeat(43);
function run(args,home){return new Promise((resolve,reject)=>{
 const child=spawn(process.execPath,[cli,...args],{env:{...process.env,TAPEBACK_CONFIG_HOME:home,TAPEBACK_KEY:testKey,TAPEBACK_URL:`http://127.0.0.1:${server.address().port}`},stdio:['ignore','pipe','pipe']});let output='';
 child.stdout.on('data',b=>output+=b.toString());child.stderr.on('data',b=>output+=b.toString());child.on('error',reject);child.on('exit',code=>code===0?resolve(output):reject(new Error(output)));
})}
let server,requests=[];
test.before(async()=>{
 server=http.createServer(async(req,res)=>{
  let text='';for await(const c of req)text+=c;
  const body=JSON.parse(text||'{}');
  requests.push({action:body.action,body,authorization:req.headers.authorization});
  const id='ws_mock_owner';
  const data={workspace:{id,state:'active',cap:10000,usage:1},traceCount:requests.filter(r=>r.action==='import').length,reportId:'tb-mock',durable:true,runs:[{id:'tb-mock-run',count:2,changed:1,status:'pending',pull_request:body.pr||'CI comparison'}]};
  res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(body.action==='revoke'?{revoked:true}:data));
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));
});
test('CLI authenticates a full comparison, locally strips sensitive inputs and revokes key',async(t)=>{
 const home=fs.mkdtempSync(path.resolve(dir,'fixture-'));const data=path.resolve(dir,'fixture-rules.json');const traces=path.resolve(dir,'fixture-traces.jsonl');
 fs.writeFileSync(data,JSON.stringify({email:true,cards:true}));
 fs.writeFileSync(traces,JSON.stringify({question:'sample@example.invalid',apiKey:'mapped-key',expectedReply:'Can I get the order?',candidateReply:'Tool called: order lookup first.'})+'\n');
 const outputs=[];outputs.push(await run(['--version'],home));outputs.push(await run(['login','--key',testKey],home));
 outputs.push(await run(['rules','save',data],home));outputs.push(await run(['import','--file',traces],home));outputs.push(await run(['replay','--pr','Reference versus candidate'],home));
 outputs.push(await run(['report'],home));outputs.push(await run(['logout'],home));
 assert(fs.existsSync(path.join(home,'session.json'))===false,'local credential cache deleted');
 assert.deepEqual(requests.map(r=>r.action),['report','redaction','import','replay','report','revoke']);
 for(const request of requests)assert.equal(request.authorization,`Bearer ${testKey}`);
 assert(!requests[2].body.traces[0].question.includes('sample@example.invalid'));
 assert(!('apiKey' in requests[2].body.traces[0]));
 assert(outputs[4].includes('/app/reports/tb-mock-run'));
 assert(!outputs.join('\n').includes(testKey),'no raw secret echoed to logs');
 fs.rmSync(home,{recursive:true,force:true});fs.rmSync(data);fs.rmSync(traces);
});
test.after(()=>new Promise(r=>server.close(r)));
