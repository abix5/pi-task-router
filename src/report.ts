import { blocked, type Outcome } from './route.ts';

export const reportEntry = 'pi-task-router:report';
export type AdvisoryMode = 'advice'|'preview';
export type Report = Outcome & {mode:AdvisoryMode; status:'recommended'|'unavailable'|'failed'};
export function advisoryReport(mode:AdvisoryMode, result:Outcome):Report {
  return {...result,mode,status:!result.ok ? 'failed' : result.target ? 'recommended' : 'unavailable'};
}
export function headline(r:Report) {
  const label=r.mode==='advice'?'Advice':'Preview';
  if (!r.ok) return `${label}: ${blocked(r)}`;
  return `${label}: ${r.classId} → ${r.target ? `${r.target.model} · ${r.target.thinking}` : `unavailable (${r.unavailableReason})`}`;
}
