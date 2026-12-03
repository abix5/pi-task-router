// Preloaded before Pi or any extension. Only the sample policy endpoint exists.
const {appendFileSync} = require('node:fs');
const {syncBuiltinESMExports} = require('node:module');
const deny = () => { throw Error('network disabled in router acceptance'); };
require('node:net').Socket.prototype.connect = deny;
require('node:tls').connect = deny;
syncBuiltinESMExports();
globalThis.record = (kind, data = {}) => appendFileSync(process.env.TRACE, JSON.stringify({kind, ...data})+'\n');
globalThis.fetch = globalThis.fixtureFetch = async (url, opts) => {
  if (String(url) !== 'https://classifier.example/v1/systemone') return deny();
  record('decision', {task:JSON.parse(opts.body).state.task,redirect:opts.redirect});
  if(process.env.CLASSIFIER_STALL)return new Promise(()=>{});
  if (process.env.NATIVE_CLASSIFIER==='redirect') {
    if (opts.redirect==='error') throw Error('redirect refused by fixture transport');
    record('followedRedirect');
  }
  if (process.env.NATIVE_CLASSIFIER==='500' && !globalThis.firstAttempt) {
    globalThis.firstAttempt=true; return Response.json({error:'offline 500'},{status:500});
  }
  return Response.json({answers:{effort:{type:'choice',choice:process.env.EFFORT_CHOICE || 'high'},class:{type:'choice', choice:'review',probabilities:{review:1,build:0},confidence:1}}});
};
if(process.env.TRACE_CLAMP){
  const write=process.stderr.write.bind(process.stderr);
  process.stderr.write=(chunk,...args)=>{if(String(chunk).includes('clamp: max → high')) record('clamp');return write(chunk,...args);};
}
