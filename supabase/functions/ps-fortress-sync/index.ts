import {makeHandler} from './sync.mjs';
let service='';
try{service=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default||'';}catch{}
if(!service.startsWith('sb_secret_'))service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
Deno.serve(makeHandler({service}));
