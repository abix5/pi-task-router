import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import type { Registry } from './route.ts';

export type RouterContext = {
  hasUI: boolean; ui: {notify(message:string, type?:'info'|'error'):void;
    select(message:string, options:string[], opts:{signal:AbortSignal}):Promise<string|undefined>};
  modelRegistry: Registry; signal?: AbortSignal;
};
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
  const {name,task,fork,persistent,agent}=event.input;
  if (typeof name!=='string' || !name.trim() || typeof task!=='string' || !task.trim()) return block('expected a name and a literal task');
  if (agent!==undefined) return block('cannot verify named role defaults');
  if (fork!==false || (persistent!==undefined && persistent!==false)) return block('expected a fresh standalone, nonpersistent launch (fork: false)');
  return 'eligible';
}
