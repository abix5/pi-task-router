import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeRegistry, type FakeModel } from '../fixtures/offline.ts';
import { parseConfig } from '../src/config.ts';
import { autoResolver } from '../src/apply.ts';
import type { ResolveAlias } from '../src/budget-reader.ts';
import type { Report } from '../src/report.ts';
import { summary } from '../src/display.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bridgeExample } from '../fixtures/bridge-example.ts';

// Auto hands a pi-cliproxyapi alias off as its concrete model: an alias has no
// transport, and a follow-up switch would not pass the selection lock.
const policy = parseConfig({version:2,effort:{levels:['medium','high']}, classifier:{protocol:'pi-registry',ref:'example/decider',timeoutMs:1000,maxTaskChars:40},
  classes:[{id:'build',description:'build',target:'latest/opus',substitute:'latest/gpt-sol'}],onFailure:{interactive:'ask',unattended:'block',maxUserRetries:0}});
const model=(provider:string,id:string,extra:Partial<FakeModel>={}):FakeModel=>({provider,id,api:'chat',authenticated:true,levels:['medium','high'],...extra});

async function run(resolveAlias:ResolveAlias|undefined, extra:FakeModel[]=[model('anthropic','claude-opus-5-5')], opts:{config?:typeof policy;dir?:string;scope?:{provider:string;id:string}[];onCommit?:(r:ReturnType<typeof fakeRegistry>)=>void}={}) {
  const registry=fakeRegistry([model('latest','opus'),model('latest','gpt-sol'),...extra]);
  const ctx={mode:'rpc',hasUI:false,scopedModels:opts.scope?.map(m=>({model:m})),model:{provider:'pi-task-router',id:'auto'} as {provider:string;id:string},abort(){},sessionManager:{getSessionId:()=>'s'},
    ui:{notify(){},async select(){return undefined;}},
    modelRegistry:{...registry,findOfType:()=>({}),classify:async()=>({stopReason:'stop',answers:{class:{type:'choice',choice:'build'},effort:{type:'choice',choice:'high'}}})}};
  const commits:string[]=[], reports:Report[]=[];
  const resolve=autoResolver(async()=>opts.config??policy,async()=>(m:unknown)=>(m as FakeModel).levels??[],(_c,r)=>reports.push(r),60_000,resolveAlias,async()=>opts.dir??tmpdir());
  const pair=await resolve('task',ctx as never,new AbortController().signal,async(target,level,verify)=>{commits.push(`${target.provider}/${target.id} ${level}`);ctx.model=target;opts.onCommit?.(registry);verify();},()=>true,()=>{},'off');
  pair.report?.();
  return {pair,commits,reports};
}

test('a resolved alias is committed as its concrete model at the routed level',async()=>{
  const {pair,commits,reports}=await run(ref=>ref==='latest/opus'?{provider:'anthropic',id:'claude-opus-5-5'}:null);
  assert.deepEqual(commits,['anthropic/claude-opus-5-5 high']);
  assert.equal(reports[0]?.status,'applied');assert.deepEqual(reports[0]?.dispatched,{model:'anthropic/claude-opus-5-5',thinking:'high'});
  assert.match(summary(reports[0]!),/latest\/opus · high.*dispatched=anthropic\/claude-opus-5-5 · high/);
  assert.deepEqual([pair.model.provider,pair.model.id,pair.thinkingLevel],['anthropic','claude-opus-5-5','high']);
});
test('without a resolution the named model is committed unchanged',async()=>{
  const {commits}=await run(undefined);assert.deepEqual(commits,['latest/opus high']);
  const again=await run(()=>null);assert.deepEqual(again.commits,['latest/opus high']);
});
for(const [name,extra] of [['not available',[model('anthropic','claude-opus-5-5',{available:false})]],['virtual',[model('anthropic','claude-opus-5-5',{api:'pi-virtual'})]],['missing',[]],['no auth',[model('anthropic','claude-opus-5-5',{authenticated:false})]],['level unsupported',[model('anthropic','claude-opus-5-5',{levels:['medium']})]]] as const)
  test(`a resolution to an unusable model (${name}) blocks the route without committing`,async()=>{
    await assert.rejects(run(()=>({provider:'anthropic',id:'claude-opus-5-5'}),[...extra]),/Route blocked: latest\/opus resolves to an unusable model/);
  });

test('a scope naming only the alias admits its concrete target, as the pi-cliproxyapi pin would',async()=>{
  const {commits}=await run(()=>({provider:'anthropic',id:'claude-opus-5-5'}),undefined,{scope:[{provider:'latest',id:'opus'}]});
  assert.deepEqual(commits,['anthropic/claude-opus-5-5 high']);
});
test('losing credentials during the switch fails the handoff',async()=>{
  const opus=model('anthropic','claude-opus-5-5');
  await assert.rejects(run(()=>({provider:'anthropic',id:'claude-opus-5-5'}),[opus],{onCommit:()=>{opus.authenticated=false;}}),/Route blocked: model switch did not hold/);
});
test('a budget-checked primary whose alias moves before handoff is blocked',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'router-auto-alias-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const c=structuredClone(bridgeExample());c.classifier={protocol:'pi-registry',ref:'example/decider',timeoutMs:1000,maxTaskChars:40};c.effort={levels:['medium','high']};
  c.classes=[{id:'build',description:'build',target:'latest/opus',substitute:'latest/gpt-sol'}];
  let calls=0;const moving:ResolveAlias=()=>(++calls===1?{provider:'anthropic',id:'claude-opus-5-5'}:{provider:'anthropic',id:'claude-opus-5-6'});
  await assert.rejects(run(moving,[model('anthropic','claude-opus-5-5'),model('anthropic','claude-opus-5-6')],{config:parseConfig(c),dir}),/changed during routing/);
  calls=0;const appears:ResolveAlias=()=>(++calls===1?null:{provider:'anthropic',id:'claude-opus-5-5'});
  const lit=structuredClone(c);lit.quota.source.providers={...lit.quota.source.providers,latest:'claude'};
  await assert.rejects(run(appears,[model('anthropic','claude-opus-5-5')],{config:parseConfig(lit),dir}),/changed during routing/);
  calls=0;const steady:ResolveAlias=()=>({provider:'anthropic',id:'claude-opus-5-5'});
  const ok=await run(steady,[model('anthropic','claude-opus-5-5')],{config:parseConfig(c),dir});
  assert.deepEqual(ok.commits,['anthropic/claude-opus-5-5 high']);assert.equal(ok.reports[0]?.ok && ok.reports[0].resolvedPrimary,'anthropic/claude-opus-5-5');
});
