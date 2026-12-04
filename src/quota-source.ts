import {requestKey} from './credential.ts';
import {createHash} from 'node:crypto';
import type {RouterConfig} from './config.ts';
import {whileLive} from './decision.ts';

// The only information allowed to leave the transport boundary (UTC epoch ms).
export type Weekly = {remainingFraction:number; resetTime:number; observedAt:number; expiresAt:number};
// Only opaque account keys survive decoding. Never export the client/session/authIndex.
export type Snapshot={serving:string|null;accounts:Record<string,Weekly>};
export type PrimaryRoute = {provider:string; model:string; session?:string};
export type QuotaSource = (primary:PrimaryRoute, signal:AbortSignal)=>Promise<Snapshot|null>;
const record=(v:unknown):v is Record<string,unknown>=>v!==null && typeof v==='object' && !Array.isArray(v);
const time=(v:unknown)=>typeof v==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/u.test(v)? Date.parse(v):NaN;

function windowOf(a:Record<string,unknown>,provider:string,observedAt:number,expiresAt:number,now:number):Weekly|null {
  if(!Array.isArray(a.groups))return null;
  const weekly=a.groups.filter((g:unknown)=> record(g) && (provider==='claude' ? g.id==='seven-day' && g.label==='7d Weekly' :
    provider==='codex' && (g.id==='primary-window' || g.id==='secondary-window') && g.label==='7d Window'));
  if(weekly.length!==1)return null;
  const {remainingFraction}=weekly[0], resetTime=time(weekly[0].resetTime);
  if(!(resetTime>now && resetTime-7*86400000<=observedAt) || typeof remainingFraction!=='number' || !(remainingFraction>=0 && remainingFraction<=1))return null;
  return {remainingFraction, resetTime, observedAt, expiresAt};
}

function normalize(body:unknown, provider:string, now:number):Snapshot|null {
  if(!record(body) || body.schemaVersion!==1 || !Array.isArray(body.accounts))return null;
  const {session}=body,cache=record(body.cache)?body.cache:{},observedAt=time(cache.updatedAt);
  const expiresAt=typeof cache.ttlMs==='number' && Number.isSafeInteger(cache.ttlMs) && cache.ttlMs>0 ? observedAt+cache.ttlMs : NaN;
  const fresh=cache.stale===false && Number.isSafeInteger(expiresAt) && observedAt<=now && now<expiresAt;
  // Duplicate identities cannot establish an account, even across providers.
  const counts=new Map<string,number>();
  for(const a of body.accounts)if(record(a) && typeof a.authIndex==='string')counts.set(a.authIndex,(counts.get(a.authIndex)??0)+1);
  const accounts:Record<string,Weekly>={};let serving:string|null=null;
  for(const a of body.accounts){
    if(!record(a) || a.provider!==provider || typeof a.authIndex!=='string' || !a.authIndex.trim() || counts.get(a.authIndex)!==1)continue;
    const key=createHash('sha256').update(JSON.stringify([provider,a.authIndex])).digest('hex');
    // Binding is resolved at request time, independently of the cached windows.
    if(record(session) && session.status==='bound' && session.authIndex===a.authIndex)serving=key;
    if(fresh && a.supported===true && !a.disabled && !a.unavailable && !a.error){const window=windowOf(a,provider,observedAt,expiresAt,now);if(window)accounts[key]=window;}
  }
  return serving || Object.keys(accounts).length ? {serving,accounts} : null;
}

export function bridgeSource(quota:RouterConfig['quota'], deps:{fetch?:typeof fetch; now?:()=>number; env?:NodeJS.ProcessEnv}={}):QuotaSource {
  return async ({provider,model,session},signal)=>{
    signal.throwIfAborted();
    if(!quota || !('source' in quota) || !session) return null;
    const s=quota.source;
    if(!Object.hasOwn(s.providers,provider))return null;
    const key=requestKey(s,deps.env??process.env);if(!key)return null;
    const upstream=s.providers[provider]!;
    const url=new URL('/v0/resource/plugins/pi-bridge/usage',s.origin);
    // The host namespace is not necessarily the bridge provider. Without an owner
    // mapping the bridge alone may resolve a bare Pi ID, and only if unambiguous.
    const prefix=s.sessionPrefixes && Object.hasOwn(s.sessionPrefixes,provider)?s.sessionPrefixes[provider]:'';
    url.search=new URLSearchParams({provider:upstream,model,session:(prefix??'')+session}).toString();
    const local=new AbortController(), timer=setTimeout(()=>local.abort(),s.timeoutMs);
    const combined=AbortSignal.any([local.signal,signal]);
    try {
      return await whileLive(combined,async()=>{
        const response=await (deps.fetch??fetch)(url,{method:'GET',redirect:'error',headers:{Authorization:`Bearer ${key}`,'X-Pi-Contract':'2'},signal:combined});
        if(!response.ok || response.headers.get('X-Pi-Contract')!=='2')return null;
        return normalize(await response.json(),upstream,(deps.now??Date.now)());
      });
    } catch {signal.throwIfAborted();return null;}
    finally {clearTimeout(timer);local.abort();}
  };
}
