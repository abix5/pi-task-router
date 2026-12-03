import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeRegistry, offlineHarness } from '../fixtures/offline.ts';
import { parseConfig } from '../src/config.ts';
import {registerRouter as taskRouter} from '../index.ts';
import type { Report } from '../src/report.ts';
import type { RouteCommand, RouteTool } from '../index.ts';

const layout={visibleWidth:()=>0,wrapTextWithAnsi:()=>[]}; // renderer tested against Pi's real TUI separately
const policy = parseConfig({version:2,effort:{levels:['medium'],thresholds:[]}, classifier:{protocol:'pi-registry',ref:'example/decider',timeoutMs:1000,maxTaskChars:40},
  classes:[{id:'review',description:'review a change',substitute:'other/backup',target:'example/latest/review'}],
  onFailure:{interactive:'ask',unattended:'block',maxUserRetries:1}});

function setup(child = false, config = policy) {
  const h = offlineHarness('review');
  const commands = new Map<string, RouteCommand>();
  const notices: string[] = [];
  const reports:Report[]=[]; let tool!:RouteTool;
  const surfaces={registerEntryRenderer(){},registerTool:(v:RouteTool)=>{tool=v;},appendEntry:(_:string,r:Report)=>reports.push(r)};
  let loads = 0; let shutdown!: () => void;
  const ctx = {mode:"tui",model:{provider:'example',id:'parent'}, hasUI:true, ui:{select:async (_title:string,_options:string[],_opts:{signal:AbortSignal}):Promise<string|undefined> => undefined,notify:(text:string) => { notices.push(text); }},
    modelRegistry:{...fakeRegistry([{provider:'example',id:'latest/review',api:'mock',authenticated:true}]),
      findOfType:() => ({}), classify:async (_model:unknown, input:{state:{task:string};questions:{class:{criteria:Record<string,string>}}}, opts:{signal:AbortSignal}) => {
        const {classId:choice} = await h.at('existing-parent','preview').classifier({task:input.state.task,criteria:input.questions.class.criteria},opts.signal);
        return {stopReason:'stop',answers:{effort:{type:'choice',choice:'medium'},class:{type:'choice',choice}}};
      }}};
  const previous = process.env.PI_HERDR_AGENTS_SESSION;
  if (child) process.env.PI_HERDR_AGENTS_SESSION = 'child'; else delete process.env.PI_HERDR_AGENTS_SESSION;
  try { taskRouter({...h.pi, ...surfaces, on(...[event,handler]) {if (event === 'session_shutdown') shutdown = handler;}, registerCommand:(name:string,cmd:RouteCommand) => commands.set(name,cmd)}, async () => { loads++; return config; },async()=>()=>['medium'],layout); }
  finally { if (previous === undefined) delete process.env.PI_HERDR_AGENTS_SESSION; else process.env.PI_HERDR_AGENTS_SESSION = previous; }
  return {h,commands,tool,reports,ctx,notices,shutdown:() => shutdown(),loads:() => loads};
}

test('only /route: an existing session previews class and exact ID, without dispatch or a model switch', async () => {
  const {h, commands, ctx, reports, loads} = setup();
  assert.deepEqual([...commands.keys()], ['route']);
  assert.equal(loads(), 0);
  await commands.get('route')!.handler('review this migration',ctx);
  assert.equal(reports[0]?.ok && reports[0].target?.model,'example/latest/review');
  assert.deepEqual(h.events.map(e => e.kind), ['decision']);
  assert.equal(h.currentModel(), 'example/parent');
});
test('empty preview explains usage without even loading settings', async () => {
  const {h,commands,ctx,notices,loads} = setup();
  await commands.get('route')!.handler('  ',ctx);
  assert.match(notices.join('\n'), /Usage: \/route <task>/);
  assert.equal(loads(), 0); assert.deepEqual(h.events, []);
});
test('a marked child loads the same command without classifying', () => {
  const {commands,loads} = setup(true); assert.ok(commands.has('route')); assert.equal(loads(), 0);
});

test('preview timeout opens a reasoned dialog; dismissal never applies a target', async () => {
  const config = structuredClone(policy); config.classifier.timeoutMs = 15;
  const {commands,ctx,reports,h} = setup(false,config);
  const dialogs:{title:string;options:string[]}[] = [];
  ctx.modelRegistry.classify = async () => new Promise(() => {});
  ctx.ui.select = async (title,options) => {dialogs.push({title,options});return undefined;};
  await commands.get('route')!.handler('sensitive task',ctx);
  assert.equal(dialogs.length,1);assert.match(dialogs[0]!.title,/timeout/);assert.deepEqual(dialogs[0]!.options,['Retry','Cancel']);
  assert.equal(reports[0]?.ok===false && reports[0].reason,'timeout');assert.doesNotMatch(JSON.stringify(reports),/sensitive/);assert.deepEqual(h.events,[]);
});
test('headless command failure surfaces a Pi command error and never asks', async () => {
  const {commands,ctx} = setup();let asks=0;
  ctx.hasUI = false;ctx.modelRegistry.classify = async () => {throw Error('private upstream body');};
  ctx.ui.select = async () => {asks++;return 'Retry';};
  await assert.rejects(commands.get('route')!.handler('sensitive task',ctx),/Route blocked: unavailable/);
  assert.equal(asks,0);
});
test('shutdown cancels a preview; late provider response never reaches a replaced UI', {timeout:1000}, async () => {
  const {commands,ctx,reports,shutdown} = setup();
  const original = ctx.modelRegistry.classify;
  let started!:() => void, finish!:() => void;
  const start = new Promise<void>(r => {started = r;});const hold = new Promise<void>(r => {finish = r;});
  ctx.modelRegistry.classify = async (...args) => {started();await hold;return original(...args);};
  const pending = commands.get('route')!.handler('old task',ctx);
  await start;shutdown();await pending;finish();await new Promise(r => setImmediate(r));
  assert.equal(reports.length,0);assert.deepEqual(ctx.modelRegistry.lookups,[]);
  await commands.get('route')!.handler('new task',ctx);assert.equal(reports[0]?.mode,'preview');
});

test('already-cancelled headless request returns a command error before loading settings', async () => {
  const {commands,ctx,loads} = setup();
  await assert.rejects(commands.get('route')!.handler('old task',{...ctx,hasUI:false,signal:AbortSignal.abort()}), /blocked: aborted/);
  assert.equal(loads(),0);
});

test('nonempty local scope excludes exact IDs outside it; RPC never opens a dialog', async () => {
  const {commands,ctx,notices}=setup();
  ctx.ui.select=async()=>assert.fail('RPC must not ask');
  const scoped={...ctx,mode:'rpc',scopedModels:[{model:{provider:'example',id:'other'}}]};
  await commands.get('route')!.handler('review',scoped);
  assert.deepEqual(notices,[]); // RPC has UI plumbing but is unattended
  ctx.modelRegistry.classify=async()=>{throw Error('offline');};
  await assert.rejects(commands.get('route')!.handler('review',scoped),/unavailable/);
});

test('legacy or invalid thinking reports the offending row before classification', async () => {
  for (const value of [undefined,'secret-invalid-level',5]) {
    const {ctx,h}=setup();
    const row={...policy.classes[0],id:'second',thinking:value};
    let cmd!:RouteCommand;
    taskRouter({on(){},registerEntryRenderer(){},registerTool(){},appendEntry(){},registerCommand:(_,command)=>{cmd=command;}},async()=>parseConfig({...policy,classes:[policy.classes[0],row]}),async()=>()=>['medium'],layout);
    await assert.rejects(cmd.handler('private task',{...ctx,hasUI:false}),/classes\[1\]\.thinking/);
    assert.deepEqual(h.events,[]);
  }
});
for(const child of [false,true]) test(`tool and human share the exact advisory data (child=${child}, no spawner)`,async t=>{
  const {h,ctx,tool,commands,reports,loads}=setup(child);let clock=100;
  t.mock.method(performance,'now',()=>clock);
  assert.equal(tool.name,'route_task');assert.deepEqual(Object.keys(tool.parameters.properties),['task']);
  const run=(task:string)=>tool.execute('one',{task},undefined,undefined,ctx);
  assert.match((await run(' ')).content[0]!.text,/task/i);assert.equal(loads(),0);
  const classify=ctx.modelRegistry.classify;
  ctx.modelRegistry.classify=async(...args)=>{clock+=42;const r=await classify(...args);return {...r,answers:{...r.answers,class:{...r.answers.class,probabilities:{review:1}}}};};
  const {details,content}=await run('audit');assert.equal(reports.length,0);
  await commands.get('route')!.handler('audit',ctx);
  const data={ok:true,effective:'medium',clamp:null,primary:'example/latest/review',substitute:'other/backup',chosenRole:'primary',selectionReason:'primary',effort:'medium',requested:'medium',score:null,effortEvidence:{kind:'choice-only'},classId:'review',why:'review a change',evidence:{kind:'probabilities',byClass:{review:1}},
    candidates:[{classId:'review',model:'example/latest/review',thinking:'medium'}],selectedClassEligible:true,
    target:{model:'example/latest/review',thinking:'medium'},classifier:'example/decider',adapter:'pi-registry',elapsedMs:42,status:'recommended'};
  assert.deepEqual(details,{...data,mode:'advice'});assert.deepEqual(JSON.parse(content[0]!.text),details);
  assert.deepEqual(reports,[{...data,mode:'preview'}]);assert.deepEqual(h.events.map(e=>e.kind),['decision','decision']);
});
test('choice-only advice preserves the unavailable winner; early failure has no classifier metrics or why',async()=>{
  const {tool,ctx,h}=setup();
  const result=await tool.execute('one',{task:'audit'},undefined,undefined,{...ctx,scopedModels:[{model:{provider:'other',id:'review'}}]});
  const r=result.details;assert.ok(r?.ok);assert.equal(r.classId,'review');assert.deepEqual(r.evidence,{kind:'choice-only'});
  assert.deepEqual(r.candidates,[]);assert.equal(r.status,'unavailable');assert.equal(r.selectedClassEligible,false);assert.equal(r.target,null);
  const aborted=await tool.execute('two',{task:'audit'},AbortSignal.abort(),undefined,ctx);
  assert.deepEqual(aborted.details,{ok:false,reason:'aborted',mode:'advice',status:'failed'});assert.deepEqual(h.events.map(e=>e.kind),['decision']);
});
