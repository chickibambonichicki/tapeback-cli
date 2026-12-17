import test from 'node:test';import assert from 'node:assert/strict';
import {readJsonRules,redact,expectedUrl,normalizeTrace} from '../lib/redaction.mjs';
import {Client} from '../lib/client.mjs';
test('rules must be explicit valid JSON',()=>{
 assert.deepEqual(readJsonRules('{"email":true,"cards":false}'),{email:true,cards:false});
 assert.throws(()=>readJsonRules('redact_emails: true'),/JSON/);
 assert.throws(()=>readJsonRules('{}'));
});
test('recorded array can retain reference-equivalent behavior',()=>{
 const value='reference reply';
 const result=normalizeTrace(JSON.stringify({question:'Do this',expectedReply:value,candidateReply:value}),1);
 assert.equal(result.expectedReply,value);
});
test('local agent matches and strips credentials before fetch',()=>{
 const processed=redact({question:'sample@example.invalid',apiKey:'cannot-leak',messages:[{content:'also@example.invalid'}]},readJsonRules('{"email":true,"cards":true}'));
 assert.deepEqual(processed,{question:'[redacted-email]',messages:[{content:'[redacted-email]'}]});
});
test('production default is secure, localhost allowed for tests',()=>{
 assert.equal(expectedUrl(null),'https://tapeback.codes');
 const c=new Client('http://127.0.0.1:1234/api/','tbk_'+'a'.repeat(43));assert.equal(c.origin,'http://127.0.0.1:1234');
 assert.throws(()=>new Client('http://public.example.com','tbk_'+'a'.repeat(43)),/HTTPS/);
 assert.throws(()=>new Client(null,'not-a-key'));
});
test('malformed traces gate outfield misspecification',()=>{
 assert.throws(()=>normalizeTrace('null',1));
 assert.throws(()=>normalizeTrace('{"question":"looks okay"}',2),/candidateReply/);
});
