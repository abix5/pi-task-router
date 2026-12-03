import type {Weekly} from './quota-source.ts';

const DAY=86_400_000;
export type Mode='primary'|'substitute';
export type ModeRecord={mode:Mode;resetTime:number;observedAt:number;used:number;allowed:number};
export type Budget={mode:Mode; reason:'primary'|'weekly-budget'|'retained-provider-mode';
  fresh:boolean; record:ModeRecord|null; evidence:Omit<ModeRecord,'mode'>|null};
export type BudgetPolicy={dailyBudgetPercent:number;hysteresisPoints:number};
export function weeklyBudget(w:Weekly|null, previous:ModeRecord|null, now:number,
  policy:BudgetPolicy={dailyBudgetPercent:100/7,hysteresisPoints:3}):Budget {
  const mode=previous?.mode??'primary';
  const unknown:Budget={mode,reason:mode==='substitute'?'retained-provider-mode':'primary',fresh:false,record:previous,evidence:null};
  if(!w || !Object.values(w).every(Number.isFinite) || !(w.remainingFraction>=0 && w.remainingFraction<=1 &&
    w.resetTime-7*DAY<=w.observedAt && w.observedAt<=now && now<w.expiresAt && now<w.resetTime))return unknown;
  if(previous && w.observedAt<previous.observedAt)return unknown;
  // Another serving account may have a different reset in the same week.
  // Evaluate its usage, but only a non-overlapping week releases the prior hold.
  const start=w.resetTime-7*DAY, newWindow=!previous || start>=previous.resetTime;
  const allowed=policy.dailyBudgetPercent*((now-start)/DAY), used=100*(1-w.remainingFraction);
  const evidence={observedAt:w.observedAt,resetTime:w.resetTime,used,allowed};
  // observedAt is the bridge cache generation, shared by every account and
  // session. Under the provider lock only the first attributable read of a
  // generation is authoritative. Never re-evaluate the mode on a replay.
  if(previous && w.observedAt===previous.observedAt)return {...unknown,fresh:true,evidence};
  // Compare in the source's remaining-fraction units: subtracting e.g. 0.55
  // from 1 first can move an exact decimal edge by one floating point step.
  const over=w.remainingFraction<(100-(allowed+policy.hysteresisPoints))/100;
  const under=w.remainingFraction>(100-(allowed-policy.hysteresisPoints))/100;
  const next=over?'substitute':under||newWindow?'primary':mode;
  // Advance the watermark even for a hold: otherwise another account can
  // reverse it with this generation, or with an intervening older one.
  const record={mode:next,...evidence};
  return {mode:next,reason:next==='primary'?'primary':over?'weekly-budget':'retained-provider-mode',fresh:true,record,evidence};
}
