// Preloaded before Pi or any extension. Only the sample policy endpoint exists.
const {appendFileSync} = require('node:fs');
const {syncBuiltinESMExports} = require('node:module');
const deny = () => { throw Error('network disabled in router acceptance'); };
require('node:net').Socket.prototype.connect = deny;
require('node:tls').connect = deny;
syncBuiltinESMExports();
globalThis.record = (kind, data = {}) => appendFileSync(process.env.TRACE, JSON.stringify({kind, ...data})+'\n');
globalThis.fetch = globalThis.fixtureFetch = async (url, opts) => {
  if (process.env.BRIDGE_SAMPLE && new URL(url).origin==='https://proxy.example') {
    const u=new URL(url), provider=u.searchParams.get('provider');
    if(u.pathname!=='/v0/resource/plugins/pi-bridge/usage' || opts.method!=='GET' || opts.headers.Authorization!=='Bearer fixture')return deny();
    record('quota',{model:u.searchParams.get('model'),provider});
    const now=Date.now(),codex=provider==='codex';
    return Response.json({schemaVersion:1,cache:{stale:process.env.BRIDGE_SAMPLE==='stale',updatedAt:new Date(now).toISOString(),ttlMs:30000},
      session:{status:'bound',authIndex:'fixture'},accounts:[{authIndex:'fixture',provider,supported:true,groups:[{
        id:codex?'primary-window':'seven-day',label:codex?'7d Window':'7d Weekly',remainingFraction:process.env.BRIDGE_SAMPLE==='under'?1:0,
        resetTime:process.env.BRIDGE_RESET}]}]}, {headers:{'X-Pi-Contract':'2'}});
  }
  if (String(url) !== 'https://classifier.example/v1/systemone') return deny();
  if(process.env.CHILD_WORKER && opts.headers.Authorization!=='Bearer child-fixture-token')return new Response(null,{status:401});
  record('decision', {task:JSON.parse(opts.body).state.task,redirect:opts.redirect});
  if(process.env.CLASSIFIER_STALL)return new Promise(()=>{});
  if (process.env.NATIVE_CLASSIFIER==='redirect') {
    if (opts.redirect==='error') throw Error('redirect refused by fixture transport');
    record('followedRedirect');
  }
  if (process.env.NATIVE_CLASSIFIER==='500' && !globalThis.firstAttempt) {
    globalThis.firstAttempt=true; return Response.json({error:'offline 500'},{status:500});
  }
  if(process.env.NATIVE_CLASSIFIER==='missing-effort')return Response.json({answers:{class:{type:'choice',choice:'review',probabilities:{review:1,build:0},confidence:1}}});
  if(process.env.NATIVE_CLASSIFIER==='choice-only')return Response.json({answers:{class:{type:'choice',choice:'review'},effort:{type:'choice',choice:'high'}}});
  return Response.json({answers:{effort:{type:'choice',choice:process.env.EFFORT_CHOICE || 'high'},class:{type:'choice', choice:'review',probabilities:process.env.PUBLIC_WORKERS?{review:1,build:0,quick:0,scoped:0,diagnose:0,architect:0}:{review:1,build:0},confidence:1}}});
};
if(process.env.TRACE_CLAMP){
  const write=process.stderr.write.bind(process.stderr);
  process.stderr.write=(chunk,...args)=>{if(String(chunk).includes('clamp: max → high')) record('clamp');return write(chunk,...args);};
}
