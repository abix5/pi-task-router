import {AsyncLocalStorage} from 'node:async_hooks';
import type {ThinkingLevel} from './config.ts';
import type {Setters} from './apply.ts';
import type {RouterContext} from './context.ts';
import type {Model} from './decision.ts';

type SavedPair={model:Model;level:ThinkingLevel};
export type LiveContext=RouterContext & {model?:Model;sessionManager:{getSessionId():string}};
type Request={reason:string;signal?:AbortSignal};
export type Pair={model:Model;thinkingLevel:string};
type Input={text:string;source:string;images?:unknown[];streamingBehavior?:'steer'|'followUp'};
type AutoHost=Setters & {
  registerVirtualModel(def:{provider:string;id:string;name:string;route(req:Request,ctx:LiveContext):Promise<Pair>}):void;
  on(event:'input',handler:(e:Input,ctx:LiveContext)=>{action:'transform';text:string;images:unknown[]}|{action:'handled'}|void):void;
  on(event:'before_agent_start',handler:(e:{messageType:string;images?:unknown[]},ctx:LiveContext)=>void):void;
  on(event:'model_select',handler:(e:{model:Model},ctx:LiveContext)=>void):void;
  on(event:'thinking_level_select',handler:(e:{level:ThinkingLevel},ctx:LiveContext)=>void):void;
  on(event:'session_shutdown'|'session_tree'|'agent_end',handler:()=>void):void;
};
const isAuto=(ctx:LiveContext)=>ctx.model?.provider==='pi-task-router' && ctx.model.id==='auto';
export type Commit=(target:Model,verify:()=>void)=>Promise<void>;
export function registerAuto(pi:AutoHost, resolve:(text:string,ctx:LiveContext,signal:AbortSignal,commit:Commit,sameSession:()=>boolean)=>Promise<Pair>) {
  let generation=new AbortController();
  let pending:{session:string;text:string;envelope:unknown[];started:boolean}|undefined;
  // Attribute model_select to the setter that caused it, not to whichever
  // model ID happened to be expected when asynchronous auth finished.
  const writing=new AsyncLocalStorage<Model>();
  let choice:SavedPair|undefined;
  let lifetime={};
  function invalidate(){generation.abort();generation=new AbortController();pending=undefined;}
  pi.on('model_select',(e)=>{
    if(writing.getStore()===e.model)return;
    choice={model:e.model,level:pi.getThinkingLevel()};
    invalidate();
  });
  pi.on('thinking_level_select',(e,ctx)=>{
    if(!writing.getStore() && choice && ctx.model?.provider===choice.model.provider && ctx.model.id===choice.model.id)
      choice={...choice,level:e.level};
  });
  for(const event of ['session_shutdown','session_tree'] as const) pi.on(event,()=>{lifetime={};choice=undefined;invalidate();});
  pi.on('agent_end',invalidate);
  pi.on('input',(e,ctx)=>{
    if(isAuto(ctx) && e.streamingBehavior){
      // Pi constructs a different user message for the streaming queue. It
      // supplies no submission ID at delivery, which may be after a model switch.
      const message='Auto: not queued. Submit this message after the current run finishes.';
      if(ctx.mode==='tui' && ctx.hasUI)ctx.ui.notify(message,'error');else process.stderr.write(`${message}\n`);
      return {action:'handled'};
    }
    invalidate();
    if(!isAuto(ctx) || e.source==='extension')return;
    // Pi carries this array unchanged from input, through template expansion, into
    // before_agent_start. Give each submission its own identity without adding a
    // marker to the prompt, altering attachments, or reading attachment data.
    const envelope=e.images?.slice() ?? [];
    pending={text:e.text,session:ctx.sessionManager.getSessionId(),envelope,started:false};
    return {action:'transform',text:e.text,images:envelope};
  });
  pi.on('before_agent_start',(e,ctx)=>{
    if(pending) pending.started=isAuto(ctx) && e.messageType==='user' && pending.envelope===e.images && pending.session===ctx.sessionManager.getSessionId();
  });
  pi.registerVirtualModel({provider:'pi-task-router',id:'auto',name:'Auto (task router)',async route(req,ctx){
    if(req.reason!=='user')throw Error('Auto requires a new user request');
    const task=pending;
    pending=undefined;
    if(!task?.started || !task.text.trim() || !isAuto(ctx) || task.session!==ctx.sessionManager.getSessionId())throw Error('Auto requires an unambiguous new user request');
    const signal=AbortSignal.any([generation.signal,...(req.signal?[req.signal]:[])]);
    signal.throwIfAborted();
    const life=lifetime;
    const sameSession=()=>life===lifetime && ctx.sessionManager.getSessionId()===task.session;
    const commit:Commit=async (target,verify)=>{
      signal.throwIfAborted();
      if(!ctx.model)throw Error('Auto: missing selection');
      const original={model:ctx.model,level:pi.getThinkingLevel()}, before=choice;
      const write=(m:Model)=>writing.run(m,()=>pi.setModel(m));
      const selected=(m:Model)=>ctx.model?.provider===m.provider && ctx.model?.id===m.id;
      try {
        if(!await write(target))throw Error('Auto: model switch rejected');
        signal.throwIfAborted();
        writing.run(target,verify); // includes level setter and the effective-pair check
      } catch(error) {
        if(!sameSession())throw error;
        // A non-cancellable host setter can leave a partial model/level change.
        // Repair the whole pair before surfacing failure; a later selection wins.
        let observed:typeof choice;
        do {
          observed=choice;
          const restore=observed && observed!==before ? observed : original;
          if(!selected(restore.model) && !await write(restore.model))throw Error('Auto: could not restore selection');
          if(!sameSession())throw error;
          if(choice!==observed)continue;
          if(pi.getThinkingLevel()!==restore.level)writing.run(restore.model,()=>pi.setThinkingLevel(restore.level));
          if(!selected(restore.model) || pi.getThinkingLevel()!==restore.level)throw Error('Auto: could not restore selection');
        } while(choice!==observed);
        if(choice!==before)throw Error('selection changed during routing; your choice kept');
        throw error;
      }
    };
    return resolve(task.text,ctx,signal,commit,sameSession);
  }});
}
