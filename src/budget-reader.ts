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
let aliasBus:Bus|undefined;
/** Bind the host's shared extension event bus once at extension load. */
export function useAliasBus(bus:Bus|undefined){aliasBus=bus;}
const part=(v:unknown)=>typeof v==='string' && v.length>0 && !v.includes('/');
export function busResolver(bus:()=>Bus|undefined=()=>aliasBus):ResolveAlias {
  return ref=>{
    const events=bus();if(!events)return null;
    let answer:{provider:string;id:string}|null=null, answered=false;
    try {
      events.emit(RESOLVE_ALIAS_CHANNEL,{alias:ref,respond:(r:unknown)=>{
        if(answered)return;answered=true;
        if(r && typeof r==='object' && part((r as {provider?:unknown}).provider) && typeof (r as {id?:unknown}).id==='string' && (r as {id:string}).id)
          answer={provider:(r as {provider:string}).provider,id:(r as {id:string}).id};
      }});
    } catch {return null;}
    return answer;
  };
}

export function budgetReader(dir:()=>Promise<string>,session?:string,source:(q:Policy)=>QuotaSource=bridgeSource,now=Date.now,checkLive=()=>{},resolve:ResolveAlias=busResolver()):ReadBudget {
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
