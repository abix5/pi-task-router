import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeRegistry } from '../fixtures/offline.ts';
import { parseConfig } from '../src/config.ts';
import { decide } from '../src/decision.ts';
import { routeTask } from '../src/route.ts';

const policy = (timeoutMs = 1000) => parseConfig({version:2,effort:{levels:['medium'],thresholds:[]},classifier:{protocol:'pi-registry',ref:'owner/judge',maxTaskChars:50,timeoutMs},
  classes:[{id:'review',target:'example/review',substitute:'other/backup',description:'review changes'}],onFailure:{interactive:'ask',unattended:'block',maxUserRetries:1}});
const answer = {stopReason:'stop',answers:{effort:{type:'choice',choice:'medium'},class:{type:'choice',choice:'review'}}};
function registry(classify:(model:unknown,input:{state:{task:string}},opts:{signal:AbortSignal}) => Promise<unknown>) {
  return {...fakeRegistry([{provider:'example',id:'review',api:'mock',authenticated:true}]), findOfType:() => ({}), classify};
}
function deferred<T>() {
  let resolve!: (value:T) => void;
  const promise = new Promise<T>(done => {resolve = done;});
  return {resolve,promise};
}
const live = () => new AbortController().signal;

test('a headless refusal returns a blocking cause, not a default model or retry', async () => {
  let calls = 0;
  const r = await routeTask(async () => policy(), 'secret',registry(async () => {calls++;return {stopReason:'error'};}),live());
  assert.ok(!r.ok); assert.equal(r.reason,'unavailable'); assert.equal(calls,1);
  assert.doesNotMatch(JSON.stringify(r), /secret/);
});
for (const choice of [undefined,'Cancel']) test(`interactive timeout asks; ${choice ?? 'dismiss'} leaves it blocked`, async () => {
  let calls = 0; const prompts:{message:string; options:string[]}[] = [];
  const r = await routeTask(async () => policy(15), 'assignment',registry(async () => {calls++;return new Promise(() => {});}),live(),
    async (message,options) => {prompts.push({message,options});return choice;});
  assert.equal(prompts.length,1);assert.match(prompts[0]!.message,/timeout/);assert.deepEqual(prompts[0]!.options,['Retry','Cancel']);
  assert.ok(!r.ok); assert.equal(r.reason,'timeout'); assert.equal(calls,1);
});
test('explicit retry uses original assignment and one config snapshot; exhaustion only offers cancel', async () => {
  let loads = 0; const tasks:string[] = []; const choices:string[][] = [];
  const result = await routeTask(async () => {loads++;return policy();}, 'same task',registry(async (_m,q) => {tasks.push(q.state.task);return {stopReason:"stop"};}),live(),
    async (_reason,options) => {choices.push(options);return 'Retry';});
  assert.deepEqual(tasks,['same task','same task']); assert.equal(loads,1);
  assert.deepEqual(choices,[['Retry','Cancel'],['Cancel']]); assert.ok(!result.ok); assert.equal(result.reason,'invalid-result');
});
test('a deliberate retry can succeed; no confirmation after a valid answer', async () => {
  let calls=0, asks=0;
  const r = await routeTask(async () => policy(), 'review',registry(async () => ++calls === 1 ? {} : answer),live(),async () => {asks++;return 'Retry';});
  assert.ok(r.ok); assert.deepEqual(r.target,{model:'example/review',thinking:'medium'}); assert.equal(asks,1); assert.equal(calls,2);
});
test('unreadable policy cannot send text; with UI it explains and asks cancel only', async () => {
  let calls = 0; const prompts:{message:string;options:string[]}[] = [];
  const r = await routeTask(async () => {throw Error('private file data');},'task',registry(async () => {calls++;return answer;}),live(),async (message,options) => {
    prompts.push({message,options});return 'Retry';
  });
  assert.equal(prompts.length,1); assert.match(prompts[0]!.message,/config/);assert.doesNotMatch(prompts[0]!.message,/private/);assert.deepEqual(prompts[0]!.options,['Cancel']);
  assert.equal(calls,0);assert.ok(!r.ok);assert.equal(r.reason,'config');
});
test('caller cancellation while dialog is pending closes the request even if a late Retry arrives', {timeout:1000}, async () => {
  const controller = new AbortController(); const started = deferred<void>(); const reply = deferred<string>(); let calls=0;
  const pending = routeTask(async () => policy(),'task',registry(async () => {calls++;return {};}),controller.signal,
    async () => {started.resolve();return reply.promise;});
  await started.promise; controller.abort(); const r = await pending; reply.resolve('Retry');
  assert.ok(!r.ok); assert.equal(r.reason,'aborted'); await new Promise(resolve => setImmediate(resolve)); assert.equal(calls,1);
});
for (const reason of ['timeout','aborted'] as const) test(`an adapter ignoring ${reason} cannot delay or authorize the result`, {timeout:1000}, async () => {
  const controller = new AbortController(), late = deferred<import('../src/decision.ts').Classification>(); const targets = registry(async () => answer);
  const pending = decide(policy(reason === 'timeout' ? 15 : 5000),'task',async () => late.promise,targets,controller.signal);
  if (reason === 'aborted') controller.abort();
  const r = await pending; assert.ok(!r.ok); assert.equal(r.reason,reason);
  late.resolve({effort:'medium',effortEvidence:{kind:'choice-only'},classId:'review',evidence:{kind:'choice-only'}}); await new Promise(resolve => setImmediate(resolve)); assert.deepEqual(targets.lookups,[]);
});
test('a silent dialog with explicit deadline returns the original failure',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date']});
  const started=deferred<number>();let calls=0;
  const pending=routeTask(async()=>policy(),'task',registry(async()=>{calls++;return {stopReason:'stop'};}),live(),async (_msg,_opts,ui)=>{
    started.resolve(Number((ui as {timeout?:number}).timeout));return new Promise(()=>{});
  });
  const ms=await started.promise;assert.ok(ms>0&&ms<=60000);t.mock.timers.tick(ms+1);
  assert.equal((await pending as {reason:string}).reason,'invalid-result');assert.equal(calls,1);
});
