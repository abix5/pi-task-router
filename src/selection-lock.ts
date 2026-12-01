import {AsyncLocalStorage} from 'node:async_hooks';
import type {ThinkingLevel} from './config.ts';
import type {Model} from './decision.ts';
import type {LiveContext} from './auto.ts';

export type Setters={setModel(m:Model):Promise<boolean>;setThinkingLevel(l:ThinkingLevel):void;getThinkingLevel():ThinkingLevel};
const notice='Choosing model… wait or press Esc';
type Action=(...args:unknown[])=>unknown;
type Prototype={readonly thinkingLevel:ThinkingLevel};
type Session=Record<'setModel'|'setThinkingLevel'|'cycleModel'|'cycleThinkingLevel',Action> & {
  sessionManager:LiveContext['sessionManager'];agent:{state:{model:Model}};
  settingsManager:Record<'setModelThinkingLevel'|'removeModelThinkingLevel'|'setDefaultThinkingLevel',Action>;
};
type Permit={model?:Model;level?:ThinkingLevel;step:'enter'|'assign'|'default'|'level'|'spent';rollback:boolean};

// Pi exposes the session manager, not the owning AgentSession. Its bound
// getThinkingLevel reads AgentSession.thinkingLevel. Capture only that receiver
// in one synchronous call. The class descriptor is restored before any await.
function boundSession(proto:Prototype,pi:Setters,ctx:LiveContext):Session{
  const desc=Object.getOwnPropertyDescriptor(proto,'thinkingLevel');
  if(!desc?.get || !desc.configurable)throw Error('Auto: unsupported selection guard');
  let session:Session|undefined;
  Object.defineProperty(proto,'thinkingLevel',{...desc,get(this:Session){session=this;return desc.get!.call(this);}});
  try{pi.getThinkingLevel();}finally{Object.defineProperty(proto,'thinkingLevel',desc);}
  if(!session || session.sessionManager!==ctx.sessionManager)throw Error('Auto: cannot identify routing session');
  return session;
}

// Temporary instance guards, never process-wide action overrides. A one-use
// permit cannot leak authority to a later model_select observer on our stack.
export function guardSelection(proto:Prototype,pi:Setters,ctx:LiveContext,signal:AbortSignal){
  const s=boundSession(proto,pi,ctx),owner=new AsyncLocalStorage<Permit>(),undo:(()=>void)[]=[];
  const tui=ctx.mode==='tui' && ctx.hasUI;
  function refuse(mustThrow=false){
    // Synchronous TUI callbacks set their own status after returning. Show
    // the refusal afterwards, rather than letting that status hide it.
    if(tui)queueMicrotask(()=>ctx.ui.notify(notice,'info'));else process.stderr.write(notice+'\n');
    if(mustThrow || !tui)throw Error(notice);
  }
  function method<K extends string>(obj:Record<K,Action>,key:K,allow?:(p:Permit,arg:unknown)=>boolean){
    const fn=obj[key],prior=Object.getOwnPropertyDescriptor(obj,key);
    if(typeof fn!=='function')throw Error('Auto: unsupported selection guard');
    Object.defineProperty(obj,key,{configurable:true,writable:true,value:function(this:unknown,...args:unknown[]){
      const p=owner.getStore();
      if(!p || !allow?.(p,args[0]))return refuse(key==='setModel'||key==='cycleModel');
      return fn.apply(this,args);
    }});
    undo.push(()=>{if(prior)Object.defineProperty(obj,key,prior);else Reflect.deleteProperty(obj,key);});
  }
  const release=()=>{while(undo.length)undo.pop()!();};
  try{
    method(s,'setModel',(p,m)=>{if(p.step!=='enter'||m!==p.model)return false;p.step='assign';return true;});
    method(s,'setThinkingLevel',(p,l)=>{if(p.step!=='default' && !(p.step==='level' && l===p.level))return false;p.step='spent';return true;});
    for(const k of ['cycleModel','cycleThinkingLevel'] as const)method(s,k);
    for(const k of ['setModelThinkingLevel','removeModelThinkingLevel','setDefaultThinkingLevel'] as const)method(s.settingsManager,k);
    // setModel may have entered auth BEFORE acquisition. Refuse it at the
    // actual synchronous write, before any transcript/default mutation.
    const state=s.agent.state,desc=Object.getOwnPropertyDescriptor(state,'model');
    if(!desc?.configurable || !desc.writable)throw Error('Auto: unsupported selection guard');
    let model=state.model;
    Object.defineProperty(state,'model',{configurable:true,enumerable:desc.enumerable,get:()=>model,set(m:Model){
      const p=owner.getStore();if(!p || p.step!=='assign' || p.model!==m)return refuse(true);
      if(!p.rollback)signal.throwIfAborted();model=m;p.step='default';
    }});
    undo.push(()=>Object.defineProperty(state,'model',{...desc,value:model}));
  }catch(e){release();throw e;}
  return {release,
    model:(m:Model,rollback=false)=>owner.run({model:m,step:'enter',rollback},()=>pi.setModel(m)),
    level:(l:ThinkingLevel,rollback=false)=>owner.run({level:l,step:'level',rollback},()=>pi.setThinkingLevel(l)),
  };
}
