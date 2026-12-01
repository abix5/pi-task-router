import {eligibleRows,type Model,type Candidate} from './decision.ts';
import type {RouterConfig,ThinkingLevel} from './config.ts';
import {scopedRegistry} from './context.ts';
import type {LiveContext,Pair,Commit} from './auto.ts';
import {routeTask,blocked,type Registry} from './route.ts';
import type {Report} from './report.ts';

export type Setters={setModel(m:Model):Promise<boolean>;setThinkingLevel(l:ThinkingLevel):void;getThinkingLevel():ThinkingLevel};
export function autoResolver(pi:Setters,readPolicy:()=>Promise<RouterConfig>,levels:()=>Promise<Registry['supportedLevels']>,present:(ctx:LiveContext,r:Report)=>void){
  return async(text:string,ctx:LiveContext,signal:AbortSignal,commit:Commit,sameSession:()=>boolean):Promise<Pair>=>{
    const registry=scopedRegistry(ctx,await levels());
    let policy:RouterConfig|undefined;
    const result=await routeTask(async()=>policy=await readPolicy(),text,registry,signal);
    try {
    signal.throwIfAborted();
    if(!result.ok)throw Error(blocked(result));
    if(!result.target)throw Error('Auto: winning pair unavailable');
    const target=result.target;
    const live=()=>policy && eligibleRows(policy,registry).candidates.some((c:Candidate)=>c.classId===result.classId && c.model===target.model && c.thinking===target.thinking);
    const sep=target.model.indexOf('/'),physical=registry.find(target.model.slice(0,sep),target.model.slice(sep+1));
    if(!physical || !live() || ctx.model?.provider!=='pi-task-router' || ctx.model.id!=='auto')throw Error('Auto: selection or eligibility changed');
    if(!await commit(physical))throw Error('Auto: model switch rejected');
    signal.throwIfAborted();
    const matches=()=>ctx.model?.provider===physical.provider && ctx.model?.id===physical.id;
    if(!matches() || !live())throw Error('Auto: model switch did not hold');
    pi.setThinkingLevel(target.thinking);
    signal.throwIfAborted();
    if(!matches() || !live() || pi.getThinkingLevel()!==target.thinking)throw Error('Auto: model or thinking level did not hold');
    present(ctx,{...result,mode:'auto',status:'applied'});
    return {model:physical,thinkingLevel:target.thinking};
    } catch (e) {
      const message=e instanceof Error && (e.message.startsWith('Auto:') || e.message==='selection changed during routing; your choice kept')?e.message:'Auto: routing did not complete';
      if(sameSession())present(ctx,{...result,mode:'auto',status:'failed',failure:message});
      throw Error(message);
    }
  };
}
