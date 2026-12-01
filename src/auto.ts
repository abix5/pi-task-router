import type {RouterContext} from './context.ts';
import type {Model} from './decision.ts';

type Selection={provider:string;id:string};
export type LiveContext=RouterContext & {model?:Selection;sessionManager:{getSessionId():string}};
type Request={reason:string;signal?:AbortSignal};
export type Pair={model:Model;thinkingLevel:string};
type Input={text:string;source:string;images?:unknown[]};
type AutoHost={
  registerVirtualModel(def:{provider:string;id:string;name:string;route(req:Request,ctx:LiveContext):Promise<Pair>}):void;
  on(event:'input',handler:(e:Input,ctx:LiveContext)=>{action:'transform';text:string;images:unknown[]}|void):void;
  on(event:'before_agent_start',handler:(e:{messageType:string;images?:unknown[]},ctx:LiveContext)=>void):void;
  on(event:'model_select',handler:(e:{model:Selection;previousModel?:Selection})=>void):void;
  on(event:'session_shutdown'|'session_tree'|'agent_end',handler:()=>void):void;
};
const isAuto=(ctx:LiveContext)=>ctx.model?.provider==='pi-task-router' && ctx.model.id==='auto';
export function registerAuto(pi:AutoHost, resolve:(text:string,ctx:LiveContext,signal:AbortSignal,expectSwitch:(target:Selection)=>void)=>Promise<Pair>) {
  let generation=new AbortController();
  let pending:{session:string;text:string;envelope:unknown[];started:boolean}|undefined;
  let expected:Selection|undefined;
  function invalidate(){expected=undefined;generation.abort();generation=new AbortController();pending=undefined;}
  pi.on('model_select',e=>{
    if(expected && e.model.provider===expected.provider && e.model.id===expected.id && e.previousModel?.provider==='pi-task-router' && e.previousModel.id==='auto'){expected=undefined;return;}
    invalidate();
  });
  for(const event of ['session_shutdown','session_tree','agent_end'] as const) pi.on(event,invalidate);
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
    const own=generation;
    try {return await resolve(task.text,ctx,signal,target=>{signal.throwIfAborted();expected=target;});}
    finally {if(generation===own)expected=undefined;}
  }});
}
