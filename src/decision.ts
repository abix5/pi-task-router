import type { ClassifierConfig, RouterConfig } from './config.ts';

// Only this projection crosses the classifier boundary. The adapter holds its
// own transport config; neither the registry nor worker targets go on the wire.
export type Classify = (
  input: { task: string; criteria: Record<string, string> }, signal: AbortSignal, deadlineMs: number,
) => Promise<unknown>;

const adapterReasons = ['auth', 'timeout', 'aborted', 'unavailable', 'invalid-result'] as const;
type AdapterReason = typeof adapterReasons[number];
type Reason = AdapterReason | 'ineligible-target' | 'config';
export class ClassifierFailure extends Error {
  readonly reason: AdapterReason;
  constructor(reason: ClassifierFailure['reason']) { super(reason); this.reason = reason; }
}

type Model = { provider: string; id: string; api: string; type?: string };
// Structural subset of Pi's ModelRegistry; no provider request or key retrieval.
export interface ChatRegistry<M extends Model = Model> {
  find(provider: string, id: string): M | undefined;
  hasConfiguredAuth(model: M): boolean;
  getAvailable(): readonly M[];
}
type Selection = {ok: true; classId: string; target: string}
  | {ok: false; reason: Reason; classId?: string; target?: string};
export type Decision = Selection & {adapter: ClassifierConfig['protocol']; elapsedMs: number};

/** Reusable eligibility check on the same invocation's local policy snapshot. */
export function resolveTarget<M extends Model>(config: RouterConfig, label: unknown, registry: ChatRegistry<M>): Selection {
  const row = config.classes.find(c => c.id === label);
  if (!row) return {ok:false, reason:'invalid-result'}; // never echo the remote label
  const target = config.aliases && Object.hasOwn(config.aliases, row.target) ? config.aliases[row.target]! : row.target;
  const selected = {classId:row.id, target};
  const slash = target.indexOf('/');
  const provider = target.slice(0, slash), id = target.slice(slash + 1);
  try {
    const model = registry.find(provider, id);
    if (!model || model.provider !== provider || model.id !== id || (model.type ?? 'chat') !== 'chat' || model.api === 'pi-virtual') {
      return {ok:false, reason:'ineligible-target', ...selected};
    }
    if (!registry.hasConfiguredAuth(model)) return {ok:false, reason:'auth', ...selected};
    if (!registry.getAvailable().some(m => m.provider === provider && m.id === id)) {
      return {ok:false, reason:'ineligible-target', ...selected};
    }
    return {ok:true, ...selected};
  } catch { return {ok:false, reason:'unavailable', ...selected}; }
}

export async function decide<M extends Model>(config: RouterConfig, task: string, classify: Classify,
  registry: ChatRegistry<M>, signal: AbortSignal): Promise<Decision> {
  const start = performance.now();
  const {protocol:adapter, timeoutMs, maxTaskChars} = config.classifier;
  const deadlineMs = Date.now() + timeoutMs;
  const finish = (s: Selection): Decision => ({...s, adapter, elapsedMs:Math.round(performance.now() - start)});
  if (signal.aborted) return finish({ok:false, reason:'aborted'});
  const criteria = Object.fromEntries(config.classes.map(c => [c.id, c.description]));
  try {
    const label = await classify({task:task.slice(0, maxTaskChars), criteria}, signal, deadlineMs);
    if (signal.aborted) return finish({ok:false, reason:'aborted'});
    if (Date.now() >= deadlineMs) return finish({ok:false, reason:'timeout'});
    return finish(resolveTarget(config, label, registry));
  } catch (error) {
    const reason = error instanceof ClassifierFailure && adapterReasons.includes(error.reason) ? error.reason : 'unavailable';
    return finish({ok:false, reason:signal.aborted ? 'aborted' : reason});
  }
}
