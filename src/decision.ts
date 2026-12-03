import type { ClassifierConfig, RouterConfig, ThinkingLevel } from './config.ts';

// Only this projection crosses the classifier boundary. The adapter holds its
// own transport config; neither the registry nor worker targets go on the wire.
export type Evidence = {kind:'choice-only'} | {kind:'probabilities'; byClass:Record<string,number>};
export type EffortEvidence = {kind:'choice-only'} | {kind:'probabilities'; byLevel:Record<string,number>};
export type Classification = {classId:string; evidence:Evidence; effort:string; effortEvidence:EffortEvidence};
const effortDescriptions:Record<ThinkingLevel,string>={
  off:'No deliberation required', minimal:'Trivial task with an immediate check', low:'Straightforward independent steps',
  medium:'Clear task, known path, simple check', high:'Multi-step task with coupled parts',
  xhigh:'Much uncertainty, shared contracts or costly rollback', max:'Exceptional uncertainty or irreversible consequences',
};
export type Classify = (
  input: { task: string; criteria: Record<string, string>; effortCriteria:Record<string,string> }, signal: AbortSignal, deadlineMs: number,
) => Promise<Classification>;

const adapterReasons = ['auth', 'timeout', 'aborted', 'unavailable', 'invalid-result', 'incomplete-answer'] as const;
type AdapterReason = typeof adapterReasons[number];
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

export type Model = { provider: string; id: string; api: string; type?: string };
// Structural subset of Pi's ModelRegistry; no provider request or key retrieval.
export interface ChatRegistry<M extends Model = Model> {
  find(provider: string, id: string): M | undefined;
  hasConfiguredAuth(model: M): boolean;
  getAvailable(): readonly M[];
  supportedLevels(model:M): readonly string[];
}
type Pair = {model:string; thinking:ThinkingLevel};
export type Candidate = Pair & {classId:string};
type Ineligibility = 'auth'|'ineligible-target'|'unavailable';
type Recommendation = {selectedClassEligible:true; target:Pair} |
  {selectedClassEligible:false; target:null; unavailableReason:Ineligibility};
type Verdict = ({ok:true; why:string; candidates:Candidate[]} & Classification & Recommendation) |
  {ok:false; reason:AdapterReason};
export type Decision = Verdict & {adapter:ClassifierConfig['protocol']; classifier:string; elapsedMs:number|null};

// Snapshot the invoking registry's available set once. Keep config order and
// class associations, including when multiple rows name the same model.
export function eligibleRows<M extends Model>(config:RouterConfig, registry:ChatRegistry<M>, requested?:ThinkingLevel) {
  const candidates:Candidate[]=[], unavailable=new Map<string,Ineligibility>();
  let available:readonly M[];
  try { available=registry.getAvailable(); }
  catch { for(const row of config.classes) unavailable.set(row.id,'unavailable'); return {candidates,unavailable}; }
  for(const row of config.classes) {
    const target=config.aliases && Object.hasOwn(config.aliases,row.target) ? config.aliases[row.target]! : row.target;
    const slash=target.indexOf('/'), provider=target.slice(0,slash), id=target.slice(slash+1);
    try {
      const model=registry.find(provider,id);
      if (!model || model.provider!==provider || model.id!==id || (model.type ?? 'chat')!=='chat' || model.api==='pi-virtual') {
        unavailable.set(row.id,'ineligible-target');
      } else if (!registry.hasConfiguredAuth(model)) {
        unavailable.set(row.id,'auth');
      } else if (!available.some(m=>m.provider===provider && m.id===id) || !requested || !registry.supportedLevels(model).includes(requested)) {
        unavailable.set(row.id,'ineligible-target');
      } else candidates.push({classId:row.id,model:target,thinking:requested});
    } catch { unavailable.set(row.id,'unavailable'); }
  }
  return {candidates,unavailable};
}

export async function decide<M extends Model>(config: RouterConfig, task: string, classify: Classify,
  registry: ChatRegistry<M>, signal: AbortSignal): Promise<Decision> {
  const {protocol:adapter, timeoutMs, maxTaskChars} = config.classifier;
  const classifier= config.classifier.protocol==='pi-registry' ? config.classifier.ref : config.classifier.model;
  const identity={adapter,classifier};
  if (signal.aborted) return {...identity,ok:false,reason:'aborted',elapsedMs:null};
  const criteria = Object.fromEntries(config.classes.map(c => [c.id, c.description]));
  const effortCriteria=Object.fromEntries(config.effort.levels.map(level=>[level,effortDescriptions[level]]));
  const deadlineMs = Date.now() + timeoutMs, start=performance.now();
  const elapsed=()=>Math.round(performance.now()-start);
  try {
    const answer = await whileLive(signal, () => classify({task:task.slice(0, maxTaskChars), criteria, effortCriteria}, signal, deadlineMs), deadlineMs);
    const metrics={...identity,elapsedMs:elapsed()};
    if (signal.aborted) return {...metrics,ok:false,reason:'aborted'};
    if (Date.now() >= deadlineMs) return {...metrics,ok:false,reason:'timeout'};
    const row=config.classes.find(c=>c.id===answer.classId);
    if (!row) return {...metrics,ok:false,reason:'invalid-result'};
    const {candidates,unavailable}=eligibleRows(config,registry);
    const winner=candidates.find(c=>c.classId===row.id);
    const recommendation:Recommendation=winner ? {selectedClassEligible:true,target:{model:winner.model,thinking:winner.thinking}} :
      {selectedClassEligible:false,target:null,unavailableReason:unavailable.get(row.id)!};
    return {...metrics,ok:true,classId:row.id,evidence:answer.evidence,effort:answer.effort,effortEvidence:answer.effortEvidence,why:row.description,candidates,...recommendation};
  } catch (error) {
    const reason = error instanceof ClassifierFailure && adapterReasons.includes(error.reason) ? error.reason : 'unavailable';
    return {...identity,ok:false,elapsedMs:elapsed(),reason:signal.aborted ? 'aborted' : Date.now() >= deadlineMs ? 'timeout' : reason};
  }
}
