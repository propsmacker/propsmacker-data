import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {claimsValid,verifyToken,validateBundle,nextSlot,PATHS,AUD} from '../supabase/functions/ps-fortress-sync/sync.mjs';
const now=1796500000,sha='a'.repeat(40);
const claims={iss:'https://token.actions.githubusercontent.com',aud:AUD,repository:'propsmacker/propsmacker-data',repository_id:'1475209757',repository_owner_id:'362125181',ref:'refs/heads/main',workflow_ref:'propsmacker/propsmacker-data/.github/workflows/fortress-sync.yml@refs/heads/main',event_name:'workflow_run',runner_environment:'github-hosted',sha,run_number:'42',run_id:'12345',iat:now-10,nbf:now-10,exp:now+200};
test('only exact trusted workflow identity and unexpired claims accepted',()=>{
 assert.equal(claimsValid(claims,now),true);
 for(const x of [{repository_id:'1'},{repository_owner_id:'2'},{ref:'refs/heads/evil'},{event_name:'pull_request'},{workflow_ref:'other'},{aud:'other'},{exp:now},{runner_environment:'self-hosted'}])assert.equal(claimsValid({...claims,...x},now),false);
});
test('signature checked, never trusts unsigned claims',async()=>{
 const pair=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const jwk={...await crypto.subtle.exportKey('jwk',pair.publicKey),kid:'test',alg:'RS256',use:'sig'};
 const b64=x=>Buffer.from(x).toString('base64url'),prefix=b64(JSON.stringify({alg:'RS256',kid:'test'}))+'.'+b64(JSON.stringify(claims));
 const sig=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',pair.privateKey,new TextEncoder().encode(prefix));
 const fetch=async url=>{assert.equal(url,'https://token.actions.githubusercontent.com/.well-known/jwks');return Response.json({keys:[jwk]})};
 assert.equal((await verifyToken(prefix+'.'+b64(sig),fetch,now)).sha,sha);
 assert.equal(await verifyToken(prefix+'.'+b64(new Uint8Array(256)),fetch,now),null);
});
test('strict fixed bundle, source timestamps and hard rock schema',()=>{
 const updated=new Date(now*1000).toISOString(),files=Object.fromEntries(PATHS.map(p=>[p,JSON.stringify(p==='lines.json'?{updated,bookmaker:'hardrockbet',games:[]}:p.startsWith('player-data/')?{generatedAt:updated,league:p.split('/')[1].split('.')[0],TP:[],teams:[]}:p.includes('nfl-player')?{updated,players:{}}:{updated,all:{}})]));
 assert.equal(validateBundle({revision:sha,files},claims,now*1000).length,7);
 assert.equal(validateBundle({revision:'b'.repeat(40),files},claims,now*1000),null);
 assert.equal(validateBundle({revision:sha,files:{...files,'other.json':'{}'}},claims,now*1000),null);
 assert.equal(validateBundle({revision:sha,files:{...files,'lines.json':JSON.stringify({updated,bookmaker:'Other',games:[]})}},claims,now*1000),null);
});
test('alternate slots and reject older runs',()=>{
 assert.equal(nextSlot(null,1),'a');assert.equal(nextSlot({version:1,slot:'a',run:1},2),'b');assert.equal(nextSlot({version:1,slot:'b',run:2},3),'a');assert.throws(()=>nextSlot({version:1,slot:'b',run:2},1));
});

test('actual checked-in seven feed files pass local bundle validation',()=>{
 const files=Object.fromEntries(PATHS.map(p=>[p,fs.readFileSync(p,'utf8')]));
 const latest=Math.max(...Object.values(files).map(raw=>{const j=JSON.parse(raw);return Date.parse(j.generatedAt??j.updated)}));
 assert.ok(Number.isFinite(latest));assert.equal(validateBundle({revision:sha,files},claims,latest).length,7);
});
