import type {ThinkingLevel} from './config.ts';
import type {Candidate} from './decision.ts';
import type { Outcome } from './route.ts';

export const reportEntry = 'pi-task-router:report';
export type AdvisoryMode = 'advice'|'preview';
export type Report = Outcome & {mode:AdvisoryMode|'auto'; ignoredThinking?:ThinkingLevel; failure?:string;choices?:Candidate[];picked?:Candidate;dispatched?:{model:string;thinking:ThinkingLevel};status:'picked'|'applied'|'recommended'|'unavailable'|'failed'};
export function advisoryReport(mode:AdvisoryMode, result:Outcome):Report {
  return {...result,mode,status:!result.ok ? 'failed' : result.target ? 'recommended' : 'unavailable'};
}
