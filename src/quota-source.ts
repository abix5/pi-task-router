import type {RouterConfig} from './config.ts';
import {whileLive} from './decision.ts';

// The only information allowed to leave the transport boundary (UTC epoch ms).
export type Weekly = {remainingFraction:number; resetTime:number; observedAt:number; expiresAt:number};
export type PrimaryRoute = {provider:string; model:string; session?:string};
export type QuotaSource = (primary:PrimaryRoute, signal:AbortSignal)=>Promise<Weekly|null>;
const record=(v:unknown):v is Record<string,unknown>=>v!==null && typeof v==='object' && !Array.isArray(v);
const time=(v:unknown)=>typeof v==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/u.test(v)? Date.parse(v):NaN;

function normalize(body:unknown, provider:string, now:number):Weekly|null {
  if(!record(body) || body.schemaVersion!==1 || !Array.isArray(body.accounts))return null;
  const {cache,session}=body;
  if(!record(cache) || cache.stale!==false || typeof cache.ttlMs!=='number' || !Number.isSafeInteger(cache.ttlMs) || cache.ttlMs<=0)return null;
  const observedAt=time(cache.updatedAt), expiresAt=observedAt+cache.ttlMs;
  if(!(observedAt<=now && now<expiresAt) || !Number.isSafeInteger(expiresAt))return null;
  if(!record(session) || session.status!=='bound' || typeof session.authIndex!=='string' || !session.authIndex.trim())return null;
  const matches=body.accounts.filter(a=>record(a) && a.authIndex===session.authIndex);
  const a=matches[0];
  if(matches.length!==1 || a.provider!==provider || a.supported!==true || a.error || a.disabled || a.unavailable || !Array.isArray(a.groups))return null;
  const weekly=a.groups.filter((g:unknown)=> record(g) && (provider==='claude' ? g.id==='seven-day' && g.label==='7d Weekly' :
    provider==='codex' && (g.id==='primary-window' || g.id==='secondary-window') && g.label==='7d Window'));
  if(weekly.length!==1)return null;
  const {remainingFraction}=weekly[0], resetTime=time(weekly[0].resetTime);
  if(!(resetTime>now && resetTime-7*86400000<=observedAt) || typeof remainingFraction!=='number' || !(remainingFraction>=0 && remainingFraction<=1))return null;
  return {remainingFraction, resetTime, observedAt, expiresAt};
}

export function bridgeSource(quota:RouterConfig['quota'], deps:{fetch?:typeof fetch; now?:()=>number; env?:NodeJS.ProcessEnv}={}):QuotaSource {
  return async ({provider,model,session},signal)=>{
    signal.throwIfAborted();
    if(!quota || !('source' in quota) || !session) return null;
    const s=quota.source, key=(deps.env??process.env)[s.apiKeyEnv];
    if(!Object.hasOwn(s.providers,provider) || !key)return null;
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
