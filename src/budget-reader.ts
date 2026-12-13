import {bridgeSource,type QuotaSource} from './quota-source.ts';
import {providerBudget} from './provider-state.ts';
import type {RouterConfig} from './config.ts';
import type {Budget} from './weekly-budget.ts';

type Policy=Extract<RouterConfig['quota'],{source:unknown}>;
export type ResolvedBudget=Budget & {resolvedPrimary?:string};
export type ReadBudget=(policy:Policy,primary:string,signal:AbortSignal)=>Promise<ResolvedBudget>;
export type ResolveAlias=(ref:string)=>{provider:string;id:string}|null;
export const agentDirectory=async()=>(await import('@earendil-works/pi-coding-agent')).getAgentDir();

// pi-cliproxyapi answers this public query synchronously during the emit.
export const RESOLVE_ALIAS_CHANNEL='pi-cliproxyapi:resolve-alias';
type Bus={emit(channel:string,data:unknown):void};
// Same grammar as an exact policy reference: provider segment, then a non-empty id with no blank segments.
const provider=/^[A-Za-z0-9][A-Za-z0-9._-]*$/u, id=/^[^\s/]+(?:\/[^\s/]+)*$/u;
export const noAliases:ResolveAlias=()=>null;
/** Resolver bound to one host's event bus; the first response is authoritative, including an explicit null. */
export function busResolver(bus:()=>Bus|undefined):ResolveAlias {
  return ref=>{
    const events=bus();if(!events)return null;
    let answer:{provider:string;id:string}|null=null, answered=false;
    try {
      events.emit(RESOLVE_ALIAS_CHANNEL,{alias:ref,respond:(r:unknown)=>{
        if(answered)return;answered=true;
        if(!r || typeof r!=='object')return;
        const {provider:p,id:i}=r as {provider?:unknown;id?:unknown};
        if(typeof p==='string' && typeof i==='string' && provider.test(p) && id.test(i))answer={provider:p,id:i};
      }});
    } catch {return null;}
    return answer;
  };
}

export function budgetReader(dir:()=>Promise<string>,session?:string,source:(q:Policy)=>QuotaSource=bridgeSource,now=Date.now,checkLive=()=>{},resolve:ResolveAlias=noAliases):ReadBudget {
  return async(q,primary,signal)=>{
    // An alias primary (e.g. latest/opus) is budgeted as the concrete model it stands for.
    let concrete:ReturnType<ResolveAlias>=null;
    try {concrete=resolve(primary);} catch {concrete=null;}
    const target=concrete ? `${concrete.provider}/${concrete.id}` : primary;
    const slash=target.indexOf('/'),provider=target.slice(0,slash);
    if(!Object.hasOwn(q.source.providers,provider))throw new Error('no quota mapping for the primary provider');
    let sample;try {sample=await source(q)({provider,model:target.slice(slash+1),session},signal);}catch{signal.throwIfAborted();sample=null;}
    checkLive();const budget=await providerBudget(await dir(),q,provider,sample,signal,now,checkLive);
    return concrete ? {...budget,resolvedPrimary:target} : budget;
  };
}
