import type {ReadBudget} from './budget-reader.ts';
import { chatJson } from './adapters/chat-json.ts';
import { piRegistry, type ClassifierRegistry } from './adapters/pi-registry.ts';
import { systemOne } from './adapters/system-one.ts';
import { ConfigError, type RouterConfig } from './config.ts';
import { decide, whileLive, type Decision, type ChatRegistry } from './decision.ts';

export type Registry = ChatRegistry & ClassifierRegistry<unknown>;

function attempt(config: RouterConfig, task: string, registry: Registry, signal: AbortSignal, readBudget?:ReadBudget) {
  const c = config.classifier;
  const classify = c.protocol === 'pi-registry' ? piRegistry(c, registry)
    : c.protocol === 'system-one' ? systemOne(c) : chatJson(c);
  return decide(config, task, classify, registry, signal, readBudget);
}

type Ask = (message:string, options:string[], opts:{signal:AbortSignal;timeout:number}) => Promise<string | undefined>;
export type Outcome = Decision | {ok:false; reason:'config'|'aborted'; detail?:string};
export function blocked(result: Extract<Outcome,{ok:false}>) {
  const details = 'adapter' in result ? ` (${[result.adapter, result.elapsedMs!==null ? `${result.elapsedMs}ms` : null].filter(Boolean).join(', ')})` : result.detail ? ` (${result.detail})` : '';
  return `Route blocked: ${result.reason}${details}`;
}

/** One invocation owns its policy snapshot and retry budget. No dispatch authority here. */
export async function routeTask(readPolicy: () => Promise<RouterConfig>, task:string, registry:Registry,
  signal:AbortSignal, ask?:Ask, readBudget?:ReadBudget): Promise<Outcome> {
  const aborted = {ok:false,reason:'aborted'} as const;
  let config:RouterConfig | undefined;
  let detail:string|undefined;
  try { config = await whileLive(signal, readPolicy); } catch (error) { if (error instanceof ConfigError) detail=error.message; }
  let retries = config?.onFailure.maxUserRetries ?? 0;
  while (!signal.aborted) {
    const result:Outcome = config ? await attempt(config, task, registry, signal,readBudget) : {ok:false,reason:'config',detail};
    if (signal.aborted) return 'adapter' in result ? {...aborted,adapter:result.adapter,classifier:result.classifier,elapsedMs:result.elapsedMs} : aborted;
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
