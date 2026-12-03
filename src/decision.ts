import type { ClassifierConfig, RouterConfig, ThinkingLevel } from './config.ts';

import type {ReadBudget} from './budget-reader.ts';
import type {Budget} from './weekly-budget.ts';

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
type Selection={effective:ThinkingLevel|null;clamp:{requested:ThinkingLevel;effective:ThinkingLevel}|null;primary:string; substitute:string; chosenRole:'primary'|'substitute'|null;
  selectionReason:'primary'|'primary-unavailable'|'weekly-budget'|'retained-provider-mode'|'ineligible';
  primaryUnavailableReason?:Ineligibility; budget?:{basis?:Budget['basis'];fresh:boolean; evidence:Budget['evidence']}};
type Verdict = ({ok:true; why:string; candidates:Candidate[]; requested:ThinkingLevel; score:number|null} & Classification & Recommendation & Selection) |
  {ok:false; reason:AdapterReason|'quota-state'};
export type Decision = Verdict & {adapter:ClassifierConfig['protocol']; classifier:string; elapsedMs:number|null};

export function requestedEffort(scale:RouterConfig['effort'], choice:string, evidence:EffortEvidence) {
  const chosen=scale.levels.find(l=>l===choice);
  if(!chosen) throw new ClassifierFailure('invalid-result');
  if(evidence.kind==='choice-only') return {requested:chosen,score:null};
  const score=scale.levels.reduce((sum,l,i)=>sum+i*evidence.byLevel[l]!,0);
  return {score,requested:scale.levels[scale.thresholds.filter(cut=>score>=cut).length]!};
}
function nearest(levels:ThinkingLevel[], requested:ThinkingLevel, supported:readonly string[]) {
  const index=levels.indexOf(requested);
  if(index<0)return undefined;
  let best:ThinkingLevel|undefined, distance=Infinity;
  for(const [i,level] of levels.entries()) if(supported.includes(level) && Math.abs(i-index)<=distance){
    best=level;distance=Math.abs(i-index);
  }
  return best;
}

// Snapshot the invoking registry's available set once. Keep config order and
// class associations, including when multiple rows name the same model.
export function eligibleRows<M extends Model>(config:RouterConfig, registry:ChatRegistry<M>, requested:ThinkingLevel, role:'target'|'substitute'='target') {
  const candidates:Candidate[]=[], unavailable=new Map<string,Ineligibility>();
  let available:readonly M[];
  try { available=registry.getAvailable(); }
  catch { for(const row of config.classes) unavailable.set(row.id,'unavailable'); return {candidates,unavailable}; }
  for(const row of config.classes) {
    const target=config.aliases && Object.hasOwn(config.aliases,row[role]) ? config.aliases[row[role]]! : row[role];
    const slash=target.indexOf('/'), provider=target.slice(0,slash), id=target.slice(slash+1);
    try {
      const model=registry.find(provider,id);
      if (!model || model.provider!==provider || model.id!==id || (model.type ?? 'chat')!=='chat' || model.api==='pi-virtual') {
        unavailable.set(row.id,'ineligible-target');
      } else if (!registry.hasConfiguredAuth(model)) {
        unavailable.set(row.id,'auth');
      } else if (!available.some(m=>m.provider===provider && m.id===id)) {
        unavailable.set(row.id,'ineligible-target');
      } else {
        const thinking=nearest(config.effort.levels,requested,registry.supportedLevels(model));
        if(thinking) candidates.push({classId:row.id,model:target,thinking});
        else unavailable.set(row.id,'ineligible-target');
      }
    } catch { unavailable.set(row.id,'unavailable'); }
  }
  return {candidates,unavailable};
}

export async function decide<M extends Model>(config: RouterConfig, task: string, classify: Classify,
  registry: ChatRegistry<M>, signal: AbortSignal, readBudget?:ReadBudget): Promise<Decision> {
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
    const effort=requestedEffort(config.effort,answer.effort,answer.effortEvidence);
    const {candidates,unavailable}=eligibleRows(config,registry,effort.requested);
    const exact=(name:string)=>config.aliases && Object.hasOwn(config.aliases,name)?config.aliases[name]!:name;
    const primary=exact(row.target), substitute=exact(row.substitute);
    let winner=candidates.find(c=>c.classId===row.id), budget:Budget|undefined;
    const primaryUnavailableReason=unavailable.get(row.id);
    if(winner && config.quota && 'source' in config.quota){
      try {
        if(!readBudget)throw Error();
        const bounded=AbortSignal.any([signal,AbortSignal.timeout(Math.max(0,60_000-Math.ceil(performance.now()-start)))]);
        const q=config.quota;
        budget=await whileLive(bounded,()=>readBudget(q,primary,bounded));
      } catch {return {...metrics,ok:false,reason:signal.aborted?'aborted':performance.now()-start>=60_000?'timeout':'quota-state'};}
    }
    let reason:Selection['selectionReason']='primary', role:Selection['chosenRole']='primary', failure=primaryUnavailableReason;
    if(!winner || budget?.mode==='substitute'){
      reason=winner ? budget!.reason : 'primary-unavailable';role='substitute';
      const alt=eligibleRows({...config,classes:[row]},registry,effort.requested,'substitute');winner=alt.candidates[0];failure=alt.unavailable.get(row.id);
      if(winner && !candidates.some(c=>c.classId===row.id && c.model===winner!.model))candidates.push(winner);
    }
    const effective=winner?.thinking??null;
    const selection:Selection={primary,substitute,effective,clamp:effective && effective!==effort.requested?{requested:effort.requested,effective}:null,chosenRole:winner?role:null,selectionReason:winner?reason:'ineligible',
      ...(primaryUnavailableReason && {primaryUnavailableReason}),...(budget && {budget:{basis:budget.basis,fresh:budget.fresh,evidence:budget.evidence??budget.record}})};
    const recommendation:Recommendation=winner ? {selectedClassEligible:true,target:{model:winner.model,thinking:winner.thinking}} :
      {selectedClassEligible:false,target:null,unavailableReason:failure!};
    return {...metrics,...effort,...selection,ok:true,classId:row.id,evidence:answer.evidence,effort:answer.effort,effortEvidence:answer.effortEvidence,why:row.description,candidates,...recommendation};
  } catch (error) {
    const reason = error instanceof ClassifierFailure && adapterReasons.includes(error.reason) ? error.reason : 'unavailable';
    return {...identity,ok:false,elapsedMs:elapsed(),reason:signal.aborted ? 'aborted' : Date.now() >= deadlineMs ? 'timeout' : reason};
  }
}
