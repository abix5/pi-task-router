import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeRegistry, type FakeModel } from '../fixtures/offline.ts';
import { parseConfig } from '../src/config.ts';
import { autoResolver } from '../src/apply.ts';
import type { ResolveAlias } from '../src/budget-reader.ts';

// Auto hands a pi-cliproxyapi alias off as its concrete model: an alias has no
// transport, and a follow-up switch would not pass the selection lock.
const policy = parseConfig({version:2,effort:{levels:['medium','high']}, classifier:{protocol:'pi-registry',ref:'example/decider',timeoutMs:1000,maxTaskChars:40},
  classes:[{id:'build',description:'build',target:'latest/opus',substitute:'latest/gpt-sol'}],onFailure:{interactive:'ask',unattended:'block',maxUserRetries:0}});
const model=(provider:string,id:string,extra:Partial<FakeModel>={}):FakeModel=>({provider,id,api:'chat',authenticated:true,levels:['medium','high'],...extra});

async function run(resolveAlias:ResolveAlias|undefined, extra:FakeModel[]=[model('anthropic','claude-opus-5-5')]) {
  const registry=fakeRegistry([model('latest','opus'),model('latest','gpt-sol'),...extra]);
  const ctx={mode:'rpc',hasUI:false,model:{provider:'pi-task-router',id:'auto'} as {provider:string;id:string},abort(){},sessionManager:{getSessionId:()=>'s'},
    ui:{notify(){},async select(){return undefined;}},
    modelRegistry:{...registry,findOfType:()=>({}),classify:async()=>({stopReason:'stop',answers:{class:{type:'choice',choice:'build'},effort:{type:'choice',choice:'high'}}})}};
  const commits:string[]=[];
  const resolve=autoResolver(async()=>policy,async()=>(m:unknown)=>(m as FakeModel).levels??[],()=>{},60_000,resolveAlias);
  const pair=await resolve('task',ctx as never,new AbortController().signal,async(target,level,verify)=>{commits.push(`${target.provider}/${target.id} ${level}`);ctx.model=target;verify();},()=>true,()=>{},'off');
  return {pair,commits};
}

test('a resolved alias is committed as its concrete model at the routed level',async()=>{
  const {pair,commits}=await run(ref=>ref==='latest/opus'?{provider:'anthropic',id:'claude-opus-5-5'}:null);
  assert.deepEqual(commits,['anthropic/claude-opus-5-5 high']);
  assert.deepEqual([pair.model.provider,pair.model.id,pair.thinkingLevel],['anthropic','claude-opus-5-5','high']);
});
test('without a resolution the named model is committed unchanged',async()=>{
  const {commits}=await run(undefined);assert.deepEqual(commits,['latest/opus high']);
  const again=await run(()=>null);assert.deepEqual(again.commits,['latest/opus high']);
});
for(const [name,extra] of [['missing',[]],['no auth',[model('anthropic','claude-opus-5-5',{authenticated:false})]],['level unsupported',[model('anthropic','claude-opus-5-5',{levels:['medium']})]]] as const)
  test(`a resolution to an unusable model (${name}) blocks the route without committing`,async()=>{
    await assert.rejects(run(()=>({provider:'anthropic',id:'claude-opus-5-5'}),[...extra]),/Route blocked: latest\/opus resolves to an unusable model/);
  });
