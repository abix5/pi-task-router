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
  return async(session,at=now+100)=>{
    now=at;
    const source=q=>bridgeSource(q,{env:{PI_PROXY_KEY:'ordinary'},now:()=>now,fetch:async(url,init)=>{
      const {authIndex,accounts,updatedAt=now}=serve(url.searchParams,init.headers.Authorization);
      return Response.json({schemaVersion:1,cache:{stale:false,updatedAt:iso(updatedAt),ttlMs:1000},
        session:authIndex?{status:'bound',authIndex}:{status:'unbound'},accounts:accounts.map(([id,left,end])=>({provider:'codex',supported:true,authIndex:id,
          groups:[{id:'secondary-window',label:'7d Window',remainingFraction:left,resetTime:iso(end)}]}))},{headers:{'X-Pi-Contract':'2'}});
    }});
    const r=await decide(policy,'review',async()=>({classId:'review',effort:'high',evidence:{kind:'choice-only'},effortEvidence:{kind:'choice-only'}}),
      fakeRegistry(models),new AbortController().signal,budgetReader(async()=>dir,session,source,()=>now));
    assert.ok(r.ok);return r;
  };
}
test('A resets one second into its new week despite a newer in-band B observation with a later reset',async t=>{
  const end=base+4*DAY, a=['a',.30,end],b=['b',.29,end+2*DAY];let accounts=[a];
  const route=router(t,parseConfig(example()),q=>({authIndex:q.get('session'),accounts}));
  assert.equal((await route('a',base)).chosenRole,'substitute');
  accounts=[b];const inBand=await route('b',end-1000);
  a[1]=1;a[2]+=7*DAY;accounts=[a,b];const reset=await route('a',end+1000);
  assert.equal(reset.chosenRole,'primary','A reset must release immediately');assert.equal(inBand.chosenRole,'primary','B never inherited A’s hold');
});

test('one key, explicit provider, two host namespaces: configured exact identity releases hold; ambiguous bare uses fresh conservative fallback',async t=>{
  // Registry provider=openai and bridge provider=codex, but this deployment uses host prefix header:.
  for(const configured of [false,true]){
    const policy=example();
    if(configured)policy.quota.source.sessionPrefixes={openai:'header:'};
    const owned=new Set(['header:pi-id']),sent=[];
    const route=router(t,parseConfig(policy),(query,key)=>{
      assert.equal(query.get('provider'),'codex');assert.equal(query.get('model'),'gpt-6.2-sol');assert.equal(key,'Bearer ordinary');
      const id=query.get('session');sent.push(id);
      const bound=id.includes(':')?owned.has(id):[...owned].filter(k=>k.endsWith(':'+id)).length===1;
      return {authIndex:bound?'private-account':null,accounts:[['private-account',owned.size===1?.3:.9,base+4*DAY]]};
    });
    assert.equal((await route('pi-id')).chosenRole,'substitute');owned.add('claude:pi-id');const next=await route('pi-id');
    assert.deepEqual([next.chosenRole,next.budget.fresh],['primary',true]);
    assert.deepEqual(sent,Array(2).fill(configured?'header:pi-id':'pi-id'));assert.doesNotMatch(JSON.stringify(next),/pi-id|private-account/);
  }
});
test('session prefix maps reject malformed prefixes and unmapped registry providers',()=>{
  for(const prefixes of [[],null,{openai:'codex'},{openai:'bad query:'},{other:'codex:'}]){
    const p=example();p.quota.source.sessionPrefixes=prefixes;assert.throws(()=>parseConfig(p),/quota.source/);
  }
});

test('same snapshot: bound account controls each route, independent of order; unbound picks conservative fresh mode',async t=>{
  const accounts=[['under',.9,base+4*DAY],['over',.30,base+3*DAY]];
  for(const order of [['under','over'],['over','under']]){
    const route=router(t,parseConfig(example()),q=>({authIndex:q.get('session')==='unknown'?null:q.get('session'),accounts,updatedAt:base}));
    const roles={under:'primary',over:'substitute',unknown:'substitute'};
    for(const id of [...order,...order,...order,'unknown'])assert.equal((await route(id)).chosenRole,roles[id],id);
    assert.equal((await route('unknown',base+2000)).chosenRole,'primary','expired record cannot authorize unknown binding');
    assert.equal((await route('over',base+2200)).chosenRole,'substitute','known account keeps its own last mode on stale readings');
  }
});
test('newer in-band B snapshot does not discard an intermediate but strictly newer A snapshot',async t=>{
  let accounts=[['a',.30,base+4*DAY]],updatedAt=base;
  const route=router(t,parseConfig(example()),q=>({authIndex:q.get('session'),accounts,updatedAt}));
  assert.equal((await route('a')).chosenRole,'substitute');accounts=[['b',.57,base+4*DAY]];updatedAt+=200;
  assert.equal((await route('b')).chosenRole,'primary');accounts=[['a',.9,base+4*DAY]];updatedAt-=100;
  assert.equal((await route('a')).chosenRole,'primary');accounts[0][1]=.30;updatedAt-=100;
  assert.equal((await route('a')).chosenRole,'primary','older A sample cannot undo the release');
});
test('shipped single-namespace policy resolves a unique host binding without a guessed prefix',async t=>{
  const queries=[];
  const route=router(t,parseConfig(example()),query=>{
    const id=query.get('session');queries.push(id);
    // Same client, one matching header: identity. codex: is not an alias for it.
    return {authIndex:id==='pi-id'||id==='header:pi-id'?'bound-account':null,accounts:[['bound-account',.3,base+4*DAY]]};
  });
  const r=await route('pi-id');assert.equal(r.chosenRole,'substitute');assert.deepEqual(queries,['pi-id']);
});

test('unbound fallback considers fresh saved accounts, never leaks identity, and expires at the weekly reset even before TTL',async t=>{
  // Use a low daily budget so A is over budget one instant before reset.
  const p=example();p.quota.dailyBudgetPercent=8;
  let accounts=[['private-a',.1,base+400]],updatedAt=base;
  const route=router(t,parseConfig(p),q=>({authIndex:q.get('session')==='unknown'?null:q.get('session'),accounts,updatedAt}));
  const known=await route('private-a',base+100);assert.equal(known.budget.basis,'serving-account');
  accounts=[['private-b',.99,base+4*DAY]];updatedAt+=200;
  const unknown=await route('unknown',base+200);assert.deepEqual([unknown.chosenRole,unknown.budget.basis],['substitute','conservative']);
  assert.doesNotMatch(JSON.stringify(unknown),/private-[ab]|[a-f0-9]{64}/);
  assert.equal((await route('unknown',base+400)).chosenRole,'primary');
});
