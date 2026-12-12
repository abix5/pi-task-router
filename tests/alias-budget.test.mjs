import {bridgeExample} from '../fixtures/bridge-example.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import {parseConfig} from '../src/config.ts';
import {decide} from '../src/decision.ts';
import {budgetReader,busResolver,RESOLVE_ALIAS_CHANNEL} from '../src/budget-reader.ts';
import {summary} from '../src/display.ts';
import {fakeRegistry} from '../fixtures/offline.ts';

// The owner's shape: rows name latest/* aliases registered by pi-cliproxyapi as provider `latest`.
const base=bridgeExample();
const day=86400000,t=Date.UTC(2026,1,4),obs=r=>({observedAt:t,expiresAt:t+1000,resetTime:t+4*day,remainingFraction:r});
const model=(provider,id,extra={})=>({provider,id,api:'chat',authenticated:true,levels:['high','xhigh'],...extra});
const aliases=[model('latest','opus'),model('latest','gpt-sol')];
const targets={'latest/opus':{provider:'anthropic',id:'claude-opus-5-5'},'latest/gpt-sol':{provider:'openai',id:'gpt-6.2-sol'}};
function setup(ctx,{resolve=ref=>targets[ref]??null,primary='latest/opus',substitute='latest/gpt-sol',quota=true}={}){
  const c=structuredClone(base);c.classes=[{id:'build',description:'Build',target:primary,substitute}];if(!quota)c.quota={enabled:false};
  const config=parseConfig(c);
  const dir=mkdtempSync(join(tmpdir(),'router-alias-'));ctx.after(()=>rmSync(dir,{recursive:true,force:true}));
  let w=null,resolves=0;const reads=[];
  const reader=budgetReader(async()=>dir,'s',()=>async route=>{reads.push(route);return w?{serving:'a'.repeat(64),accounts:{['a'.repeat(64)]:w}}:null;},()=>t,()=>{},ref=>{resolves++;return resolve(ref);});
  return {set(v){w=v},reads,resolves:()=>resolves,run:()=>decide(config,'task',async()=>({classId:'build',effort:'high',evidence:{kind:'choice-only'},effortEvidence:{kind:'choice-only'}}),fakeRegistry([...aliases,model('anthropic','claude-opus-5-5')]),new AbortController().signal,reader)};
}
test('over-budget alias primary is budgeted as its concrete provider and substitutes',async ctx=>{
  const h=setup(ctx);h.set(obs(.48));const r=await h.run();
  assert.ok(r.ok);assert.deepEqual(h.reads.map(x=>[x.provider,x.model]),[['anthropic','claude-opus-5-5']]);
  assert.equal(r.selectionReason,'weekly-budget');assert.equal(r.target.model,'latest/gpt-sol');
  assert.equal(r.primary,'latest/opus');assert.equal(r.resolvedPrimary,'anthropic/claude-opus-5-5');
  assert.match(summary({...r,mode:'auto',status:'applied'}),/anthropic over daily budget/);
});
test('within budget the alias itself is selected',async ctx=>{
  const h=setup(ctx);h.set(obs(.99));const r=await h.run();
  assert.ok(r.ok);assert.equal(r.target.model,'latest/opus');assert.equal(r.selectionReason,'primary');assert.equal(r.resolvedPrimary,'anthropic/claude-opus-5-5');
});
for(const [name,resolve] of [['null',()=>null],['throwing',()=>{throw Error('x')}]])test(`unresolved alias (${name}) fails quota-state instead of a silent primary`,async ctx=>{
  const h=setup(ctx,{resolve});const r=await h.run();assert.equal(r.ok,false);assert.equal(r.reason,'quota-state');assert.deepEqual(h.reads,[]);
});
test('concrete mapped primary is unchanged and has no resolvedPrimary',async ctx=>{
  const h=setup(ctx,{primary:'anthropic/claude-opus-5-5',resolve:()=>null});h.set(obs(.99));const r=await h.run();
  assert.ok(r.ok);assert.equal(r.target.model,'anthropic/claude-opus-5-5');assert.ok(!('resolvedPrimary' in r));
  assert.deepEqual(h.reads.map(x=>x.provider),['anthropic']);
});
test('no quota source: the resolver is never asked',async ctx=>{
  const h=setup(ctx,{quota:false});const r=await h.run();assert.ok(r.ok);assert.equal(r.target.model,'latest/opus');assert.equal(h.resolves(),0);
});
test('event-bus resolver: first valid synchronous answer, null without a listener or on junk',()=>{
  const bus=new EventEmitter();const resolve=busResolver(()=>bus);
  assert.equal(resolve('latest/opus'),null);
  bus.on(RESOLVE_ALIAS_CHANNEL,({alias,respond})=>{respond(targets[alias]??null);respond({provider:'evil',id:'x'});});
  assert.deepEqual(resolve('latest/opus'),targets['latest/opus']);assert.equal(resolve('latest/none'),null);
  const junk=new EventEmitter();junk.on(RESOLVE_ALIAS_CHANNEL,({respond})=>respond({provider:'a/b',id:''}));assert.equal(busResolver(()=>junk)('latest/opus'),null);
  assert.equal(busResolver(()=>undefined)('latest/opus'),null);
});
