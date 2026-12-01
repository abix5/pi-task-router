import {AsyncLocalStorage} from 'node:async_hooks';
import type {ThinkingLevel} from './config.ts';
import type {Model} from './decision.ts';
import type {LiveContext} from './auto.ts';

export type Setters={setModel(m:Model):Promise<boolean>;setThinkingLevel(l:ThinkingLevel):void;getThinkingLevel():ThinkingLevel};
const notice='Choosing model… wait or press Esc';
type Action=(...args:unknown[])=>unknown;
type Prototype={readonly thinkingLevel:ThinkingLevel};
type Session=Record<'setModel'|'setThinkingLevel'|'cycleModel'|'cycleThinkingLevel',Action> & {
  sessionManager:LiveContext['sessionManager'] & {appendModelChange(provider:string,id:string):string};agent:{state:{model:Model;thinkingLevel:ThinkingLevel}};
  extensionRunner:{emit(e:{type:'model_select';model:Model;previousModel:Model;source:'set'}):Promise<unknown>};
  settingsManager:Record<'setModelThinkingLevel'|'removeModelThinkingLevel'|'setDefaultThinkingLevel',Action>;
};
// A delayed router-originated notification cannot invalidate a later user submission.
const notifying=new AsyncLocalStorage<LiveContext['sessionManager']>();
export const ownNotification=(ctx:LiveContext)=>notifying.getStore()===ctx.sessionManager;
type Permit={model?:Model;level?:ThinkingLevel;step:'enter'|'assign'|'default'|'level'|'assign-level'|'spent';rollback:boolean};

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
  if(typeof session.sessionManager.appendModelChange!=='function' || typeof session.extensionRunner?.emit!=='function')
    throw Error('Auto: unsupported selection rollback');
  return session;
}

// Temporary instance guards, never process-wide action overrides. A one-use
// permit cannot leak authority to a later model_select observer on our stack.
export function guardSelection(proto:Prototype,pi:Setters,ctx:LiveContext,checkLive:()=>void){
  const s=boundSession(proto,pi,ctx),owner=new AsyncLocalStorage<Permit>(),undo:(()=>void)[]=[];
  const original=s.agent.state.model,originalLevel=pi.getThinkingLevel();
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
      if(!p.rollback)checkLive();
      if(key==='setModel'){
        // Pi 1.7.0 reads `this` again after awaiting auth, before its first
        // mutation. Revoking just this invocation's receiver makes that late
        // continuation inert, without retaining any guard on the live session.
        const receiver=Proxy.revocable(s,{});undo.push(receiver.revoke);
        return fn.apply(receiver.proxy,args);
      }
      return fn.apply(this,args);
    }});
    undo.push(()=>{if(prior)Object.defineProperty(obj,key,prior);else Reflect.deleteProperty(obj,key);});
  }
  const release=()=>{while(undo.length)undo.pop()!();};
  try{
    method(s,'setModel',(p,m)=>{if(p.step!=='enter'||m!==p.model)return false;p.step='assign';return true;});
    method(s,'setThinkingLevel',(p,l)=>{if(p.step!=='default' && !(p.step==='level' && l===p.level))return false;p.step='assign-level';return true;});
    for(const k of ['cycleModel','cycleThinkingLevel'] as const)method(s,k);
    for(const k of ['setModelThinkingLevel','removeModelThinkingLevel','setDefaultThinkingLevel'] as const)method(s.settingsManager,k);
    // setModel may have entered auth BEFORE acquisition. Refuse it at the
    // actual synchronous write, before any transcript/default mutation.
    const state=s.agent.state,desc=Object.getOwnPropertyDescriptor(state,'model');
    if(!desc?.configurable || !desc.writable)throw Error('Auto: unsupported selection guard');
    let model=state.model;
    Object.defineProperty(state,'model',{configurable:true,enumerable:desc.enumerable,get:()=>model,set(m:Model){
      const p=owner.getStore();if(!p || p.step!=='assign' || p.model!==m)return refuse(true);
      if(!p.rollback)checkLive();model=m;p.step='default';
    }});
    undo.push(()=>Object.defineProperty(state,'model',{...desc,value:model}));
    const ld=Object.getOwnPropertyDescriptor(state,'thinkingLevel');
    if(!ld?.configurable || !ld.writable)throw Error('Auto: unsupported level guard');
    let thinking=state.thinkingLevel;
    Object.defineProperty(state,'thinkingLevel',{configurable:true,enumerable:ld.enumerable,get:()=>thinking,set(l:ThinkingLevel){
      const p=owner.getStore();if(!p || p.step!=='assign-level')return refuse(true);
      if(!p.rollback)checkLive();thinking=l;p.step='spent';
    }});
    undo.push(()=>Object.defineProperty(state,'thinkingLevel',{...ld,value:thinking}));
  }catch(e){release();throw e;}
  const level=(l:ThinkingLevel,rollback=false)=>owner.run({level:l,step:'level',rollback},()=>pi.setThinkingLevel(l));
  return {release,level,
    model:(m:Model)=>notifying.run(ctx.sessionManager,()=>owner.run({model:m,step:'enter',rollback:false},()=>pi.setModel(m))),
    // Compensation restores *only* the original auto selection; it is not a
    // new physical selection or a provider call. Pi's state + model_change +
    // native level setter mirror agent-session.js:2125–2135 without auth I/O.
    restore(){
      const previous=s.agent.state.model;
      const changed=previous.provider!==original.provider || previous.id!==original.id;
      if(changed){
        owner.run({model:original,step:'assign',rollback:true},()=>{s.agent.state.model=original;});
        s.sessionManager.appendModelChange(original.provider,original.id);
      }
      if(pi.getThinkingLevel()!==originalLevel)level(originalLevel,true);
      if(s.agent.state.model.provider!==original.provider || s.agent.state.model.id!==original.id || pi.getThinkingLevel()!==originalLevel)
        throw Error('Auto: could not restore pre-route pair');
      if(changed)notifying.run(ctx.sessionManager,()=>{
        // Observation is best effort; mutation and persistence have finished.
        void s.extensionRunner.emit({type:'model_select',model:original,previousModel:previous,source:'set'}).catch(()=>{});
      });
    },
  };
}
