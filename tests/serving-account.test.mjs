import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fakeRegistry} from '../fixtures/offline.ts';
import {parseConfig} from '../src/config.ts';
import {decide} from '../src/decision.ts';
import {budgetReader} from '../src/budget-reader.ts';
import {bridgeSource} from '../src/quota-source.ts';

const DAY=86400000, base=Date.UTC(2026,1,4), iso=t=>new Date(t).toISOString();
const example=()=>JSON.parse(readFileSync(new URL('../examples/task-router.json',import.meta.url)));
// Exercise the transport, persisted budget and final role together. Only the bridge and classifier are faked.
function router(t,policy,serve){
  const dir=mkdtempSync(join(tmpdir(),'serving-budget-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const models=[['openai','gpt-6.2-sol'],['anthropic','claude-opus-5-5']].map(([provider,id])=>({provider,id,api:'chat',authenticated:true,levels:['high']}));
  let now=base;
  return async(session)=>{
    now+=100;
    const source=q=>bridgeSource(q,{env:{PI_PROXY_KEY:'ordinary'},now:()=>now,fetch:async(url,init)=>{
      const {authIndex,accounts}=serve(url.searchParams,init.headers.Authorization);
      return Response.json({schemaVersion:1,cache:{stale:false,updatedAt:iso(now),ttlMs:1000},
        session:authIndex?{status:'bound',authIndex}:{status:'unbound'},accounts:accounts.map(([id,left,end])=>({provider:'codex',supported:true,authIndex:id,
          groups:[{id:'secondary-window',label:'7d Window',remainingFraction:left,resetTime:iso(end)}]}))},{headers:{'X-Pi-Contract':'2'}});
    }});
    const r=await decide(policy,'review',async()=>({classId:'review',effort:'high',evidence:{kind:'choice-only'},effortEvidence:{kind:'choice-only'}}),
      fakeRegistry(models),new AbortController().signal,budgetReader(async()=>dir,session,source,()=>now));
    assert.ok(r.ok);return r;
  };
}
test('newer evidence for overlapping serving accounts enters, holds and releases the shared provider mode',async t=>{
  const a=['acct-a',.9,base+4*DAY], b=['acct-b',.30,base+3*DAY];
  const route=router(t,parseConfig(example()),query=>({authIndex:query.get('session')==='first'?a[0]:b[0],accounts:[a,b]}));
  assert.equal((await route('first')).chosenRole,'primary');
  const over=await route('second');assert.deepEqual([over.chosenRole,over.selectionReason,over.budget.fresh],['substitute','weekly-budget',true]);
  a[1]=.57;const hold=await route('first');assert.deepEqual([hold.chosenRole,hold.selectionReason,hold.budget.fresh],['substitute','retained-provider-mode',true]);
  a[1]=.9;const released=await route('first');assert.deepEqual([released.chosenRole,released.budget.fresh],['primary',true]);
});
