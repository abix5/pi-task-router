import { readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

type Limits = { timeoutMs: number; maxTaskChars: number };
type Remote = { endpoint: string; model: string; apiKeyEnv?: string };
export type ClassifierConfig = Limits & (
  | { protocol: 'pi-registry'; ref: string }
  | (Remote & { protocol: 'system-one'; response: 'strict-pi' | 'choice-only' })
  | (Remote & { protocol: 'openai-chat-json'; output: 'json-schema' | 'json-object' })
);
// Pi 1.7 THINKING_LEVEL_OPTIONS (including max, distinct from xhigh).
const levels = ['off','minimal','low','medium','high','xhigh','max'] as const;
export type ThinkingLevel = typeof levels[number];
export interface RouterConfig {
  version: 1;
  classifier: ClassifierConfig;
  classes: { id: string; description: string; target: string; thinking: ThinkingLevel }[];
  aliases?: Record<string, string>;
  onFailure: { interactive: 'ask'; unattended: 'block'; maxUserRetries: number };
  quota?: { enabled: false };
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
function classifier(v: unknown): ClassifierConfig {
  const common = ['protocol', 'timeoutMs', 'maxTaskChars'];
  const remote = ['model', 'endpoint', 'apiKeyEnv'];
  const c = object(v, [...common, ...remote, 'ref', 'output', 'response'], 'classifier fields');
  const timeoutMs = integer(c.timeoutMs, 1, 120000, 'timeoutMs');
  const maxTaskChars = integer(c.maxTaskChars, 1, 65536, 'maxTaskChars');
  if (c.protocol === 'pi-registry') {
    object(c, [...common, 'ref'], 'pi-registry fields');
    return {protocol:c.protocol, ref:exact(c.ref, 'ref'), timeoutMs, maxTaskChars};
  }
  object(c, [...common, ...remote, c.protocol === 'system-one' ? 'response' : 'output'], 'remote classifier fields');
  const base = {timeoutMs, maxTaskChars, endpoint:endpoint(c.endpoint), model:text(c.model, 'model')};
  if (c.apiKeyEnv !== undefined && (typeof c.apiKeyEnv !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/u.test(c.apiKeyEnv))) invalid('apiKeyEnv');
  const credential = c.apiKeyEnv === undefined ? {} : {apiKeyEnv: c.apiKeyEnv};
  if (c.protocol === 'system-one' && (c.response === 'strict-pi' || c.response === 'choice-only')) {
    return {...base, ...credential, protocol:c.protocol, response:c.response};
  }
  if (c.protocol === 'openai-chat-json' && (c.output === 'json-object' || c.output === 'json-schema')) {
    return {...base, ...credential, protocol:c.protocol, output:c.output};
  }
  return invalid('protocol or response mode');
}

export function parseConfig(value: unknown): RouterConfig {
  const c = object(value, ['version','classifier','classes','aliases','onFailure','quota'], 'top-level fields');
  if (c.version !== 1) invalid('version');
  const policy = object(c.onFailure, ['interactive','unattended','maxUserRetries'], 'onFailure');
  if (policy.interactive !== 'ask' || policy.unattended !== 'block') invalid('onFailure');
  const maxUserRetries = integer(policy.maxUserRetries, 0, 3, 'maxUserRetries');
  if (c.quota !== undefined && object(c.quota, ['enabled'], 'quota').enabled !== false) invalid('quota');

  let aliases: Record<string, string> | undefined;
  if (c.aliases !== undefined) {
    if (!c.aliases || typeof c.aliases !== 'object' || Array.isArray(c.aliases)) invalid('aliases');
    aliases = Object.fromEntries(Object.entries(c.aliases).map(([k, v]) => [label(k, 'alias name'), exact(v, 'alias destination')]));
  }
  if (!Array.isArray(c.classes) || c.classes.length === 0) invalid('classes');
  const ids = new Set<string>();
  const classes = c.classes.map((v, index) => {
    const row = object(v, ['id','description','target','thinking'], 'class fields');
    const id = label(row.id, 'class id');
    if (ids.has(id)) invalid('duplicate class id');
    ids.add(id);
    const target = text(row.target, 'target');
    if (!aliases || !Object.hasOwn(aliases, target)) exact(target, 'target');
    const thinking = levels.find(level => level === row.thinking);
    if (!thinking) invalid(`classes[${index}].thinking (expected ${levels.join('|')})`);
    return {id, description:text(row.description, 'class description'), target, thinking};
  });
  return {version:1, classifier:classifier(c.classifier), classes, ...(aliases && {aliases}),
    onFailure:{interactive:'ask', unattended:'block', maxUserRetries}, ...(c.quota !== undefined && {quota:{enabled:false}})};
}

/** Pass Pi's getAgentDir() here; never probe cwd or fall back to project files. */
export function loadConfig(agentDir: string): RouterConfig {
  if (!isAbsolute(agentDir)) invalid('agent directory');
  let value: unknown;
  try { value = JSON.parse(readFileSync(join(agentDir, 'task-router.json'), 'utf8')); }
  catch { return invalid('missing or unreadable task-router.json, or invalid JSON'); }
  return parseConfig(value);
}
