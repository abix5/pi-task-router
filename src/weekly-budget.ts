import type {Weekly} from './quota-source.ts';

const DAY=86_400_000;
export type Mode='primary'|'substitute';
type Reason='primary'|'weekly-budget'|'retained-provider-mode';
type Evidence={resetTime:number;observedAt:number;used:number;allowed:number};
export type ModeRecord=Evidence & {mode:Mode;reason:Reason;expiresAt:number};
export type Budget={mode:Mode;reason:Reason;fresh:boolean;record:ModeRecord|null;evidence:Evidence|null;basis?:'serving-account'|'conservative'};
export type BudgetPolicy={dailyBudgetPercent:number;hysteresisPoints:number};
export function savedBudget(record:ModeRecord|null,fresh:boolean):Budget {
  const mode=record?.mode??'primary';
  if(record && fresh){const {used,allowed,observedAt,resetTime}=record;return {mode,reason:record.reason,fresh,record,evidence:{used,allowed,observedAt,resetTime}};}
  return {mode,reason:mode==='substitute'?'retained-provider-mode':'primary',fresh:false,record,evidence:null};
}
// Pure transition for ONE account. Another account's reset or watermark is never an input.
export function weeklyBudget(w:Weekly|null, previous:ModeRecord|null, now:number,
  policy:BudgetPolicy={dailyBudgetPercent:100/7,hysteresisPoints:3}):Budget {
  if(!w || !Object.values(w).every(Number.isFinite) || !(w.remainingFraction>=0 && w.remainingFraction<=1 &&
    w.resetTime-7*DAY<=w.observedAt && w.observedAt<=now && now<w.expiresAt && now<w.resetTime) ||
    (previous && w.observedAt<previous.observedAt))return savedBudget(previous,false);
  if(previous && w.observedAt===previous.observedAt)return savedBudget(previous,now<previous.expiresAt && now<previous.resetTime);
  const start=w.resetTime-7*DAY, newWindow=!previous || start>=previous.resetTime;
  const allowed=policy.dailyBudgetPercent*((now-start)/DAY), used=100*(1-w.remainingFraction);
  // Compare in source units: subtracting e.g. 0.55 from 1 first can move
  // an exact decimal edge by one floating point step.
  const over=w.remainingFraction<(100-(allowed+policy.hysteresisPoints))/100;
  const under=w.remainingFraction>(100-(allowed-policy.hysteresisPoints))/100;
  const mode=over?'substitute':under||newWindow?'primary':previous.mode;
  return savedBudget({mode,reason:mode==='primary'?'primary':over?'weekly-budget':'retained-provider-mode',
    resetTime:w.resetTime,observedAt:w.observedAt,expiresAt:w.expiresAt,used,allowed},true);
}
