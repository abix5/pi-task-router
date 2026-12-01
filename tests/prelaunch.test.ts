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
function setup(t:TestContext, env:Record<string,string>={}) {
  const dir = mkdtempSync(join(tmpdir(),'prelaunch-'));t.after(() => rmSync(dir,{recursive:true,force:true}));
  const root = join(dir,'node_modules','pi-herdr-agents');mkdirSync(root,{recursive:true});
  writeFileSync(join(root,'package.json'),JSON.stringify({name:'pi-herdr-agents',version:'3.12.1'}));
  const tools = [{name:'subagent',sourceInfo:{path:join(root,'pi-extension/subagents/index.ts')}}];
  let hook:ToolHook|undefined, shutdown = () => {}, loads=0, commands=0;
  Object.assign(process.env,env);
  try { taskRouter({getAllTools:() => tools,on(...[event,h]) {if(event==='tool_call') hook=h;else shutdown=h;},registerCommand(){commands++;}},async () => {loads++;return policy;}); }
  finally {for(const key of Object.keys(env)) delete process.env[key];}
  const decisions:string[]=[];
  const ctx = {mode:"tui",hasUI:false,ui:{select:async (_title:string,_options:string[],_opts:{signal:AbortSignal}):Promise<string|undefined> => undefined,notify(){}},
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
  for(const fields of [{fork:true},{fork:undefined},{persistent:true},{notify:true},{agent:'role'},{task:'  '},{name:''}]) {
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
// Host metadata sampled from Maestro's fresh/persistent and resume launch builders.
for (const [marker,value] of Object.entries({
  PI_HERDR_AGENTS_SESSION:'session', PI_SUBAGENT_SESSION:'session', PI_SUBAGENT_ID:'id',
  PI_SUBAGENT_NAME:'role', PI_SUBAGENT_AGENT:'agent', PI_SUBAGENT_ACTIVITY_FILE:'activity',
  PI_SUBAGENT_PROCESS_FILE:'process', PI_SUBAGENT_SURFACE:'surface', PI_SUBAGENT_PERSISTENT:'1',
  PI_SUBAGENT_GENERATION_ID:'generation', PI_SUBAGENT_TASK_ID:'task', PI_SUBAGENT_DEPTH:'1',
})) test(`${marker} alone disables preview and prelaunch`,t=>{
  const h=setup(t,{[marker]:value});assert.equal(h.commands,0);assert.equal(h.hook,undefined);assert.equal(h.loads(),0);
});
test('parent delegation depth zero is not a child identity',t=>{
  const h=setup(t,{PI_SUBAGENT_DEPTH:'0'});assert.equal(h.commands,1);assert.ok(h.hook);
});

function latch() {let open!:()=>void;const wait=new Promise<void>(r=>{open=r;});return {open,wait};}
// Like Pi: await the hook, then execute with the ORIGINAL arguments object or not at all.
function host(h:ReturnType<typeof setup>) {
  const launches:Record<string,unknown>[]=[];
  return {launches,async spawn(input:Record<string,unknown>,signal?:AbortSignal) {
    const result=await h.hook!({toolName:'subagent',input},{...h.ctx,signal});
    if (!result?.block) launches.push(structuredClone(input));
    return result;
  }};
}
test('reverse completion pins only model, in place, on each original call before execution',async t=>{
  const h=setup(t), parent=host(h), started=latch(), finish=latch();const classify=h.ctx.modelRegistry.classify;
  h.ctx.modelRegistry.classify=async (m,input)=>{if(input.state.task==='build'){started.open();await finish.wait;}return classify(m,input);};
  const build={...fresh(),thinking:'high',tools:'read',cwd:'/source',worktree:{branch:'new-feature'}};
  const review={...fresh(),name:'reviewer',task:'review',thinking:'low',tools:'grep',worktree:null};
  const expected=[{...structuredClone(review),model:'example/latest/review'},{...structuredClone(build),model:'example/latest/build'}];
  const waiting=parent.spawn(build);await started.wait;assert.equal(build.model,'auto');
  assert.equal(await parent.spawn(review),undefined);assert.deepEqual(parent.launches,[expected[0]]);finish.open();assert.equal(await waiting,undefined);
  assert.deepEqual(parent.launches,expected);assert.deepEqual(h.decisions,['review','build']);assert.equal(build.model,expected[1]!.model);
});
for(const cancel of ['parent replacement','call aborted'] as const) test(`${cancel} discards a late decision before host execution`,async t=>{
  const h=setup(t),parent=host(h),started=latch(),finish=latch(),life=new AbortController();const classify=h.ctx.modelRegistry.classify;
  h.ctx.modelRegistry.classify=async (...args)=>{started.open();await finish.wait;return classify(...args);};
  const input=fresh(),pending=parent.spawn(input,life.signal);await started.wait;
  if(cancel==='parent replacement')h.shutdown();else life.abort();
  const result=await pending;assert.equal(result?.block,true);assert.match(result.reason,/aborted/i);
  finish.open();await new Promise(r=>setImmediate(r));assert.equal(input.model,'auto');assert.deepEqual(parent.launches,[]);
  assert.equal(await parent.spawn(fresh()),undefined);
});
for(const mode of ['headless','cancel','retry'] as const)test(`auth loss after decision: ${mode}`,async t=>{
  const h=setup(t),parent=host(h),input=fresh();let checks=0,dialogs=0;
  h.ctx.modelRegistry.hasConfiguredAuth=()=>++checks!==2; // first resolve succeeds; handoff fails
  h.ctx.hasUI=mode!=='headless';h.ctx.ui.select=async (title,options)=>{dialogs++;assert.match(title,/auth/);assert.deepEqual(options,['Retry','Cancel']);return mode==='retry'?'Retry':undefined;};
  const result=await parent.spawn(input);
  assert.equal(dialogs,mode==='headless'?0:1);assert.equal(h.loads(),1);assert.equal(h.decisions.length,mode==='retry'?2:1);
  if(mode==='retry'){assert.equal(result,undefined);assert.deepEqual(parent.launches,[{...fresh(),model:'example/latest/build'}]);}
  else {assert.equal(result?.block,true);assert.match(result.reason,/auth/);assert.equal(input.model,'auto');assert.deepEqual(parent.launches,[]);}
});
test('invalid headless classifier result blocks the host without exposing the assignment',async t=>{
  const h=setup(t),parent=host(h),input={...fresh(),task:'private prose'};const r=await parent.spawn(input);
  assert.equal(r?.block,true);assert.match(r.reason,/invalid-result/);assert.doesNotMatch(r.reason,/private/);assert.deepEqual(parent.launches,[]);assert.equal(input.model,'auto');
});
test('scope narrowing between decision and handoff vetoes launch',async t=>{
  const h=setup(t);let reads=0;
  Object.defineProperty(h.ctx,'scopedModels',{get:()=>[{model:{provider:'example',id:++reads===1?'latest/build':'parent'}}]});
  const input=fresh();const r=await h.hook!({toolName:'subagent',input},h.ctx);assert.match(r?.reason??'',/ineligible-target/);assert.equal(input.model,'auto');
});
for(const scope of ['["example/parent"]','invalid','[]'])test(`inherited model scope fails closed: ${scope}`,async t=>{
  const old=process.env.PI_SUBAGENT_MODEL_SCOPE;process.env.PI_SUBAGENT_MODEL_SCOPE=scope;
  t.after(()=>{if(old===undefined)delete process.env.PI_SUBAGENT_MODEL_SCOPE;else process.env.PI_SUBAGENT_MODEL_SCOPE=old;});
  const parent=host(setup(t));assert.match((await parent.spawn(fresh()))?.reason??'',/ineligible-target/);assert.deepEqual(parent.launches,[]);
});
for(const change of [{task:'review'},{fork:true},{persistent:true}]) test(`live input change during classification blocks: ${JSON.stringify(change)}`,async t=>{
  const h=setup(t),parent=host(h),input=fresh(),started=latch(),finish=latch();const classify=h.ctx.modelRegistry.classify;
  h.ctx.modelRegistry.classify=async (...args)=>{started.open();await finish.wait;return classify(...args);};
  const pending=parent.spawn(input);await started.wait;Object.assign(input,change);finish.open();
  assert.match((await pending)?.reason??'',/aborted/);assert.deepEqual(input,{...fresh(),...change});
  assert.deepEqual(h.decisions,['build']);assert.deepEqual(parent.launches,[]);
});
