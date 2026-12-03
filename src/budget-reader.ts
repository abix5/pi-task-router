import {bridgeSource,type QuotaSource} from './quota-source.ts';
import {providerBudget} from './provider-state.ts';
import type {RouterConfig} from './config.ts';
import type {Budget} from './weekly-budget.ts';

type Policy=Extract<RouterConfig['quota'],{source:unknown}>;
export type ReadBudget=(policy:Policy,primary:string,signal:AbortSignal)=>Promise<Budget>;
export const agentDirectory=async()=>(await import('@earendil-works/pi-coding-agent')).getAgentDir();
export function budgetReader(dir:()=>Promise<string>,session?:string,source:(q:Policy)=>QuotaSource=bridgeSource,now=Date.now,checkLive=()=>{}):ReadBudget {
  return async(q,primary,signal)=>{
    const slash=primary.indexOf('/'),provider=primary.slice(0,slash);
    let sample;try {sample=await source(q)({provider,model:primary.slice(slash+1),session},signal);}catch{signal.throwIfAborted();sample=null;}
    checkLive();return providerBudget(await dir(),q,provider,sample,signal,now,checkLive);
  };
}
