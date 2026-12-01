import { loadConfig, type RouterConfig } from './src/config.ts';
import { advisoryReport, headline, reportEntry, type AdvisoryMode, type Report } from './src/report.ts';
import { blocked, routeTask, type Registry } from './src/route.ts';

import { operatorDialog, scopedRegistry, type RouterContext } from './src/context.ts';

export type RouteCommand = {description:string; handler(task:string, ctx:RouterContext): Promise<void>};
export type ToolResult = {content:{type:'text';text:string}[];details:Report | null};
export type RouteTool = {name:string; label:string; description:string;parameters:{type:'object';properties:{task:{type:'string'}};required:['task'];additionalProperties:false};
  execute(id:string,args:{task:string},signal:AbortSignal|undefined,update:unknown,ctx:RouterContext):Promise<ToolResult>};
type Commands = {
  registerTool(tool:RouteTool):void;
  appendEntry(type:string,report:Report):void;
  on(event:'session_shutdown', handler:() => void):void;
  registerCommand(name:string, command:RouteCommand):void;
};

async function ownerPolicy() {
  const { getAgentDir } = await import('@earendil-works/pi-coding-agent');
  return loadConfig(getAgentDir());
}

async function hostLevels():Promise<Registry['supportedLevels']> {
  return (await import('@earendil-works/pi-ai')).getSupportedThinkingLevels;
}

export default function taskRouter(pi: Commands, readPolicy: () => Promise<RouterConfig> = ownerPolicy, levels=hostLevels): void {
  let session = new AbortController();
  pi.on('session_shutdown', () => { session.abort(); session = new AbortController(); });
  async function evaluate(mode:AdvisoryMode, task:string, ctx:RouterContext, call?:AbortSignal) {
    const lifetime=session.signal;
    const signal=AbortSignal.any([lifetime,...(ctx.signal?[ctx.signal]:[]),...(call?[call]:[])]);
    const decision=await routeTask(readPolicy,task,scopedRegistry(ctx,await levels()),signal,
      mode==='preview' ? operatorDialog(ctx) : undefined);
    return {stale:lifetime.aborted,report:advisoryReport(mode,signal.aborted && decision.ok ? {ok:false,reason:'aborted'} : decision)};
  }
  const interactive=(ctx:RouterContext)=>ctx.mode==='tui' && ctx.hasUI;
  pi.registerTool({name:'route_task',label:'Route task',description:'Recommend a class and eligible model/thinking pairs. Does not switch models or dispatch.',
    parameters:{type:'object',properties:{task:{type:'string'}},required:['task'],additionalProperties:false},
    async execute(_id,{task},signal,_update,ctx) {
      if (!task.trim()) return {content:[{type:'text',text:'Usage: route_task requires nonempty task text'}],details:null};
      const {stale,report}=await evaluate('advice',task,ctx,signal);
      if (!stale && !interactive(ctx)) process.stderr.write(`${headline(report)}\n`);
      return {content:[{type:'text',text:JSON.stringify(report)}],details:report};
    },
  });
  pi.registerCommand('route', {
    description:'Preview the class and model for a task (does not dispatch)',
    async handler(task, ctx) {
      if (!task.trim()) {
        if (interactive(ctx)) ctx.ui.notify('Usage: /route <task>'); else process.stderr.write('Usage: /route <task>\n');
        return;
      }
      const {stale,report}=await evaluate('preview',task,ctx);
      if (stale) return;
      if (interactive(ctx)) pi.appendEntry(reportEntry,report);
      else {
        process.stderr.write(`${headline(report)}\n`);
        if (!report.ok) throw new Error(blocked(report)); // host command error is separate
      }
    },
  });
}
