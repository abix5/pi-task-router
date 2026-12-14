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
test('a resolved but unmapped provider fails quota-state without a quota read',async ctx=>{
  const h=setup(ctx,{resolve:()=>({provider:'proxy',id:'gemma-4-31b-it'})});const r=await h.run();
  assert.equal(r.ok,false);assert.equal(r.reason,'quota-state');assert.deepEqual(h.reads,[]);
});
test('event-bus resolver: first response is authoritative; malformed references are rejected',()=>{
  const bus=new EventEmitter();const resolve=busResolver(()=>bus);
  assert.equal(resolve('latest/opus'),null);
  bus.on(RESOLVE_ALIAS_CHANNEL,({alias,respond})=>{respond(targets[alias]??null);respond({provider:'evil',id:'x'});});
  assert.deepEqual(resolve('latest/opus'),targets['latest/opus']);assert.equal(resolve('latest/none'),null);
  for(const bad of [{provider:'a/b',id:'x'},{provider:'anthropic',id:''},{provider:'anthropic',id:'  '},{provider:'anthropic',id:'x/'},{provider:'anthropic',id:'a b'},{provider:'',id:'x'},{provider:'anthropic',id:'bad?model'},{provider:'anthropic',id:'bad,model'},'x',null]){
    const e=new EventEmitter();e.on(RESOLVE_ALIAS_CHANNEL,({respond})=>respond(bad));assert.equal(busResolver(()=>e)('latest/opus'),null,JSON.stringify(bad));
  }
  const nested=new EventEmitter();nested.on(RESOLVE_ALIAS_CHANNEL,({respond})=>respond({provider:'openrouter',id:'vendor/model-1'}));
  assert.deepEqual(busResolver(()=>nested)('latest/x'),{provider:'openrouter',id:'vendor/model-1'});
  const under=new EventEmitter();under.on(RESOLVE_ALIAS_CHANNEL,({respond})=>respond({provider:'_proxy',id:'vendor/model'}));
  assert.deepEqual(busResolver(()=>under)('latest/x'),{provider:'_proxy',id:'vendor/model'});
  assert.equal(busResolver(()=>undefined)('latest/opus'),null);
});
test('two hosts in one process each resolve on their own Pi bus',async ()=>{
  const {realpathSync,existsSync}=await import('node:fs');const {delimiter,dirname}=await import('node:path');const {pathToFileURL}=await import('node:url');
  // The host Pi's own event bus (same peer the acceptance harness uses).
  const cli=process.env.PI_TEST_CLI || process.env.PATH.split(delimiter).map(d=>join(d,'pi')).find(existsSync);
  const {createEventBus}=await import(pathToFileURL(join(dirname(realpathSync(cli)),'../core/event-bus.js')).href);
  const a=createEventBus(),b=createEventBus();
  a.on(RESOLVE_ALIAS_CHANNEL,({respond})=>respond({provider:'anthropic',id:'claude-opus-5-5'}));
  b.on(RESOLVE_ALIAS_CHANNEL,({respond})=>respond({provider:'openai',id:'gpt-6.2-sol'}));
  const ra=busResolver(()=>a),rb=busResolver(()=>b);
  assert.deepEqual(ra('latest/opus'),{provider:'anthropic',id:'claude-opus-5-5'});assert.deepEqual(rb('latest/opus'),{provider:'openai',id:'gpt-6.2-sol'});
  assert.deepEqual(ra('latest/opus'),{provider:'anthropic',id:'claude-opus-5-5'});
});
