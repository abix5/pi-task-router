import type { ClassifierConfig, RouterConfig } from './config.ts';

// Only this projection crosses the classifier boundary. The adapter holds its
// own transport config; neither the registry nor worker targets go on the wire.
export type Evidence = {kind:'choice-only'} | {kind:'probabilities'; byClass:Record<string,number>};
export type Classification = {classId:string; evidence:Evidence};
export type Classify = (
  input: { task: string; criteria: Record<string, string> }, signal: AbortSignal, deadlineMs: number,
) => Promise<Classification>;

const adapterReasons = ['auth', 'timeout', 'aborted', 'unavailable', 'invalid-result'] as const;
type AdapterReason = typeof adapterReasons[number];
type Reason = AdapterReason | 'ineligible-target' | 'config';
export class ClassifierFailure extends Error {
  readonly reason: AdapterReason;
  constructor(reason: ClassifierFailure['reason']) { super(reason); this.reason = reason; }
}

/** Stop waiting even for non-cooperative transports/dialogs. Never act in the late continuation. */
export async function whileLive<T>(signal: AbortSignal, work: () => Promise<T>, deadline?: number): Promise<T> {
  signal.throwIfAborted();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort!: () => void;
  const stopped = new Promise<never>((_, reject) => {
    abort = () => reject(new ClassifierFailure('aborted'));
    signal.addEventListener('abort', abort, {once:true});
    if (deadline !== undefined) timer = setTimeout(() => reject(new ClassifierFailure('timeout')), Math.max(0, deadline - Date.now()));
  });
  try { return await Promise.race([stopped, new Promise<T>(resolve => resolve(work()))]); }
  finally { clearTimeout(timer); signal.removeEventListener('abort', abort); }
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
export type Decision = Selection & {evidence?:Evidence; adapter: ClassifierConfig['protocol']; elapsedMs: number};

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
    const answer = await whileLive(signal, () => classify({task:task.slice(0, maxTaskChars), criteria}, signal, deadlineMs), deadlineMs);
    if (signal.aborted) return finish({ok:false, reason:'aborted'});
    if (Date.now() >= deadlineMs) return finish({ok:false, reason:'timeout'});
    const selected = resolveTarget(config, answer.classId, registry);
    return {...finish(selected), ...(selected.classId && {evidence:answer.evidence})};
  } catch (error) {
    const reason = error instanceof ClassifierFailure && adapterReasons.includes(error.reason) ? error.reason : 'unavailable';
    return finish({ok:false, reason:signal.aborted ? 'aborted' : Date.now() >= deadlineMs ? 'timeout' : reason});
  }
}
