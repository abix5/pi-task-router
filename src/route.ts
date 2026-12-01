import { chatJson } from './adapters/chat-json.ts';
import { piRegistry, type ClassifierRegistry } from './adapters/pi-registry.ts';
import { systemOne } from './adapters/system-one.ts';
import type { RouterConfig } from './config.ts';
import { decide, type ChatRegistry } from './decision.ts';

export type Registry = ChatRegistry & ClassifierRegistry<unknown>;

export function attempt(config: RouterConfig, task: string, registry: Registry, signal: AbortSignal) {
  const c = config.classifier;
  const classify = c.protocol === 'pi-registry' ? piRegistry(c, registry)
    : c.protocol === 'system-one' ? systemOne(c) : chatJson(c);
  return decide(config, task, classify, registry, signal);
}
