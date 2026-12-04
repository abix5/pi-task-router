import {guardSelection,ownNotification,type Setters} from './selection-lock.ts';
import {levels,type ThinkingLevel} from './config.ts';
import type {RouterContext} from './context.ts';
import {whileLive,type Model} from './decision.ts';

export type LiveContext=RouterContext & {model?:Model;abort():void;sessionManager:{getSessionId():string}};
type Request={reason:string;thinkingLevel:ThinkingLevel;signal?:AbortSignal};
export type Pair={model:Model;thinkingLevel:string};
type Input={text:string;source:string;images?:unknown[];streamingBehavior?:'steer'|'followUp'};
type AutoHost=Setters & {
  registerVirtualModel(def:{provider:string;id:string;name:string;thinkingLevels:readonly ThinkingLevel[];route(req:Request,ctx:LiveContext):Promise<Pair>}):void;
  on(event:'input',handler:(e:Input,ctx:LiveContext)=>{action:'transform';text:string;images:unknown[]}|{action:'handled'}|void):void;
  on(event:'before_agent_start',handler:(e:{messageType:string;images?:unknown[]},ctx:LiveContext)=>void):void;
  on(event:'model_select',handler:(e:{model:Model},ctx:LiveContext)=>void):void;
  on(event:'session_shutdown'|'session_tree'|'agent_end',handler:()=>void):void;
};
const isAuto=(ctx:LiveContext)=>ctx.model?.provider==='pi-task-router' && ctx.model.id==='auto';
export type PreparedPair=Pair & {report?:(failure?:string)=>void};
export type Commit=(target:Model,level:ThinkingLevel,verify:()=>void)=>Promise<void>;
export function registerAuto(pi:AutoHost, resolve:(text:string,ctx:LiveContext,signal:AbortSignal,commit:Commit,sameSession:()=>boolean,checkLive:()=>void,ignoredThinking:ThinkingLevel)=>Promise<PreparedPair>,deadlineMs=60_000) {
  let generation=new AbortController();
  type Submission={session:string;text:string;envelope:unknown[]};
  let pending:Submission|undefined, active:Submission|undefined;
  const captured=new WeakSet<unknown[]>();
  let deciding=false,lifetime={};
  function invalidate(){generation.abort();generation=new AbortController();pending=undefined;active=undefined;}
  pi.on('model_select',(_,ctx)=>{if(!deciding && !ownNotification(ctx))invalidate();});
  for(const event of ['session_shutdown','session_tree'] as const)pi.on(event,()=>{lifetime={};invalidate();});
  pi.on('agent_end',()=>{active=undefined;});
  pi.on('input',(e,ctx)=>{
    if(deciding || (isAuto(ctx) && e.streamingBehavior)){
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
    pending={text:e.text,session:ctx.sessionManager.getSessionId(),envelope};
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
  pi.registerVirtualModel({provider:'pi-task-router',id:'auto',name:'Auto (task router)',thinkingLevels:levels,async route(req,ctx){
    if(req.reason!=='user')throw Error('Auto requires a new user request');
    const task=active;
    active=undefined;
    if(!task || !task.text.trim() || !isAuto(ctx) || task.session!==ctx.sessionManager.getSessionId())throw Error('Auto requires an unambiguous new user request');
    const expiresAt=performance.now()+deadlineMs, missed=new AbortController();
    const signal=AbortSignal.any([missed.signal,AbortSignal.timeout(deadlineMs),generation.signal,...(req.signal?[req.signal]:[])]);
    // The timer wakes pending awaits. The clock authorizes writes: a promise
    // continuation can run after expiresAt but before the timer gets CPU time.
    const checkDeadline=()=>{
      if(!signal.aborted && performance.now()>=expiresAt)missed.abort(new DOMException('routing deadline expired','TimeoutError'));
      if(signal.reason?.name==='TimeoutError')throw Error('Route blocked: routing deadline expired');
    };
    const checkLive=()=>{checkDeadline();signal.throwIfAborted();};
    checkLive();
    const life=lifetime;
    const sameSession=()=>life===lifetime && ctx.sessionManager.getSessionId()===task.session;
    const {AgentSession}=await whileLive(signal,()=>import('@earendil-works/pi-coding-agent')).catch(e=>{checkLive();throw e;});
    checkLive();
    if(deciding || !sameSession() || !isAuto(ctx))throw Error('Auto: selection is no longer available');
    const lock=guardSelection(AgentSession.prototype,pi,ctx,checkLive);
    deciding=true;
    let attempted=false;
    const commit:Commit=async(target,level,verify)=>{
      checkLive();attempted=true;
      if(!await whileLive(signal,()=>lock.model(target)))throw Error('Auto: model switch rejected');
      checkLive();verify();checkLive();lock.level(level);verify();
      if(pi.getThinkingLevel()!==level)throw Error('Auto: thinking level did not hold');
    };
    try{
      const {model,thinkingLevel,report}=await resolve(task.text,ctx,signal,commit,sameSession,checkLive,req.thinkingLevel);
      try{checkLive();}catch(e){
        if(sameSession())report?.(signal.reason?.name==='TimeoutError'?'routing deadline expired':'routing cancelled');
        throw e;
      }
      report?.();
      checkLive();return {model,thinkingLevel};
    }catch(error){
      if(attempted && sameSession())lock.restore();
      checkDeadline();throw error;
    }finally{lock.release();deciding=false;}
  }});
}
