import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeRegistry, offlineHarness } from '../fixtures/offline.ts';
import { parseConfig } from '../src/config.ts';
import taskRouter from '../index.ts';
import type { RouteCommand } from '../index.ts';

const policy = parseConfig({version:1, classifier:{protocol:'pi-registry',ref:'example/decider',timeoutMs:1000,maxTaskChars:40},
  classes:[{id:'review',description:'review a change',thinking:'off',target:'example/latest/review'}],
  onFailure:{interactive:'ask',unattended:'block',maxUserRetries:1}});

function setup(child = false, config = policy) {
  const h = offlineHarness('review');
  const commands = new Map<string, RouteCommand>();
  const notices: string[] = [];
  let loads = 0; let shutdown!: () => void;
  const ctx = {mode:"tui",model:{provider:'example',id:'parent'}, hasUI:true, ui:{select:async (_title:string,_options:string[],_opts:{signal:AbortSignal}):Promise<string|undefined> => undefined,notify:(text:string) => { notices.push(text); }},
    modelRegistry:{...fakeRegistry([{provider:'example',id:'latest/review',api:'mock',authenticated:true}]),
      findOfType:() => ({}), classify:async (_model:unknown, input:{state:{task:string};questions:{class:{criteria:Record<string,string>}}}, opts:{signal:AbortSignal}) => {
        const {classId:choice} = await h.at('existing-parent','preview').classifier({task:input.state.task,criteria:input.questions.class.criteria},opts.signal);
        return {stopReason:'stop',answers:{class:{type:'choice',choice}}};
      }}};
  const previous = process.env.PI_HERDR_AGENTS_SESSION;
  if (child) process.env.PI_HERDR_AGENTS_SESSION = 'child'; else delete process.env.PI_HERDR_AGENTS_SESSION;
  try { taskRouter({...h.pi, on(...[event,handler]) {if (event === 'session_shutdown') shutdown = handler;}, registerCommand:(name:string,cmd:RouteCommand) => commands.set(name,cmd)}, async () => { loads++; return config; },async()=>()=>['off']); }
  finally { if (previous === undefined) delete process.env.PI_HERDR_AGENTS_SESSION; else process.env.PI_HERDR_AGENTS_SESSION = previous; }
  return {h,commands,ctx,notices,shutdown:() => shutdown(),loads:() => loads};
}

test('only /route: an existing session previews class and exact ID, without dispatch or a model switch', async () => {
  const {h, commands, ctx, notices, loads} = setup();
  assert.deepEqual([...commands.keys()], ['route']);
  assert.equal(loads(), 0);
  await commands.get('route')!.handler('review this migration',ctx);
  assert.match(notices.join('\n'), /\breview\b.*example\/latest\/review/);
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
  const {commands,ctx,notices,h} = setup(false,config);
  const dialogs:{title:string;options:string[]}[] = [];
  ctx.modelRegistry.classify = async () => new Promise(() => {});
  ctx.ui.select = async (title,options) => {dialogs.push({title,options});return undefined;};
  await commands.get('route')!.handler('sensitive task',ctx);
  assert.equal(dialogs.length,1);assert.match(dialogs[0]!.title,/timeout/);assert.deepEqual(dialogs[0]!.options,['Retry','Cancel']);
  assert.match(notices.join(' '),/blocked.*timeout/i);assert.doesNotMatch(notices.join(' '),/Preview:|sensitive/);assert.deepEqual(h.events,[]);
});
test('headless command failure surfaces a Pi command error and never asks', async () => {
  const {commands,ctx} = setup();let asks=0;
  ctx.hasUI = false;ctx.modelRegistry.classify = async () => {throw Error('private upstream body');};
  ctx.ui.select = async () => {asks++;return 'Retry';};
  await assert.rejects(commands.get('route')!.handler('sensitive task',ctx),/Route blocked: unavailable/);
  assert.equal(asks,0);
});
test('shutdown cancels a preview; late provider response never reaches a replaced UI', {timeout:1000}, async () => {
  const {commands,ctx,notices,shutdown} = setup();
  const original = ctx.modelRegistry.classify;
  let started!:() => void, finish!:() => void;
  const start = new Promise<void>(r => {started = r;});const hold = new Promise<void>(r => {finish = r;});
  ctx.modelRegistry.classify = async (...args) => {started();await hold;return original(...args);};
  const pending = commands.get('route')!.handler('old task',ctx);
  await start;shutdown();await pending;finish();await new Promise(r => setImmediate(r));
  assert.deepEqual(notices,[]);assert.deepEqual(ctx.modelRegistry.lookups,[]);
  await commands.get('route')!.handler('new task',ctx);assert.match(notices.join(' '), /Preview: review/);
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
  assert.match(notices.join(' '),/review → unavailable/);
  ctx.modelRegistry.classify=async()=>{throw Error('offline');};
  await assert.rejects(commands.get('route')!.handler('review',scoped),/unavailable/);
});

test('legacy or invalid thinking reports the offending row before classification', async () => {
  for (const value of [undefined,'secret-invalid-level',5]) {
    const {ctx,h}=setup();
    const row={...policy.classes[0],id:'second',thinking:value};
    let cmd!:RouteCommand;
    taskRouter({on(){},registerCommand:(_,command)=>{cmd=command;}},async()=>parseConfig({...policy,classes:[policy.classes[0],row]}),async()=>()=>['off']);
    await assert.rejects(cmd.handler('private task',{...ctx,hasUI:false}),/classes\[1\]\.thinking/);
    assert.deepEqual(h.events,[]);
  }
});
