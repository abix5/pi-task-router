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
test('newer evidence for overlapping serving accounts enters, holds and releases the shared provider mode',async t=>{
  const a=['acct-a',.9,base+4*DAY], b=['acct-b',.30,base+3*DAY];
  const route=router(t,parseConfig(example()),query=>({authIndex:query.get('session')==='first'?a[0]:b[0],accounts:[a,b]}));
  assert.equal((await route('first')).chosenRole,'primary');
  const over=await route('second');assert.deepEqual([over.chosenRole,over.selectionReason,over.budget.fresh],['substitute','weekly-budget',true]);
  a[1]=.57;const hold=await route('first');assert.deepEqual([hold.chosenRole,hold.selectionReason,hold.budget.fresh],['substitute','retained-provider-mode',true]);
  a[1]=.9;const released=await route('first');assert.deepEqual([released.chosenRole,released.budget.fresh],['primary',true]);
});

test('one key, explicit provider, two host namespaces: configured exact identity releases hold; bare remains unknown',async t=>{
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
    assert.deepEqual([next.chosenRole,next.budget.fresh],configured?['primary',true]:['substitute',false]);
    assert.deepEqual(sent,Array(2).fill(configured?'header:pi-id':'pi-id'));assert.doesNotMatch(JSON.stringify(next),/pi-id|private-account/);
  }
});
test('session prefix maps reject malformed prefixes and unmapped registry providers',()=>{
  for(const prefixes of [[],null,{openai:'codex'},{openai:'bad query:'},{other:'codex:'}]){
    const p=example();p.quota.source.sessionPrefixes=prefixes;assert.throws(()=>parseConfig(p),/quota.source/);
  }
});

test('six alternating bound previews of one cached document cannot flip provider mode, in either arrival order',async t=>{
  const accounts=[['under',.9,base+4*DAY],['over',.30,base+3*DAY]];
  for(const [first,other,role] of [['under','over','primary'],['over','under','substitute']]){
    let updatedAt=base;
    const route=router(t,parseConfig(example()),query=>({authIndex:query.get('session'),accounts,updatedAt}));
    const roles=[];for(const session of [first,other,first,other,first,other])roles.push((await route(session)).chosenRole);
    assert.deepEqual(roles,Array(6).fill(role));
    updatedAt+=700;assert.equal((await route(other)).chosenRole,role==='primary'?'substitute':'primary');
  }
});
test('a newer non-transition consumes its snapshot too; equal or intermediate older observations cannot undo it',async t=>{
  const accounts=[['a',.30,base+4*DAY],['b',.9,base+4*DAY]];let updatedAt=base;
  const route=router(t,parseConfig(example()),query=>({authIndex:query.get('session'),accounts,updatedAt}));
  assert.equal((await route('a')).chosenRole,'substitute');accounts[0][1]=.57;updatedAt+=200;
  assert.equal((await route('a')).chosenRole,'substitute');assert.equal((await route('b')).chosenRole,'substitute');
  updatedAt-=100;assert.equal((await route('b')).chosenRole,'substitute');
  updatedAt+=400;assert.equal((await route('b')).chosenRole,'primary');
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
