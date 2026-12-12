// FORTRESS shadow publisher. No public read endpoint or client fallback.
export const REQUIRED=['lines.json','player-data/nba.json','player-data/nfl.json','player-data/nhl.json','player-data/mlb.json','brain/nfl-player-context.json','brain/intelligence.json'];
// Usage-history files for the player detail research box. Sent together or not at all, so an older workflow run still syncs.
export const EXTRA=['brain/redistribution-history.json','brain/nfl-share-history.json'];
export const PATHS=[...REQUIRED,...EXTRA];
export const AUD='urn:propsmacker:fortress-sync';
const ISS='https://token.actions.githubusercontent.com',PROJECT='https://qjwymlndcxycylsgxxca.supabase.co';
const ROOT=PROJECT+'/storage/v1/object/',PREFIX='ps-fortress-sandbox/auto-sync/';
const MAX=5*1024*1024,TOTAL=24*1024*1024,enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
export const digest=async b=>hex(await crypto.subtle.digest('SHA-256',b));
const decode=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const parse=s=>JSON.parse(dec.decode(decode(s)));
export function claimsValid(c,now){
 return c?.iss===ISS&&c.aud===AUD&&c.repository==='propsmacker/propsmacker-data'&&String(c.repository_id)==='1475209757'&&String(c.repository_owner_id)==='362125181'&&c.ref==='refs/heads/main'&&c.workflow_ref==='propsmacker/propsmacker-data/.github/workflows/fortress-sync.yml@refs/heads/main'&&['workflow_run','workflow_dispatch'].includes(c.event_name)&&c.runner_environment==='github-hosted'&&/^[a-f0-9]{40}$/.test(c.sha||'')&&/^[1-9]\d{0,11}$/.test(String(c.run_number))&&/^[1-9]\d{0,20}$/.test(String(c.run_id))&&Number.isSafeInteger(c.exp)&&Number.isSafeInteger(c.nbf)&&Number.isSafeInteger(c.iat)&&c.iat<=now+30&&c.nbf<=now&&c.exp>now&&c.exp-c.iat<=600&&c.iat>=now-600;
}
export async function verifyToken(token,fetchImpl,now){
 if(typeof token!=='string'||token.length>16000||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return null;
 try{
  const [h,p,s]=token.split('.'),header=parse(h),claims=parse(p);
  if(header.alg!=='RS256'||typeof header.kid!=='string'||!claimsValid(claims,now))return null;
  const r=await fetchImpl(ISS+'/.well-known/jwks',{redirect:'error',signal:AbortSignal.timeout(8000)});if(!r.ok)return null;
  const keys=(await r.json()).keys?.filter(k=>k.kid===header.kid&&k.kty==='RSA'&&(!k.alg||k.alg==='RS256')&&(!k.use||k.use==='sig'));if(keys?.length!==1)return null;
  const key=await crypto.subtle.importKey('jwk',keys[0],{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(s),enc.encode(h+'.'+p)))return null;
  return claims;
 }catch{return null}
}
async function bounded(stream,limit){
 if(!stream)throw Error('Missing body');
 const reader=stream.getReader(),parts=[];let n=0;
 try{while(true){const {value,done}=await reader.read();if(done)break;n+=value.byteLength;if(n>limit){await reader.cancel();throw Error('Size limit')}parts.push(value)}}finally{reader.releaseLock()}
 const all=new Uint8Array(n);let offset=0;for(const part of parts){all.set(part,offset);offset+=part.byteLength}return all;
}
export function validateBundle(input,claims,now){
 if(!input||input.revision!==claims.sha||!input.files||typeof input.files!=='object')return null;
 const keys=Object.keys(input.files),wanted=keys.length===REQUIRED.length?REQUIRED:keys.length===PATHS.length?PATHS:null;if(!wanted)return null;
 let total=0;const out=[];
 for(const path of wanted){
  if(!Object.hasOwn(input.files,path)||typeof input.files[path]!=='string')return null;
  const data=enc.encode(input.files[path]);total+=data.length;if(!data.length||data.length>MAX||total>TOTAL)return null;
  let j;try{j=JSON.parse(input.files[path])}catch{return null}
  if(!j||typeof j!=='object'||Array.isArray(j))return null;
  const stamp=Date.parse(j.generatedAt??j.updated);
  if(!Number.isFinite(stamp)||stamp>now+60000)return null;
  if(path==='lines.json'&&(!Array.isArray(j.games)||!['hardrock','hardrockbet'].includes(String(j.bookmaker).toLowerCase().replace(/[^a-z]/g,''))))return null;
  if(path.startsWith('player-data/')&&(j.league!==path.split('/')[1].split('.')[0]||!Array.isArray(j.TP)||!Array.isArray(j.teams)))return null;
  if(path==='brain/nfl-player-context.json'&&(!j.players||typeof j.players!=='object'))return null;
  if(path==='brain/intelligence.json'&&(!j.all||typeof j.all!=='object'))return null;
  if(EXTRA.includes(path)&&(j.version!==1||!Array.isArray(j.boxes)))return null;
  out.push({path,data,sourceAt:new Date(stamp).toISOString()});
 }
 return out;
}
export function nextSlot(current,run){
 if(current===null)return 'a';
 if(current?.version!==1||!['a','b'].includes(current.slot)||!Number.isSafeInteger(current.run)||run<=current.run)throw Error('Invalid or older publish');
 return current.slot==='a'?'b':'a';
}
export function makeHandler({service,fetchImpl=globalThis.fetch,clock=()=>Date.now()}){
 const reply=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
 const admin={apikey:service,...(service.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+service})};
 const req=(url,options={})=>fetchImpl(url,{...options,redirect:'error',signal:AbortSignal.timeout(12000)});
 const read=path=>req(ROOT+'authenticated/'+PREFIX+path,{headers:admin});
 const write=async(path,data)=>{
  const r=await req(ROOT+PREFIX+path,{method:'POST',headers:{...admin,'Content-Type':'application/json','x-upsert':'true','Cache-Control':'no-store'},body:data});if(!r.ok)throw Error('Write failed');
  const back=await read(path);if(!back.ok||await digest(await bounded(back.body,Math.max(data.length,1)))!==await digest(data))throw Error('Readback failed');
 };
 return async request=>{
  if(request.method!=='POST')return reply(405,{error:'Method not allowed'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1],claims=await verifyToken(token,fetchImpl,Math.floor(clock()/1000));
  if(!claims)return reply(401,{error:'Unauthorized workflow'});
  if(!service)return reply(503,{error:'Storage unavailable'});
  try{
   const input=JSON.parse(dec.decode(await bounded(request.body,TOTAL*2))),files=validateBundle(input,claims,clock());if(!files)return reply(400,{error:'Invalid snapshot'});
   const run=Number(claims.run_number),old=await read('current.json');
   let current=null,pointer=null;if(old.ok){pointer=await bounded(old.body,32768);current=JSON.parse(dec.decode(pointer));}else if(![400,404].includes(old.status))throw Error('Pointer lookup failed');
   if(current?.run===run&&current.revision===input.revision){
    // A repeated run must prove the same complete bundle still exists.
    if(current.version!==1||!['a','b'].includes(current.slot)||!Array.isArray(current.files)||current.files.length!==files.length)throw Error('Invalid retry manifest');
    const check=async(path,size,expected)=>{
     const response=await read(path);if(!response.ok)throw Error('Retry read failed');
     const raw=await bounded(response.body,size);
     if(raw.length!==size||await digest(raw)!==expected)throw Error('Retry integrity failed');
    };
    const pointerHash=await digest(pointer);
    await check(current.slot+'/manifest.json',pointer.length,pointerHash);
    for(const f of files){
     const rows=current.files.filter(x=>x?.path===f.path),hash=await digest(f.data);
     if(rows.length!==1||rows[0].bytes!==f.data.length||rows[0].sha256!==hash||rows[0].sourceAt!==f.sourceAt)throw Error('Retry bundle mismatch');
     await check(current.slot+'/'+f.path,f.data.length,hash);
    }
    await check('current.json',pointer.length,pointerHash);
    return reply(200,{verified:true,unchanged:true,revision:input.revision,files:files.length,bytes:files.reduce((sum,f)=>sum+f.data.length,0)});
   }
   const slot=nextSlot(current,run),manifest={version:1,slot,run,revision:input.revision,verifiedAt:new Date(clock()).toISOString(),files:[]};
   for(const f of files){
    // No regressions in source timestamps relative to prior complete snapshot.
    const prior=current?.files?.find(x=>x.path===f.path);
    if(prior&&Date.parse(f.sourceAt)<Date.parse(prior.sourceAt))throw Error('Source timestamp regressed');
    await write(slot+'/'+f.path,f.data);
    manifest.files.push({path:f.path,bytes:f.data.length,sha256:await digest(f.data),sourceAt:f.sourceAt});
   }
   const raw=enc.encode(JSON.stringify(manifest));
   await write(slot+'/manifest.json',raw);
   // Only publish the pointer after every object and manifest has passed readback.
   await write('current.json',raw);
   return reply(200,{verified:true,revision:manifest.revision,slot,files:manifest.files.length,bytes:manifest.files.reduce((s,f)=>s+f.bytes,0)});
  }catch{console.warn('FORTRESS shadow sync failed');return reply(503,{error:'Private synchronization not verified'});}
 };
}
