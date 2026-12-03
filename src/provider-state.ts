import {createHash,randomUUID} from 'node:crypto';
import {constants,openSync,closeSync,readFileSync,writeFileSync,fstatSync,fsyncSync,mkdirSync,rmdirSync,renameSync,unlinkSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import type {RouterConfig} from './config.ts';
import type {Weekly} from './quota-source.ts';
import {weeklyBudget,type Budget,type ModeRecord} from './weekly-budget.ts';

type Policy=Extract<RouterConfig['quota'],{source:unknown}>;
type Entry={generation:string; record:ModeRecord};
type State={version:1;providers:Record<string,Entry>};
const obj=(v:unknown):v is Record<string,unknown>=>!!v && typeof v==='object' && !Array.isArray(v);
const code=(e:unknown)=>obj(e)?e.code:undefined;
const fail=()=>new Error('quota state unavailable');
function load(path:string):State {
  let fd:number;
  try {fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);}catch(e){if(code(e)==='ENOENT')return {version:1,providers:{}};throw e;}
  try {
    const st=fstatSync(fd);if(!st.isFile() || (st.mode&0o077) || st.size>1024*1024)throw fail();
    const v:unknown=JSON.parse(readFileSync(fd,'utf8'));
    if(!obj(v) || v.version!==1 || !obj(v.providers))throw fail();
    for(const entry of Object.values(v.providers)){
      if(!obj(entry) || typeof entry.generation!=='string' || !/^[0-9a-f]{64}$/.test(entry.generation) || !obj(entry.record))throw fail();
      const {mode,used,allowed,observedAt,resetTime}=entry.record;
      if((mode!=='primary' && mode!=='substitute') || typeof used!=='number' || !(used>=0 && used<=100) || typeof allowed!=='number' || !(allowed>=0 && allowed<=700) ||
        typeof observedAt!=='number' || !Number.isSafeInteger(observedAt) || typeof resetTime!=='number' || !Number.isSafeInteger(resetTime) || !(resetTime-7*86400000<=observedAt && observedAt<resetTime))throw fail();
    }
    return v as State;
  } finally {closeSync(fd);}
}
function save(path:string,state:State,check:()=>void){
  const tmp=`${path}.${randomUUID()}.tmp`, fd=openSync(tmp,'wx',0o600);
  try {
    try {writeFileSync(fd,JSON.stringify(state));fsyncSync(fd);}finally{closeSync(fd);}
    check();renameSync(tmp,path);
  }finally{try{unlinkSync(tmp);}catch(e){if(code(e)!=='ENOENT')throw e;}}
}
export async function providerBudget(dir:string,policy:Policy,provider:string,w:Weekly|null,signal:AbortSignal,now=Date.now,checkLive=()=>{}):Promise<Budget>{
  const check=()=>{signal.throwIfAborted();checkLive();};check();
  if(!isAbsolute(dir))throw fail();
  const path=join(dir,'task-router-state.json'), lock=path+'.lock', deadline=performance.now()+500;
  // Origin/key reference (never their plaintext) and this provider's policy own the generation.
  const generation=createHash('sha256').update(JSON.stringify([policy.source.type,policy.source.origin,policy.source.apiKeyEnv,policy.source.providers[provider],policy.dailyBudgetPercent,policy.hysteresisPoints])).digest('hex');
  try {
    for(;;){check();if(performance.now()>=deadline)throw fail();try{mkdirSync(lock,{mode:0o700});break;}catch(e){if(code(e)!=='EEXIST')throw e;}await delay(10,undefined,{signal});}
    try {
      check();const state=load(path), entry=Object.hasOwn(state.providers,provider)?state.providers[provider]:undefined;
      const previous=entry?.generation===generation ? entry.record : null;
      const result=weeklyBudget(w,previous,now(),policy);check();
      if(result.record && result.record!==previous){save(path,{version:1,providers:{...state.providers,[provider]:{generation,record:result.record}}},check);}
      return result;
    } finally {rmdirSync(lock);}
  } catch {check();throw fail();}
}
