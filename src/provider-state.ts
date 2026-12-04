import {createHash,randomUUID} from 'node:crypto';
import {constants,openSync,closeSync,readFileSync,writeFileSync,fstatSync,fsyncSync,mkdirSync,rmdirSync,renameSync,unlinkSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import type {RouterConfig} from './config.ts';
import type {Snapshot} from './quota-source.ts';
import {weeklyBudget,savedBudget,type Budget,type ModeRecord} from './weekly-budget.ts';

type Policy=Extract<RouterConfig['quota'],{source:unknown}>;
type Entry={generation:string; accounts:Record<string,ModeRecord>};
type State={version:2;providers:Record<string,Entry>};
const obj=(v:unknown):v is Record<string,unknown>=>!!v && typeof v==='object' && !Array.isArray(v);
const code=(e:unknown)=>obj(e)?e.code:undefined;
const fail=()=>new Error('quota state unavailable');
const digest=/^[0-9a-f]{64}$/;
function load(path:string):State {
  let fd:number;
  try {fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);}catch(e){if(code(e)==='ENOENT')return {version:2,providers:{}};throw e;}
  try {
    const st=fstatSync(fd);if(!st.isFile() || (st.mode&0o077) || st.size>1024*1024)throw fail();
    const v:unknown=JSON.parse(readFileSync(fd,'utf8'));
    if(!obj(v) || v.version!==2 || !obj(v.providers))throw fail();
    for(const entry of Object.values(v.providers)){
      if(!obj(entry) || typeof entry.generation!=='string' || !digest.test(entry.generation) || !obj(entry.accounts))throw fail();
      for(const [key,r] of Object.entries(entry.accounts)){
        if(!digest.test(key) || !obj(r))throw fail();
        const {mode,used,allowed,observedAt,resetTime,expiresAt,reason}=r;
        if((mode!=='primary' && mode!=='substitute') || !(mode==='primary'?reason==='primary':reason==='weekly-budget'||reason==='retained-provider-mode') ||
          typeof used!=='number' || !(used>=0 && used<=100) || typeof allowed!=='number' || !(allowed>=0 && allowed<=700) ||
          typeof observedAt!=='number' || !Number.isSafeInteger(observedAt) || typeof resetTime!=='number' || !Number.isSafeInteger(resetTime) ||
          typeof expiresAt!=='number' || !Number.isSafeInteger(expiresAt) || expiresAt<=observedAt || !(resetTime-7*86400000<=observedAt && observedAt<resetTime))throw fail();
      }
    }
    return v as State;
  } finally {closeSync(fd);}
}
function save(path:string,state:State,check:()=>void){
  const payload=JSON.stringify(state);if(Buffer.byteLength(payload)>1024*1024)throw fail();
  const tmp=`${path}.${randomUUID()}.tmp`, fd=openSync(tmp,'wx',0o600);
  try {
    try {writeFileSync(fd,payload);fsyncSync(fd);}finally{closeSync(fd);}
    check();renameSync(tmp,path);
  }finally{try{unlinkSync(tmp);}catch(e){if(code(e)!=='ENOENT')throw e;}}
}
export async function providerBudget(dir:string,policy:Policy,provider:string,snapshot:Snapshot|null,signal:AbortSignal,now=Date.now,checkLive=()=>{}):Promise<Budget>{
  const check=()=>{signal.throwIfAborted();checkLive();};check();
  if(!isAbsolute(dir))throw fail();
  const path=join(dir,'task-router-account-state.json'), lock=path+'.lock', deadline=performance.now()+500;
  // Origin/key reference (never their plaintext) and this provider's policy own the generation.
  const generation=createHash('sha256').update(JSON.stringify([policy.source.type,policy.source.origin,policy.source.apiKeyEnv??policy.source.apiKeyFile,policy.source.providers[provider],policy.dailyBudgetPercent,policy.hysteresisPoints])).digest('hex');
  try {
    for(;;){check();if(performance.now()>=deadline)throw fail();try{mkdirSync(lock,{mode:0o700});break;}catch(e){if(code(e)!=='EEXIST')throw e;}await delay(10,undefined,{signal});}
    try {
      check();const state=load(path), entry=Object.hasOwn(state.providers,provider)?state.providers[provider]:undefined;
      const records=entry?.generation===generation ? entry.accounts : {};
      const at=now(), serving=snapshot?.serving;
      let changed=false, bound:Budget|undefined;
      // A single cached document may describe several accounts. Compare each
      // only with its own watermark, then atomically publish the entire batch.
      for(const [key,window] of Object.entries(snapshot?.accounts??{})){
        if(!digest.test(key))throw fail();
        const previous=records[key]??null, result=weeklyBudget(window,previous,at,policy);
        if(result.record && result.record!==previous){records[key]=result.record;changed=true;}
        if(key===serving)bound=result;
      }
      check();
      if(changed)save(path,{version:2,providers:{...state.providers,[provider]:{generation,accounts:records}}},check);
      if(serving){if(!digest.test(serving))throw fail();return {...(bound??savedBudget(records[serving]??null,false)),basis:'serving-account'};}
      // No binding: never merge windows. Prefer any fresh hold, then the
      // newest observation (opaque key order breaks ties deterministically).
      const keys=Object.keys(records).sort();let best:ModeRecord|null=null;
      for(const key of keys){
        const r=records[key];if(!r || !(r.observedAt<=at && at<r.expiresAt && at<r.resetTime))continue;
        if(!best || (r.mode!==best.mode?r.mode==='substitute':r.observedAt>best.observedAt))best=r;
      }
      return {...savedBudget(best,!!best),basis:'conservative'};
    } finally {rmdirSync(lock);}
  } catch {check();throw fail();}
}
