import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import type { RouterConfig } from './config.ts';
import { resolveTarget } from './decision.ts';
import { blocked, routeTask, type Registry } from './route.ts';

export type RouterContext = {
  mode?:string; hasUI: boolean; ui: {notify(message:string, type?:'info'|'error'):void;
    select(message:string, options:string[], opts:{signal:AbortSignal;timeout:number}):Promise<string|undefined>};
  modelRegistry: Registry; scopedModels?:readonly {model:{provider:string;id:string}}[]; signal?: AbortSignal;
};
// Pi RPC exposes ui.select even if the client never handles dialogs.
export function operatorDialog(ctx:RouterContext) {
  return ctx.mode==='tui' && ctx.hasUI && typeof ctx.ui?.select==='function' ? ctx.ui.select.bind(ctx.ui) : undefined;
}
// Match Herdr's effective scope: nonempty local scope intersected with
// the inherited exact allowlist (malformed inheritance admits no targets).
export function scopedRegistry(ctx:RouterContext):Registry {
  const r=ctx.modelRegistry;
  return {
    find:(p,id)=>r.find(p,id), getAll:()=>r.getAll(), hasConfiguredAuth:m=>r.hasConfiguredAuth(m),
    findOfType:(...args)=>r.findOfType(...args), classify:(...args)=>r.classify(...args),
    getAvailable() {
      const local=ctx.scopedModels, raw=process.env.PI_SUBAGENT_MODEL_SCOPE;
      let inherited:string[]|undefined;
      if (raw) {
        try { const parsed:unknown=JSON.parse(raw); inherited=Array.isArray(parsed)&&parsed.every(x=>typeof x==='string') ? parsed : []; }
        catch { inherited=[]; }
      }
      return r.getAvailable().filter(m=>(!local?.length || local.some(({model})=>m.id===model.id && m.provider===model.provider)) &&
        (!inherited || inherited.includes(`${m.provider}/${m.id}`)));
    },
  };
}
type Tool = {name:string; sourceInfo?:{path:string; source?:string}};
export type ToolCatalog = {getAllTools():Tool[]};
export type ToolEvent = {toolName:string; input:Record<string,unknown>};
type Block = {block:true; reason:string};
export type ToolHook = (event:ToolEvent, ctx:RouterContext) => Promise<Block|undefined>;
const block = (reason:string):Block => ({block:true,reason:`Route blocked: ${reason}`});

// Pi supplies the *registered tool's* entry path. Never trust launch arguments
// or a lookalike schema for origin, and never import/execute the host package.
function origin(pi:ToolCatalog):'herdr'|'other'|'unknown' {
  try {
    const matches=pi.getAllTools().filter(t=>t.name==='subagent');
    const info=matches.length===1 ? matches[0]?.sourceInfo : undefined;
    if (!info?.path || !isAbsolute(info.path)) return 'unknown';
    const root=dirname(dirname(dirname(info.path)));
    if (relative(root,info.path)!==join('pi-extension','subagents','index.ts')) {
      return info.path.split(sep).includes('pi-herdr-agents') || info.source?.includes('pi-herdr-agents') ? 'unknown' : 'other';
    }
    const pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
    if (pkg.name!=='pi-herdr-agents') return 'other';
    return pkg.version==='3.12.1' ? 'herdr' : 'unknown';
  } catch { return 'unknown'; }
}

/** No policy or task text leaves the parent until the host and mode are proven. */
export function prelaunchGate(pi:ToolCatalog, event:ToolEvent):Block|'eligible'|undefined {
  if (event.toolName!=='subagent' || event.input.model!=='auto') return;
  const host=origin(pi);
  if (host==='other') return;
  if (host!=='herdr') return block('cannot verify the supported Herdr tool');
  const {name,task,fork,persistent,notify,agent}=event.input;
  if (typeof name!=='string' || !name.trim() || typeof task!=='string' || !task.trim()) return block('expected a name and a literal task');
  if (agent!==undefined) return block('cannot verify named role defaults');
  if (notify===true) return block('notify requires a persistent specialist');
  if (fork!==false || (persistent!==undefined && persistent!==false)) return block('expected a fresh standalone, nonpersistent launch (fork: false)');
  return 'eligible';
}

export function prelaunchHook(pi:ToolCatalog, readPolicy:()=>Promise<RouterConfig>, session:()=>AbortSignal):ToolHook {
  return async (event, ctx) => {
    const gate = prelaunchGate(pi,event);
    if (gate!=='eligible') return gate;
    const input=event.input, task=input.task as string;
    const lifetime=session();
    const signal=ctx.signal ? AbortSignal.any([ctx.signal,lifetime]) : lifetime;
    try {
      const registry=scopedRegistry(ctx);
      const result=await routeTask(readPolicy,task,registry,signal,
        operatorDialog(ctx), (config,decision) => {
          if (event.input!==input || input.task!==task || prelaunchGate(pi,event)!=='eligible') return {ok:false,reason:'aborted'};
          const checked=resolveTarget(config,decision.classId,registry);
          if (!checked.ok) return {...decision,...checked};
          if (signal.aborted) return {ok:false,reason:'aborted'};
          input.model=checked.target; // Pi executes with this object, not a replacement
          return decision;
        });
      if (signal.aborted) return block('aborted');
      if (!result.ok) return {block:true,reason:blocked(result)};
    } catch { return block('prelaunch unavailable'); } // Pi handler exceptions do not veto execution.
  };
}
