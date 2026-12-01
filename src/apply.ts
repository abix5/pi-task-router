import {eligibleRows,whileLive,type Model,type Candidate} from './decision.ts';
import type {RouterConfig,ThinkingLevel} from './config.ts';
import {scopedRegistry,operatorDialog} from './context.ts';
import type {LiveContext,Pair,Commit} from './auto.ts';
import {routeTask,type Registry} from './route.ts';
import type {Report} from './report.ts';
import {UncertainSelection} from './selection.ts';
import {clean} from './display.ts';

export type Setters={setModel(m:Model):Promise<boolean>;setThinkingLevel(l:ThinkingLevel):void;getThinkingLevel():ThinkingLevel};
class RouteFailure extends Error {}

export function autoResolver(pi:Setters,readPolicy:()=>Promise<RouterConfig>,levels:()=>Promise<Registry['supportedLevels']>,present:(ctx:LiveContext,r:Report)=>void,dialogMs=60_000){
  return async(text:string,ctx:LiveContext,signal:AbortSignal,commit:Commit,sameSession:()=>boolean):Promise<Pair>=>{
    const registry=scopedRegistry(ctx,await levels());
    let policy:RouterConfig|undefined;
    const result=await routeTask(async()=>policy=await readPolicy(),text,registry,signal);
    const candidates=()=>policy ? eligibleRows(policy,registry).candidates : [];
    let choices:Candidate[]|undefined, picked:Candidate|undefined;
    try {
      signal.throwIfAborted();
      let target=result.ok && result.target ? {...result.target,classId:result.classId} : undefined;
      if(!target){
        const reason=result.ok?'winning target unavailable':`classification failed: ${result.reason}`;
        choices=candidates();
        const ask=operatorDialog(ctx);
        if(!ask)throw new RouteFailure(reason);
        if(!choices.length)throw new RouteFailure(`${reason}; no eligible choices. Fix the policy or choose a model outside auto.`);
        const labels=choices.map((c,i)=>`${i+1}. ${clean(c.model)} · ${c.thinking} (${clean(c.classId)})`);
        const deadline=Date.now()+dialogMs;
        const answer=await whileLive(signal,()=>ask(`Auto: ${reason}. Choose a pair or cancel`,[...labels,'Cancel'],{signal,timeout:dialogMs}),deadline).catch(()=>undefined);
        target=answer===undefined?undefined:choices[labels.indexOf(answer)];
        if(!target || Date.now()>=deadline)throw new RouteFailure(`${reason}; choice cancelled or expired`);
        signal.throwIfAborted();picked=target;
      }
      const live=()=>candidates().some(c=>c.classId===target.classId && c.model===target.model && c.thinking===target.thinking);
      const sep=target.model.indexOf('/'),physical=registry.find(target.model.slice(0,sep),target.model.slice(sep+1));
      if(!physical || !live() || ctx.model?.provider!=='pi-task-router' || ctx.model.id!=='auto')throw new RouteFailure('selection or eligibility changed');
      await commit(physical,()=>{
        const matches=()=>ctx.model?.provider===physical.provider && ctx.model?.id===physical.id;
        if(!matches() || !live())throw new RouteFailure('model switch did not hold');
        pi.setThinkingLevel(target.thinking);
        signal.throwIfAborted();
        if(!matches() || !live() || pi.getThinkingLevel()!==target.thinking)throw new RouteFailure('model or thinking level did not hold');
      });
      present(ctx,{...result,mode:'auto',status:picked?'picked':'applied',...(picked?{picked,choices}:{})});
      return {model:physical,thinkingLevel:target.thinking};
    } catch (e) {
      const message=e instanceof UncertainSelection ? 'concurrent selection could not be verified; check your model and thinking level' : e instanceof RouteFailure ? e.message : e instanceof Error && e.message==='selection changed during routing; your choice kept' ? e.message : 'routing cancelled or could not complete';
      if(sameSession())present(ctx,{...result,mode:'auto',status:'failed',failure:message,choices});
      // Pi 1.7.0 classifies assistant errors by text (pi-ai/utils/retry.js).
      // A router refusal is terminal, not a transient physical-provider failure.
      // Preserve precise evidence in the report, never pass raw adapter errors.
      throw Error(`Route blocked: ${message.replace('classification failed: timeout','classifier deadline expired')}`);
    }
  };
}
