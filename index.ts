import {homedir} from 'node:os';
import {join} from 'node:path';
import {exampleName,provisionExample} from './src/example.ts';
import {agentDirectory,budgetReader,busResolver,noAliases,type ResolveAlias} from './src/budget-reader.ts';
import {autoResolver} from './src/apply.ts';
import {registerAuto} from './src/auto.ts';
import { loadConfig, type RouterConfig } from './src/config.ts';
import { advisoryReport, reportEntry, type AdvisoryMode, type Report } from './src/report.ts';
import { blocked, routeTask, type Registry } from './src/route.ts';

import {card, summary, type Layout} from './src/display.ts';
import { operatorDialog, scopedRegistry, type RouterContext } from './src/context.ts';

export type RouteCommand = {description:string; handler(task:string, ctx:RouterContext): Promise<void>};
export type ToolResult = {content:{type:'text';text:string}[];details:Report | null};
export type RouteTool = {name:string; label:string; description:string;parameters:{type:'object';properties:{task:{type:'string'}};required:['task'];additionalProperties:false};
  renderResult(result:ToolResult):ReturnType<typeof card>;
  execute(id:string,args:{task:string},signal:AbortSignal|undefined,update:unknown,ctx:RouterContext):Promise<ToolResult>};
type Commands = {
  registerEntryRenderer(type:string,render:(entry:{data?:Report})=>ReturnType<typeof card>|undefined):void;
  registerTool(tool:RouteTool):void;
  appendEntry(type:string,report:Report):void;
  on(...args:['session_shutdown', () => void] | ['session_start', (event:unknown,ctx:RouterContext) => Promise<void>]):void;
  registerCommand(name:string, command:RouteCommand):void;
};

async function ownerPolicy() {
  const { getAgentDir } = await import('@earendil-works/pi-coding-agent');
  return loadConfig(getAgentDir());
}

async function hostLevels():Promise<Registry['supportedLevels']> {
  return (await import('@earendil-works/pi-ai')).getSupportedThinkingLevels;
}

export default async function taskRouter(pi:Commands & Parameters<typeof registerAuto>[0] & {events?:{emit(channel:string,data:unknown):void}}, layout=()=>import('@earendil-works/pi-tui')) {
  // One resolver per extension instance: never answer from another host's bus.
  const resolveAlias=busResolver(()=>pi.events);
  registerAuto(pi,autoResolver(ownerPolicy,hostLevels,(ctx,r)=>{
    if(ctx.mode==='tui' && ctx.hasUI)pi.appendEntry(reportEntry,r);
    else process.stderr.write(`${summary(r)}\n`);
  },undefined,resolveAlias));
  registerRouter(pi,ownerPolicy,hostLevels,await layout(),agentDirectory,resolveAlias);
}
export function registerRouter(pi: Commands, readPolicy: () => Promise<RouterConfig>, levels:typeof hostLevels,tui:Layout, getDir=agentDirectory, resolveAlias:ResolveAlias=noAliases): void {
  pi.registerEntryRenderer(reportEntry,entry=>entry.data ? card(entry.data,tui) : undefined);
  let session = new AbortController();
  pi.on('session_shutdown', () => { session.abort(); session = new AbortController(); });
  async function evaluate(mode:AdvisoryMode, task:string, ctx:RouterContext, call?:AbortSignal) {
    const lifetime=session.signal;
    const signal=AbortSignal.any([lifetime,...(ctx.signal?[ctx.signal]:[]),...(call?[call]:[])]);
    const decision=await routeTask(readPolicy,task,scopedRegistry(ctx,await levels()),signal,
      mode==='preview' ? operatorDialog(ctx) : undefined,budgetReader(agentDirectory,ctx.sessionManager?.getSessionId(),undefined,undefined,undefined,resolveAlias));
    return {stale:lifetime.aborted,report:advisoryReport(mode,signal.aborted && decision.ok ? {ok:false,reason:'aborted'} : decision)};
  }
  const interactive=(ctx:RouterContext)=>ctx.mode==='tui' && ctx.hasUI;
  pi.on('session_start',async (_,ctx)=>{
    try {
      const dir=await getDir(),result=await provisionExample(dir);
      if(result.created && interactive(ctx)) {
        const path=dir===join(homedir(),'.pi','agent') ? `~/.pi/agent/${exampleName}` : result.path;
        ctx.ui.notify(`pi-task-router: example config at ${path} — copy to task-router.json and edit`);
      }
    } catch { /* An optional example must never block startup. */ }
  });
  pi.registerTool({name:'route_task',label:'Route task',description:'Recommend a class and eligible model/thinking pairs. Does not switch models or dispatch.',
    parameters:{type:'object',properties:{task:{type:'string'}},required:['task'],additionalProperties:false},
    renderResult(result){return result.details ? card(result.details,tui) : {invalidate(){},render:w=>tui.wrapTextWithAnsi(result.content[0]?.text ?? '',Math.max(1,w))};},
    async execute(_id,{task},signal,_update,ctx) {
      if (!task.trim()) return {content:[{type:'text',text:'Usage: route_task requires nonempty task text'}],details:null};
      const {stale,report}=await evaluate('advice',task,ctx,signal);
      if (!stale && !interactive(ctx)) process.stderr.write(`${summary(report)}\n`);
      return {content:[{type:'text',text:JSON.stringify(report)}],details:report};
    },
  });
  pi.registerCommand('route', {
    description:'Preview the class and model for a task (does not dispatch)',
    async handler(task, ctx) {
      if (task.trim()==='init') {
        const result=await provisionExample(await getDir(),true);
        const message=`pi-task-router: example ${result.created?'created':'already exists'} at ${result.path}`;
        if(interactive(ctx))ctx.ui.notify(message);else process.stderr.write(`${message}\n`);
        return;
      }
      if (!task.trim()) {
        if (interactive(ctx)) ctx.ui.notify('Usage: /route <task>'); else process.stderr.write('Usage: /route <task>\n');
        return;
      }
      const {stale,report}=await evaluate('preview',task,ctx);
      if (stale) return;
      if (interactive(ctx)) pi.appendEntry(reportEntry,report);
      else {
        process.stderr.write(`${summary(report)}\n`);
        if (!report.ok) throw new Error(blocked(report)); // host command error is separate
      }
    },
  });
}
