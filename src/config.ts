import { readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

import type {KeyReference} from './credential.ts';

type Limits = { timeoutMs: number; maxTaskChars: number };
type Remote = KeyReference & { endpoint: string; model: string };
export type ClassifierConfig = Limits & (
  | { protocol: 'pi-registry'; ref: string }
  | (Remote & { protocol: 'system-one'; response: 'strict-pi' | 'choice-only' })
  | (Remote & { protocol: 'openai-chat-json'; output: 'json-schema' | 'json-object' })
);
// Pi 1.7 THINKING_LEVEL_OPTIONS (including max, distinct from xhigh).
export const levels = ['off','minimal','low','medium','high','xhigh','max'] as const;
export type ThinkingLevel = typeof levels[number];
export interface RouterConfig {
  version: 2;
  classifier: ClassifierConfig;
  classes: { id: string; description: string; target: string; substitute: string }[];
  aliases?: Record<string, string>;
  onFailure: { interactive: 'ask'; unattended: 'block'; maxUserRetries: number };
  effort: {levels:ThinkingLevel[]; thresholds:number[]};
  quota?: { enabled:false } | {dailyBudgetPercent:number; hysteresisPoints:number; source:KeyReference & {
    type:'cliproxyapi-pi-bridge'; origin:string; providers:Record<string,string>; sessionPrefixes?:Record<string,string>; timeoutMs:number
  }};
}

// Only developer-authored field names/reasons reach errors, never input values.
export class ConfigError extends Error {}
function invalid(field: string): never { throw new ConfigError(`Invalid task-router configuration: ${field}`); }
function object(v: unknown, keys: string[], field: string): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).some(k => !keys.includes(k))) invalid(field);
  return v as Record<string, unknown>;
}
function text(v: unknown, field: string): string {
  if (typeof v !== 'string' || !v.trim().length) invalid(field);
  return v;
}
function integer(v: unknown, min: number, max: number, field: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) invalid(field);
  return v;
}
function label(v: unknown, field: string): string {
  if (typeof v !== 'string' || !/^[\w.-]+$/u.test(v)) invalid(field);
  return v;
}
function exact(v: unknown, field: string): string {
  if (typeof v !== 'string' || !/^[\w.-]+\/[^\s,|*?\/]+(?:\/[^\s,|*?\/]+)*$/u.test(v)) invalid(field);
  return v;
}
function endpoint(v: unknown): string {
  if (typeof v !== 'string' || !/^https?:\/\//u.test(v) || /[\s\\?#]/u.test(v)) invalid('endpoint');
  const url = URL.parse(v);
  if (!url || url.username || url.password) invalid('endpoint');
  if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) invalid('endpoint');
  return v;
}
function keyReference(v:Record<string,unknown>):KeyReference {
  if ((v.apiKeyEnv===undefined)===(v.apiKeyFile===undefined)) invalid('expected exactly one of apiKeyEnv or apiKeyFile');
  if(v.apiKeyFile!==undefined){
    const path=text(v.apiKeyFile,'apiKeyFile');
    if(path.includes('\0') || !(isAbsolute(path) || path.startsWith('~/')))invalid('apiKeyFile');
    return {apiKeyFile:path};
  }
  if(typeof v.apiKeyEnv!=='string' || !/^[A-Za-z_][A-Za-z0-9_]*$/u.test(v.apiKeyEnv))invalid('apiKeyEnv');
  return {apiKeyEnv:v.apiKeyEnv};
}
function classifier(v: unknown): ClassifierConfig {
  const common = ['protocol', 'timeoutMs', 'maxTaskChars'];
  const remote = ['model', 'endpoint', 'apiKeyEnv', 'apiKeyFile'];
  const c = object(v, [...common, ...remote, 'ref', 'output', 'response'], 'classifier fields');
  const timeoutMs = integer(c.timeoutMs, 1, 120000, 'timeoutMs');
  const maxTaskChars = integer(c.maxTaskChars, 1, 65536, 'maxTaskChars');
  if (c.protocol === 'pi-registry') {
    object(c, [...common, 'ref'], 'pi-registry fields');
    return {protocol:c.protocol, ref:exact(c.ref, 'ref'), timeoutMs, maxTaskChars};
  }
  object(c, [...common, ...remote, c.protocol === 'system-one' ? 'response' : 'output'], 'remote classifier fields');
  const base = {timeoutMs, maxTaskChars, endpoint:endpoint(c.endpoint), model:text(c.model, 'model')};
  const credential=keyReference(c);
  if (c.protocol === 'system-one' && (c.response === 'strict-pi' || c.response === 'choice-only')) {
    return {...base, ...credential, protocol:c.protocol, response:c.response};
  }
  if (c.protocol === 'openai-chat-json' && (c.output === 'json-object' || c.output === 'json-schema')) {
    return {...base, ...credential, protocol:c.protocol, output:c.output};
  }
  return invalid('protocol or response mode');
}

function effortScale(value:unknown): RouterConfig['effort'] {
  const scale=object(value,['levels','thresholds'],'effort');
  if (!Array.isArray(scale.levels) || !scale.levels.length) invalid('effort.levels');
  const ordered=scale.levels.map((v,i,a)=>{
    const n=levels.indexOf(v);
    if(n<0 || (i>0 && n<=levels.indexOf(a[i-1]))) invalid('effort.levels (expected increasing Pi levels)');
    return levels[n]!;
  });
  if(!Array.isArray(scale.thresholds) || scale.thresholds.length!==ordered.length-1) invalid('effort.thresholds');
  const thresholds=scale.thresholds.map((v,i,a)=>{
    if(typeof v!=='number' || !Number.isFinite(v) || v<=0 || v>ordered.length-1 || (i>0 && v<=a[i-1])) invalid('effort.thresholds');
    return v;
  });
  return {levels:ordered,thresholds};
}
function quotaConfig(value:unknown): NonNullable<RouterConfig['quota']> {
  const q=object(value,['source','dailyBudgetPercent','hysteresisPoints','enabled'],'quota (use dailyBudgetPercent and hysteresisPoints)');
  if(q.enabled===false){object(q,['enabled'],'disabled quota fields');return {enabled:false};}
  object(q,['source','dailyBudgetPercent','hysteresisPoints'],'quota fields');
  const s=object(q.source,['type','origin','apiKeyEnv','apiKeyFile','providers','sessionPrefixes','timeoutMs'],'quota.source fields');
  const origin=endpoint(s.origin);
  if(!/^https?:\/\/[^/]+\/?$/u.test(origin)) invalid('quota.source.origin');
  if(s.type!=='cliproxyapi-pi-bridge') invalid('quota.source');
  if(!s.providers || typeof s.providers!=='object' || Array.isArray(s.providers) || !Object.keys(s.providers).length) invalid('quota.source.providers');
  const providers=Object.fromEntries(Object.entries(s.providers).map(([k,v])=>[label(k,'provider'),label(v,'proxy provider')]));
  let sessionPrefixes:Record<string,string>|undefined;
  if(s.sessionPrefixes!==undefined){
    const prefixes=s.sessionPrefixes;
    if(!prefixes || typeof prefixes!=='object' || Array.isArray(prefixes))invalid('quota.source.sessionPrefixes');
    sessionPrefixes=Object.fromEntries(Object.entries(prefixes).map(([k,v])=>{
      if(!Object.hasOwn(providers,k) || typeof v!=='string' || !/^(?:[a-z0-9-]+:)+$/u.test(v))invalid('quota.source.sessionPrefixes');
      return [k,v];
    }));
  }
  const daily=q.dailyBudgetPercent===undefined ? 100/7 : q.dailyBudgetPercent;
  const band=q.hysteresisPoints===undefined ? 3 : q.hysteresisPoints;
  if(typeof daily!=='number' || !(daily>0 && daily<=100)) invalid('quota.dailyBudgetPercent');
  if(typeof band!=='number' || !(band>=0 && band<100)) invalid('quota.hysteresisPoints');
  return {source:{type:s.type,origin,...keyReference(s),providers,...(sessionPrefixes && {sessionPrefixes}),timeoutMs:integer(s.timeoutMs,1,120000,'quota.source.timeoutMs')},dailyBudgetPercent:daily,hysteresisPoints:band};
}

export function parseConfig(value: unknown): RouterConfig {
  const c = object(value, ['version','classifier','classes','aliases','onFailure','quota','effort'], 'top-level fields');
  if (c.version === 1) invalid('migrate to v2: replace row thinking with substitute and add the shared effort scale');
  if (c.version !== 2) invalid('version');
  const policy = object(c.onFailure, ['interactive','unattended','maxUserRetries'], 'onFailure');
  if (policy.interactive !== 'ask' || policy.unattended !== 'block') invalid('onFailure');
  const maxUserRetries = integer(policy.maxUserRetries, 0, 3, 'maxUserRetries');
  const effort=effortScale(c.effort);
  const quota=c.quota===undefined ? undefined : quotaConfig(c.quota);

  let aliases: Record<string, string> | undefined;
  if (c.aliases !== undefined) {
    if (!c.aliases || typeof c.aliases !== 'object' || Array.isArray(c.aliases)) invalid('aliases');
    aliases = Object.fromEntries(Object.entries(c.aliases).map(([k, v]) => [label(k, 'alias name'), exact(v, 'alias destination')]));
  }
  if (!Array.isArray(c.classes) || c.classes.length === 0) invalid('classes');
  const ids = new Set<string>();
  const classes = c.classes.map((v, index) => {
    if(v && typeof v==='object' && Object.hasOwn(v,'thinking')) invalid(`classes[${index}].thinking: replace with substitute and shared effort`);
    const row = object(v, ['id','description','target','substitute'], 'class fields');
    const id = label(row.id, 'class id');
    if (ids.has(id)) invalid('duplicate class id');
    ids.add(id);
    const target = text(row.target, 'target');
    if (!aliases || !Object.hasOwn(aliases, target)) exact(target, 'target');
    const substitute=text(row.substitute,'substitute');
    if(!aliases || !Object.hasOwn(aliases,substitute)) exact(substitute,'substitute');
    return {id, description:text(row.description, 'class description'), target, substitute};
  });
  return {version:2, effort, classifier:classifier(c.classifier), classes, ...(aliases && {aliases}),
    onFailure:{interactive:'ask', unattended:'block', maxUserRetries}, ...(quota && {quota})};
}

/** Pass Pi's getAgentDir() here; never probe cwd or fall back to project files. */
export function loadConfig(agentDir: string): RouterConfig {
  if (!isAbsolute(agentDir)) invalid('agent directory');
  let value: unknown;
  try { value = JSON.parse(readFileSync(join(agentDir, 'task-router.json'), 'utf8')); }
  catch { return invalid('missing or unreadable task-router.json, or invalid JSON'); }
  return parseConfig(value);
}
