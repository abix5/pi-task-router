import {AsyncLocalStorage} from 'node:async_hooks';
import type {ThinkingLevel} from './config.ts';
import type {Setters} from './apply.ts';
import type {RouterContext} from './context.ts';
import type {Model} from './decision.ts';

type Selection={provider:string;id:string};
export type LiveContext=RouterContext & {model?:Selection;sessionManager:{getSessionId():string}};
type Request={reason:string;signal?:AbortSignal};
export type Pair={model:Model;thinkingLevel:string};
type Input={text:string;source:string;images?:unknown[]};
type AutoHost=Setters & {
  registerVirtualModel(def:{provider:string;id:string;name:string;route(req:Request,ctx:LiveContext):Promise<Pair>}):void;
  on(event:'input',handler:(e:Input,ctx:LiveContext)=>{action:'transform';text:string;images:unknown[]}|void):void;
  on(event:'before_agent_start',handler:(e:{messageType:string;images?:unknown[]},ctx:LiveContext)=>void):void;
  on(event:'model_select',handler:(e:{model:Model},ctx:LiveContext)=>void):void;
  on(event:'thinking_level_select',handler:(e:{level:ThinkingLevel},ctx:LiveContext)=>void):void;
  on(event:'session_shutdown'|'session_tree'|'agent_end',handler:()=>void):void;
};
const isAuto=(ctx:LiveContext)=>ctx.model?.provider==='pi-task-router' && ctx.model.id==='auto';
export type Commit=(target:Model)=>Promise<boolean>;
export function registerAuto(pi:AutoHost, resolve:(text:string,ctx:LiveContext,signal:AbortSignal,commit:Commit,sameSession:()=>boolean)=>Promise<Pair>) {
  let generation=new AbortController();
  let pending:{session:string;text:string;envelope:unknown[];started:boolean}|undefined;
  // Attribute model_select to the setter that caused it, not to whichever
  // model ID happened to be expected when asynchronous auth finished.
  const writing=new AsyncLocalStorage<Model>();
  let choice:{model:Model;level:ThinkingLevel}|undefined;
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
    const commit:Commit=async target=>{
      signal.throwIfAborted(); // immediately before invoking the real setter
      const before=choice;
      const write=(m:Model)=>writing.run(m,()=>pi.setModel(m));
      try {return await write(target);}
      finally {
        if(sameSession() && choice && choice!==before){
          // Pi can finish auth and overwrite a selection made while it waited.
          // If another selection arrives during repair, honor the latest pair.
          let restore:NonNullable<typeof choice>;
          do {
            restore=choice;
            if(ctx.model?.provider!==restore.model.provider || ctx.model.id!==restore.model.id){
              if(!await write(restore.model))throw Error('Auto: could not restore newer selection');
            }
            if(!sameSession())throw Error('Auto: session changed');
            if(choice===restore){
              writing.run(restore.model,()=>pi.setThinkingLevel(restore.level));
              if(ctx.model?.id!==restore.model.id || ctx.model.provider!==restore.model.provider || pi.getThinkingLevel()!==restore.level)
                throw Error('Auto: could not restore newer selection');
            }
          } while(choice!==restore);
          throw Error('selection changed during routing; your choice kept');
        }
      }
    };
    return resolve(task.text,ctx,signal,commit,sameSession);
  }});
}
