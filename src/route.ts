import { chatJson } from './adapters/chat-json.ts';
import { piRegistry, type ClassifierRegistry } from './adapters/pi-registry.ts';
import { systemOne } from './adapters/system-one.ts';
import type { RouterConfig } from './config.ts';
import { decide, whileLive, type Decision, type ChatRegistry } from './decision.ts';

export type Registry = ChatRegistry & ClassifierRegistry<unknown>;

function attempt(config: RouterConfig, task: string, registry: Registry, signal: AbortSignal) {
  const c = config.classifier;
  const classify = c.protocol === 'pi-registry' ? piRegistry(c, registry)
    : c.protocol === 'system-one' ? systemOne(c) : chatJson(c);
  return decide(config, task, classify, registry, signal);
}

type Ask = (message:string, options:string[], opts:{signal:AbortSignal;timeout:number}) => Promise<string | undefined>;
export type Outcome = Decision | {ok:false; reason:'config'|'aborted'};
export function blocked(result: Extract<Outcome,{ok:false}>) {
  const details = 'adapter' in result ? ` (${[result.adapter, `${result.elapsedMs}ms`, result.classId, result.target].filter(Boolean).join(', ')})` : '';
  return `Route blocked: ${result.reason}${details}`;
}

/** One invocation owns its policy snapshot and retry budget. No dispatch authority here. */
export async function routeTask(readPolicy: () => Promise<RouterConfig>, task:string, registry:Registry,
  signal:AbortSignal, ask?:Ask,
  handoff?: (config:RouterConfig, decision:Extract<Decision,{ok:true}>) => Outcome): Promise<Outcome> {
  const aborted = {ok:false,reason:'aborted'} as const;
  let config:RouterConfig | undefined;
  try { config = await whileLive(signal, readPolicy); } catch { /* No trusted retry budget. */ }
  let retries = config?.onFailure.maxUserRetries ?? 0;
  while (!signal.aborted) {
    let result:Outcome = config ? await attempt(config, task, registry, signal) : {ok:false,reason:'config'};
    if (signal.aborted) return aborted;
    // A launch may lose eligibility between class resolution and handoff. Its
    // synchronous commit participates in this same request's manual retry budget.
    if (config && result.ok && handoff) result = handoff(config, result);
    if (result.ok || result.reason === 'aborted' || !ask) return result;
    const options = retries > 0 ? ['Retry','Cancel'] : ['Cancel'];
    const timeout = 60_000;
    const deadline = Date.now() + timeout;
    const choice = await whileLive(signal, () => ask(blocked(result), options, {signal,timeout}), deadline).catch(() => undefined);
    if (Date.now() >= deadline && !signal.aborted) return result;
    if (signal.aborted) return aborted;
    if (choice !== 'Retry' || retries === 0) return result;
    retries--;
  }
  return aborted;
}
