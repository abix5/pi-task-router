import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fakeRegistry } from '../fixtures/offline.ts';
import taskRouter from '../index.ts';
import type { ToolHook } from '../src/prelaunch.ts';
import { parseConfig } from '../src/config.ts';

const policy = parseConfig({version:1,classifier:{protocol:'pi-registry',ref:'example/decider',timeoutMs:1000,maxTaskChars:40},
  classes:['build','review'].map(id => ({id,description:id,target:`example/latest/${id}`})),onFailure:{interactive:'ask',unattended:'block',maxUserRetries:1}});
const fresh = () => ({name:'worker',task:'build',fork:false,model:'auto'});
function setup(t:TestContext, child=false) {
  const dir = mkdtempSync(join(tmpdir(),'prelaunch-'));t.after(() => rmSync(dir,{recursive:true,force:true}));
  const root = join(dir,'node_modules','pi-herdr-agents');mkdirSync(root,{recursive:true});
  writeFileSync(join(root,'package.json'),JSON.stringify({name:'pi-herdr-agents',version:'3.12.1'}));
  const tools = [{name:'subagent',sourceInfo:{path:join(root,'pi-extension/subagents/index.ts')}}];
  let hook:ToolHook|undefined, shutdown = () => {}, loads=0, commands=0;
  const old = process.env.PI_HERDR_AGENTS_SESSION;
  if(child) process.env.PI_HERDR_AGENTS_SESSION='child';else delete process.env.PI_HERDR_AGENTS_SESSION;
  try { taskRouter({getAllTools:() => tools,on(...[event,h]) {if(event==='tool_call') hook=h;else shutdown=h;},registerCommand(){commands++;}},async () => {loads++;return policy;}); }
  finally {if(old===undefined) delete process.env.PI_HERDR_AGENTS_SESSION;else process.env.PI_HERDR_AGENTS_SESSION=old;}
  const decisions:string[]=[];
  const ctx = {hasUI:false,ui:{select:async (_title:string,_options:string[],_opts:{signal:AbortSignal}):Promise<string|undefined> => undefined,notify(){}},
    modelRegistry:{...fakeRegistry(policy.classes.map(c => ({provider:'example',id:`latest/${c.id}`,api:'mock',authenticated:true}))),findOfType:()=>({}),
      classify:async (_:unknown,input:{state:{task:string}}) => {decisions.push(input.state.task);return {stopReason:'stop',answers:{class:{type:'choice',choice:input.state.task}}};}}};
  return {tools,root,hook,ctx,decisions,shutdown:()=>shutdown(),commands,loads:()=>loads,
    call:(toolName:string,input:Record<string,unknown>)=>hook?.({toolName,input},ctx)};
}

test('parent leaves ordinary Herdr models and unrelated tools to their owner',async t=>{
  const h=setup(t);assert.ok(h.hook);
  for(const [name,input] of [
    ...['subagent_resume','subagent_send','other'].map(n=>[n,fresh()] as const),
    ...[{}, {model:'example/build'}, {fork:true,model:'example/build'}, {persistent:true}, {model:'task:coding'},
      {model:'one/a,two/b',worktree:{branch:'test'}},{model:' auto '}].map(fields=>['subagent',{name:'w',task:'build',...fields}] as const),
  ]) {const before=structuredClone(input);assert.equal(await h.call(name,input),undefined);assert.deepEqual(input,before);}
  assert.equal(h.loads(),0);
});
test('unverified auto blocks unchanged before policy load',async t=>{
  const h=setup(t);assert.ok(h.hook);
  for(const fields of [{fork:true},{fork:undefined},{persistent:true},{agent:'role'},{task:'  '},{name:''}]) {
    const input={...fresh(),...fields},before=structuredClone(input);const r=await h.call('subagent',input);
    assert.equal(r?.block,true);assert.ok(r.reason);assert.deepEqual(input,before);
  }
  h.tools.length=0;assert.equal((await h.call('subagent',fresh()))?.block,true);
  assert.equal(h.loads(),0);
});
test('registered origin distinguishes unrelated subagent from an unsupported Herdr version',async t=>{
  const h=setup(t);assert.ok(h.hook);
  writeFileSync(join(h.root,'package.json'),JSON.stringify({name:'pi-herdr-agents',version:'4.0.0'}));
  assert.equal((await h.call('subagent',fresh()))?.block,true);
  h.tools[0]!.sourceInfo.path='/extensions/unrelated.ts';assert.equal(await h.call('subagent',fresh()),undefined);assert.equal(h.loads(),0);
});
test('a marked child registers neither preview nor decision hook',async t=>{
  const h=setup(t,true);assert.equal(h.commands,0);assert.equal(h.hook,undefined);await h.call('subagent',fresh());assert.equal(h.loads(),0);
});
