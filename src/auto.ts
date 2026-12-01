import {AsyncLocalStorage} from 'node:async_hooks';
import type {ThinkingLevel} from './config.ts';
import type {Setters} from './apply.ts';
import type {RouterContext} from './context.ts';
import type {Model} from './decision.ts';

import {changesSince,concurrentSelection,UncertainSelection,type Journal,type Selected} from './selection.ts';
export type LiveContext=RouterContext & {model?:Model;abort():void;sessionManager:Journal & {getSessionId():string}};
type Request={reason:string;signal?:AbortSignal};
export type Pair={model:Model;thinkingLevel:string};
type Input={text:string;source:string;images?:unknown[];streamingBehavior?:'steer'|'followUp'};
type AutoHost=Setters & {
  getSettings():{modelThinkingLevels?:Record<string,ThinkingLevel>;defaultThinkingLevel?:ThinkingLevel};
  registerVirtualModel(def:{provider:string;id:string;name:string;route(req:Request,ctx:LiveContext):Promise<Pair>}):void;
  on(event:'input',handler:(e:Input,ctx:LiveContext)=>{action:'transform';text:string;images:unknown[]}|{action:'handled'}|void):void;
  on(event:'before_agent_start',handler:(e:{messageType:string;images?:unknown[]},ctx:LiveContext)=>void):void;
  on(event:'model_select',handler:(e:{model:Model},ctx:LiveContext)=>void):void;
  on(event:'thinking_level_select',handler:(e:{level:ThinkingLevel;previousLevel:ThinkingLevel},ctx:LiveContext)=>void):void;
  on(event:'session_shutdown'|'session_tree'|'agent_end',handler:()=>void):void;
};
const isAuto=(ctx:LiveContext)=>ctx.model?.provider==='pi-task-router' && ctx.model.id==='auto';
export type Commit=(target:Model,verify:()=>void)=>Promise<void>;
export function registerAuto(pi:AutoHost, resolve:(text:string,ctx:LiveContext,signal:AbortSignal,commit:Commit,sameSession:()=>boolean)=>Promise<Pair>) {
  let generation=new AbortController();
  type Submission={session:string;anchor:string|null;text:string;envelope:unknown[]};
  let pending:Submission|undefined, active:Submission|undefined;
  const captured=new WeakSet<unknown[]>();
  // Attribute model_select to the setter that caused it, not to whichever
  // model ID happened to be expected when asynchronous auth finished.
  const writing=new AsyncLocalStorage<Model>();
  let choice:Selected|undefined;
  let lifetime={};
  function invalidate(){generation.abort();generation=new AbortController();pending=undefined;active=undefined;}
  pi.on('model_select',(e)=>{
    if(writing.getStore()===e.model)return;
    choice={model:e.model,level:pi.getThinkingLevel()};
    invalidate();
  });
  pi.on('thinking_level_select',(e,ctx)=>{
    if(!writing.getStore() && ctx.model && pi.getThinkingLevel()===e.level){
      choice={model:ctx.model,level:e.level};
      invalidate();
    }
  });
  for(const event of ['session_shutdown','session_tree'] as const) pi.on(event,()=>{lifetime={};choice=undefined;invalidate();});
  pi.on('agent_end',()=>{active=undefined;});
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
    captured.add(envelope);
    pending={text:e.text,anchor:ctx.sessionManager.getLeafId(),session:ctx.sessionManager.getSessionId(),envelope};
    return {action:'transform',text:e.text,images:envelope};
  });
  pi.on('before_agent_start',(e,ctx)=>{
    active=undefined;
    if(e.messageType!=='user')return;
    if(pending && pending.envelope===e.images && isAuto(ctx) && pending.session===ctx.sessionManager.getSessionId()){
      active=pending;pending=undefined;
    }else if(e.images && captured.has(e.images)){
      // A newer submission/selection invalidated this specific preflight. It
      // may now be on a concrete model, so waiting for route() is not safe.
      ctx.abort();
    }
  });
  pi.registerVirtualModel({provider:'pi-task-router',id:'auto',name:'Auto (task router)',async route(req,ctx){
    if(req.reason!=='user')throw Error('Auto requires a new user request');
    const task=active;
    active=undefined;
    if(!task || !task.text.trim() || !isAuto(ctx) || task.session!==ctx.sessionManager.getSessionId())throw Error('Auto requires an unambiguous new user request');
    const signal=AbortSignal.any([generation.signal,...(req.signal?[req.signal]:[])]);
    signal.throwIfAborted();
    const life=lifetime;
    const sameSession=()=>life===lifetime && ctx.sessionManager.getSessionId()===task.session;
    const commit:Commit=async (target,verify)=>{
      const {clampThinkingLevel}=await import('@earendil-works/pi-ai');
      signal.throwIfAborted();
      if(!ctx.model)throw Error('Auto: missing selection');
      const original={model:ctx.model,level:pi.getThinkingLevel()}, before=choice;
      const journal=ctx.sessionManager;
      // On an explicit --model override Pi's _recordSelection() journals the
      // already-current auto just before the run. This isn't a switch away.
      if(changesSince(journal,task.anchor).some(e=>e.type==='model_change' &&
        (e.provider!==original.model.provider || e.modelId!==original.model.id)))throw Error('Auto: selection changed before commit');
      let uncertain=false;
      const preference=(m:Model)=>{
        const settings=pi.getSettings();
        return settings.modelThinkingLevels?.[`${m.provider}/${m.id}`] ?? settings.defaultThinkingLevel;
      };
      const write=async(m:Model)=>{
        const anchor=journal.getLeafId(), initial={model:ctx.model!,level:pi.getThinkingLevel()};
        const preferred=preference(m);
        if(!await writing.run(m,()=>pi.setModel(m)))return;
        // Reconcile in the caller, immediately before its next synchronous
        // write, not before a promise handoff that could let another edit in.
        return ()=>{
          if(!sameSession())throw Error('Auto: session changed');
          if(preference(m)!==preferred)throw Error('Auto: switch preference changed during commit');
          try {
            const other=concurrentSelection(changesSince(journal,anchor),initial,m,
              prior=>clampThinkingLevel(m,preferred ?? prior),(p,id)=>ctx.modelRegistry.find(p,id));
            if(other){choice=other;invalidate();}
          }catch(e){uncertain=e instanceof UncertainSelection;throw e;}
        };
      };
      const selected=(m:Model)=>ctx.model?.provider===m.provider && ctx.model?.id===m.id;
      try {
        const reconcile=await write(target);
        if(!reconcile)throw Error('Auto: model switch rejected');
        reconcile();
        signal.throwIfAborted();
        writing.run(target,verify); // includes level setter and the effective-pair check
      } catch(error) {
        if(!sameSession() || uncertain)throw error;
        // A non-cancellable host setter can leave a partial model/level change.
        // Repair the whole pair before surfacing failure; a later selection wins.
        let observed:typeof choice;
        do {
          observed=choice;
          const restore=observed && observed!==before ? observed : original;
          if(!selected(restore.model)){
            const reconcile=await write(restore.model);
            if(!reconcile)throw Error('Auto: could not restore selection');
            reconcile();
          }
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
