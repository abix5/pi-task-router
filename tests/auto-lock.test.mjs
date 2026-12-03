import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {harness,root} from '../fixtures/acceptance/harness.mjs';
import {rpc,until} from '../fixtures/acceptance/rpc.mjs';
const auto=['--model','pi-task-router/auto'],notice=/choosing model.*wait or press Esc/i;
const pair=async p=>{const s=await p.send('get_state');return [s.model.id,s.thinkingLevel];};
const branch=async p=>(await p.send('get_entries')).entries.filter(e=>['model_change','thinking_level_change'].includes(e.type));
function prefer(h){const f=join(h.agent,'settings.json'),s=JSON.parse(readFileSync(f));s.modelThinkingLevels={'example/latest/review':'medium'};writeFileSync(f,JSON.stringify(s));return f;}
for(const cancel of [false,true])test(`preference edit with earlier model/level observers held, ${cancel?'cancel':'commit'}`,async t=>{
  const h=harness(t),file=prefer(h),p=rpc(t,h,['-e',`${root}/fixtures/acceptance/edit-model-preference.mjs`,...auto],{extraEnv:{HOLD_SELECTION:'latest/review',HOLD_LEVEL:'low'}});
  const run=p.prompt('review preference regression');await until(()=>h.events().some(e=>e.kind==='select-wait'),'model setter held');
  const before=await branch(p);await p.send('prompt',{message:'/fixture-model-pref low'});await p.send('prompt',{message:'/fixture-model-pref remove'});
  const after=await branch(p),live=await pair(p);
  const abort=cancel?p.send('abort'):undefined;await p.send('get_state');await p.send('prompt',{message:'/fixture-release-selection'});await abort;await run;
  assert.deepEqual(live,['latest/review','medium']);assert.deepEqual(after,before);assert.equal(JSON.parse(readFileSync(file)).modelThinkingLevels['example/latest/review'],'medium');
  assert.match(p.stderr(),notice);assert.ok(!h.events().some(e=>e.kind==='pref-updated'||e.kind==='level-wait'));
  assert.deepEqual(await pair(p),cancel?['auto','off']:['latest/review','high']);assert.equal(h.events().filter(e=>e.kind==='chat').length,cancel?0:1);
});
test('all RPC selection methods refuse during auth and work again after release',async t=>{
  const h=harness(t),p=rpc(t,h,['-e',`${root}/fixtures/acceptance/delayed-auth.mjs`,...auto]);
  await p.send('prompt',{message:'/fixture-arm-auth'});const run=p.prompt('choose model');
  await until(()=>h.events().some(e=>e.kind==='auth-wait'),'auth held');const before=await branch(p);
  const commands=[['set_model',{provider:'example',modelId:'build'}],['cycle_model',{}],['set_thinking_level',{level:'low'}],['cycle_thinking_level',{}]];
  const replies=[];for(const [cmd,data] of commands)replies.push(await p.send(cmd,data).then(()=>'accepted',e=>String(e.message)));
  const after=await branch(p);await p.send('prompt',{message:'/fixture-release-auth'});await run;
  replies.forEach(r=>assert.match(r,notice));assert.deepEqual(before,after);assert.deepEqual(await pair(p),['latest/review','high']);
  await p.send('set_thinking_level',{level:'low'});assert.deepEqual(await pair(p),['latest/review','low']);
  await p.send('set_model',commands[0][1]);assert.equal((await pair(p))[0],'build');
});

test('real TUI: /model, model and level shortcuts cannot change selection; Esc cancels',t=>{
  const h=harness(t),file=join(h.agent,'task-router.json'),c=JSON.parse(readFileSync(file));c.classifier.timeoutMs=60_000;writeFileSync(file,JSON.stringify(c));
  h.tty('locked-selection',auto,{extraEnv:{CLASSIFIER_STALL:'1',TRACE_AUTO:'1'}});
  assert.deepEqual(h.events().filter(e=>e.kind==='chat'||e.kind==='selected'),[]);
  assert.deepEqual(h.events().find(e=>e.kind==='current'),{kind:'current',model:'auto',level:'off'});
});

test('a model setter that entered auth before the decision cannot write through the lock',async t=>{
  const h=harness(t),file=join(h.agent,'task-router.json'),c=JSON.parse(readFileSync(file));c.classifier.timeoutMs=60_000;writeFileSync(file,JSON.stringify(c));
  const p=rpc(t,h,['-e',`${root}/fixtures/acceptance/delayed-auth.mjs`,...auto],{extraEnv:{CLASSIFIER_STALL:'1'}});
  await p.send('prompt',{message:'/fixture-arm-auth'});
  const selection=assert.rejects(p.send('set_model',{provider:'example',modelId:'build'}),notice);
  await until(()=>h.events().some(e=>e.kind==='auth-wait'),'external setter entered');
  const run=p.prompt('abort after refusal');await until(()=>h.events().some(e=>e.kind==='decision'),'decision owns selection');
  await p.send('prompt',{message:'/fixture-release-auth'});await selection;
  assert.deepEqual(await pair(p),['auto','off']);await p.send('abort');await run;assert.deepEqual(h.events().filter(e=>e.kind==='chat'),[]);
});

test('lock stays active while the recovery dialog waits; its explicit pick can still commit',async t=>{
  const h=harness(t),file=join(h.agent,'task-router.json'),c=JSON.parse(readFileSync(file));c.classes[0].target='example/missing';writeFileSync(file,JSON.stringify(c));
  const p=rpc(t,h,['-e',`${root}/fixtures/acceptance/delayed-dialog.mjs`,...auto],{adapter:false,extraEnv:{REASONING_BUILD:'1'}});const run=p.prompt('needs recovery');
  await until(()=>h.events().some(e=>e.kind==='dialog'),'recovery waiting');
  await assert.rejects(p.send('set_model',{provider:'example',modelId:'parent'}),notice);
  await p.send('prompt',{message:'/fixture-old-answer'});await run;
  assert.deepEqual(await pair(p),['build','high']);assert.deepEqual(h.events().filter(e=>e.kind==='chat').map(e=>e.model),['build']);
});
