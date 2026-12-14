import {agentDirectory,budgetReader,noAliases,type ResolveAlias} from './budget-reader.ts';
import {eligibleRows,whileLive,type Candidate} from './decision.ts';
import type {RouterConfig,ThinkingLevel} from './config.ts';
import {scopedRegistry,operatorDialog} from './context.ts';
import type {LiveContext,PreparedPair,Commit} from './auto.ts';
import {routeTask,type Registry} from './route.ts';
import type {Report} from './report.ts';
import {clean} from './display.ts';

class RouteFailure extends Error {}

export function autoResolver(readPolicy:()=>Promise<RouterConfig>,levels:()=>Promise<Registry['supportedLevels']>,present:(ctx:LiveContext,r:Report)=>void,dialogMs=60_000,resolveAlias:ResolveAlias=noAliases,getDir=agentDirectory){
  return async(text:string,ctx:LiveContext,signal:AbortSignal,commit:Commit,sameSession:()=>boolean,checkLive:()=>void,ignoredThinking:ThinkingLevel):Promise<PreparedPair>=>{
    const registry=scopedRegistry(ctx,await whileLive(signal,levels));
    let policy:RouterConfig|undefined;
    const result=await routeTask(async()=>policy=await readPolicy(),text,registry,signal,undefined,
      budgetReader(getDir,ctx.sessionManager?.getSessionId(),undefined,undefined,checkLive,resolveAlias));
    const candidates=()=>{
      if(!policy)return [];
      const p=policy, choices:Candidate[]=[];
      // Recovery is the operator's decision, not an automatic cross-row fallback.
      // Without effort evidence offer the supported levels explicitly.
      for(const level of result.ok?[result.requested]:p.effort.levels){
        for(const role of ['target','substitute'] as const){
          for(const c of eligibleRows(p,registry,level,role).candidates){
            if((result.ok || level===c.thinking) && !choices.some(x=>x.classId===c.classId && x.model===c.model && x.thinking===c.thinking))choices.push(c);
          }
        }
      }
      return choices;
    };
    let choices:Candidate[]|undefined, picked:Candidate|undefined;
    try {
      checkLive();
      let target=result.ok && result.target ? {...result.target,classId:result.classId} : undefined;
      if(!target){
        const reason=result.ok?'configured substitute unavailable':`classification failed: ${result.reason}`;
        choices=candidates();
        const ask=operatorDialog(ctx);
        if(!ask)throw new RouteFailure(reason);
        if(!choices.length)throw new RouteFailure(`${reason}; no eligible choices. Fix the policy or choose a model outside auto.`);
        const labels=choices.map((c,i)=>`${i+1}. ${clean(c.model)} · ${c.thinking} (${clean(c.classId)})`);
        const deadline=Date.now()+dialogMs;
        const answer=await whileLive(signal,()=>ask(`Auto: ${reason}. Choose a pair or cancel`,[...labels,'Cancel'],{signal,timeout:dialogMs}),deadline).catch(()=>undefined);
        target=answer===undefined?undefined:choices[labels.indexOf(answer)];
        checkLive();
        if(!target || Date.now()>=deadline)throw new RouteFailure(`${reason}; choice cancelled or expired`);
        picked=target;
      }
      const live=()=>{
        const allowed=!picked && policy && result.ok
          ? eligibleRows({...policy,classes:policy.classes.filter(c=>c.id===result.classId)},registry,result.requested,result.chosenRole==='substitute'?'substitute':'target').candidates
          : candidates();
        return allowed.some(c=>c.classId===target.classId && c.model===target.model && c.thinking===target.thinking);
      };
      const sep=target.model.indexOf('/'),named=registry.find(target.model.slice(0,sep),target.model.slice(sep+1));
      // A local alias (e.g. latest/opus) has no transport: hand off its concrete model directly,
      // so no follow-up switch has to pass the selection lock. Unresolved names stay as named.
      // The alias stands in for its concrete model exactly as pi-cliproxyapi's own pin would,
      // so a scope naming the alias admits that target; every other physical check still applies.
      let physical=named, concrete:ReturnType<ResolveAlias>=null;
      const level=target.thinking;
      const usable=(m:typeof named)=>!!m && !!concrete && m.provider===concrete.provider && m.id===concrete.id &&
        ((m as {type?:string}).type??'chat')==='chat' && m.api!=='pi-virtual' && registry.hasConfiguredAuth(m) && registry.supportedLevels(m).includes(level) &&
        // The scope exception covers the alias only; the target must still be in the host's unscoped available set.
        ctx.modelRegistry.getAvailable().some(a=>a.provider===m.provider && a.id===m.id);
      if(named){
        try {concrete=resolveAlias(target.model);} catch {concrete=null;}
        // A budget-checked primary must hand off exactly the reference whose quota was read:
        // the resolved model, or the literal name when it did not resolve then.
        const budgeted=!picked && result.ok && result.chosenRole==='primary' && !!result.budget;
        const now=concrete?`${concrete.provider}/${concrete.id}`:undefined;
        if(budgeted && now!==result.resolvedPrimary)throw new RouteFailure(`${clean(target.model)} changed during routing; route again`);
        if(concrete){
          const m=registry.find(concrete.provider,concrete.id);
          if(!usable(m))throw new RouteFailure(`${clean(target.model)} resolves to an unusable model`);
          physical=m;
        }
      }
      if(!physical || !live() || ctx.model?.provider!=='pi-task-router' || ctx.model.id!=='auto')throw new RouteFailure('selection or eligibility changed');
      const handed=physical;
      await commit(handed,level,()=>{
        const matches=()=>ctx.model?.provider===handed.provider && ctx.model?.id===handed.id;
        if(!matches() || !live() || (concrete && !usable(registry.find(handed.provider,handed.id))))throw new RouteFailure('model switch did not hold');
      });
      const dispatched=concrete?{dispatched:{model:`${handed.provider}/${handed.id}`,thinking:level}}:{};
      const success:Report={...result,mode:'auto',ignoredThinking,status:picked?'picked':'applied',...(picked?{picked,choices}:{}),...dispatched};
      // Publish only at the final checked handoff, not in this earlier microtask.
      return {model:handed,thinkingLevel:level,report:failure=>present(ctx,failure
        ? {...result,mode:'auto',ignoredThinking,status:'failed',failure,choices} : success)};
    } catch (e) {
      const message=signal.aborted && signal.reason?.name==='TimeoutError' ? 'routing deadline expired' : e instanceof RouteFailure ? e.message : 'routing cancelled or could not complete';
      if(sameSession())present(ctx,{...result,mode:'auto',ignoredThinking,status:'failed',failure:message,choices});
      // Pi 1.7.0 classifies assistant errors by text (pi-ai/utils/retry.js).
      // A router refusal is terminal, not a transient physical-provider failure.
      // Preserve precise evidence in the report, never pass raw adapter errors.
      throw Error(`Route blocked: ${message.replace('classification failed: timeout','classifier deadline expired')}`);
    }
  };
}
