import {test} from 'node:test';
import assert from 'node:assert/strict';
import {weeklyBudget} from '../src/weekly-budget.ts';
const day=86400000,start=Date.UTC(2026,0,1),now=start+3*day,reset=start+7*day;
const sample=(r,t=now,end=reset)=>({remainingFraction:r,observedAt:t,expiresAt:t+100,resetTime:end});
const policy={dailyBudgetPercent:14,hysteresisPoints:3};
const prev=(mode)=>({mode,resetTime:reset,observedAt:now-1,used:50,allowed:40});
for(const mode of ['primary','substitute'])test(`strict edges starting ${mode}`,()=>{
 for(const [remaining,expected] of [[.55,mode],[.61,mode],[.549999999,'substitute'],[.610000001,'primary'],[.59,mode]])assert.equal(weeklyBudget(sample(remaining),prev(mode),now,policy).mode,expected);
});
test('fractional UTC duration; default policy; carry mode across the band',()=>{
 const t=now+day/2, first=weeklyBudget(sample(.3,t),null,t);assert.equal(first.record.allowed,50);assert.equal(first.mode,'substitute');assert.equal(first.reason,'weekly-budget');
 const hold=weeklyBudget(sample(.49,t+1),first.record,t+1);assert.equal(hold.mode,'substitute');assert.equal(hold.reason,'retained-provider-mode');assert.equal(hold.record.observedAt,t+1);assert.equal(hold.fresh,true);
 assert.equal(weeklyBudget(sample(.6,t+2),hold.record,t+2).mode,'primary');
});
test('confirmed new week starts primary and is evaluated; passing reset alone is unknown',()=>{
 const old=prev('substitute'),t=reset+day;for(const [r,m] of [[.86,'primary'],[.7,'substitute']]){const next=weeklyBudget(sample(r,t,reset+7*day),old,t);assert.equal(next.mode,m);assert.equal(next.record.resetTime,reset+7*day)}
 assert.equal(weeklyBudget(sample(.99),old,t).record,old);
});
test('unknown, stale, malformed, old generation or pre-window sample retains mode (no history: primary, no record)',()=>{
 for(const bad of [null,{...sample(.8),resetTime:null},{...sample(.8),remainingFraction:NaN},{...sample(.8),expiresAt:now},{...sample(.8),observedAt:now+5},sample(.8,start-1),sample(.8,now,reset+7*day)])for(const old of [null,prev('substitute')]){const out=weeklyBudget(bad,old,now);assert.equal(out.record,old);assert.equal(out.fresh,false);assert.equal(out.mode,old?.mode??'primary')}
 const old=prev('substitute');assert.equal(weeklyBudget({...sample(.8),observedAt:now-2},old,now).record,old);
});
