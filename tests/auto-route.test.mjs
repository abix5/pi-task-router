import {test} from 'node:test';
import assert from 'node:assert/strict';
import {harness} from '../fixtures/acceptance/harness.mjs';
const auto='pi-task-router/auto';
test('CLI delivers the same user message once at the recommended physical level',t=>{
  const h=harness(t),r=h.run(['--model',auto,'-p','review first']);
  const calls=h.events().filter(e=>['decision','chat'].includes(e.kind));
  assert.deepEqual(calls.map(e=>e.kind),['decision','chat']);
  assert.equal(calls[0].task,'review first');
  assert.deepEqual([calls[1].provider,calls[1].model,calls[1].thinking],['example','latest/review','high']);
  assert.deepEqual(calls[1].task,[{type:'text',text:'review first'}]);
  assert.match(r.stderr,/Auto · applied/);assert.equal(r.stdout.trim(),'ok');
});

import {readFileSync} from 'node:fs';
import {join} from 'node:path';
test('real /model in a multi-turn TUI: two selections, two applied cards, no default change',t=>{
  const h=harness(t),settings=()=>JSON.parse(readFileSync(join(h.agent,'settings.json')));
  const before=settings();
  h.tty('auto-turns',[],{extraEnv:{TRACE_AUTO:'1'}});
  const events=h.events(), calls=events.filter(e=>['decision','chat'].includes(e.kind));
  assert.deepEqual(calls.map(e=>e.kind==='decision'?`classify ${e.task}`:`${e.model} ${e.thinking} ${e.task[0].text}`),[
    'parent off first concrete','parent off second concrete','classify first auto','latest/review high first auto',
    'latest/review high still concrete','classify second auto','latest/review high second auto']);
  assert.equal(settings().defaultModel,before.defaultModel);assert.equal(settings().defaultThinkingLevel,before.defaultThinkingLevel);
  const entries=readFileSync(events.find(e=>e.kind==='start').file,'utf8').trim().split('\n').map(l=>JSON.parse(l));
  assert.deepEqual(entries.filter(e=>e.customType==='pi-task-router:report').map(e=>e.data.status),['applied','applied']);
});

import {root} from '../fixtures/acceptance/harness.mjs';
import {rpc,until} from '../fixtures/acceptance/rpc.mjs';
for(const fault of ['reject','clamp','scope'])test(`unverified setter (${fault}) cannot release the physical request`,async t=>{
  const h=harness(t),p=rpc(t,h,['--model',auto],{extraEnv:{SETTER_FAULT:fault}});
  const end=await p.prompt('routed task');assert.equal(end.messages.at(-1).stopReason,'error');
  assert.deepEqual(h.events().filter(e=>['decision','chat'].includes(e.kind)).map(e=>e.kind),['decision']);
  const state=await p.send('get_state');assert.deepEqual([state.model.id,state.thinkingLevel],['auto','off']);
  const saved=(await p.send('get_entries')).entries;assert.equal(saved.filter(e=>e.type==='model_change').at(-1).modelId,'auto');
});

test('abort during auth restores the saved auto pair and a fresh task routes normally',async t=>{
  const h=harness(t),p=rpc(t,h,['-e',`${root}/fixtures/acceptance/delayed-auth.mjs`,'--model',auto]);
  const before=await p.send('get_state');
  await p.send('prompt',{message:'/fixture-arm-auth'});const run=p.prompt('abort while checking auth');
  await until(()=>h.events().some(e=>e.kind==='auth-wait'),'router awaiting credentials');
  const abort=p.send('abort');await p.send('get_state');await p.send('prompt',{message:'/fixture-release-auth'});await abort;await run;
  const state=await p.send('get_state');assert.deepEqual([state.model.provider,state.model.id,state.thinkingLevel],[before.model.provider,before.model.id,before.thinkingLevel]);
  assert.deepEqual(h.events().filter(e=>e.kind==='chat'),[]);
  const saved=readFileSync(state.sessionFile,'utf8').trim().split('\n').map(l=>JSON.parse(l));assert.equal(saved.filter(e=>e.type==='model_change').at(-1).modelId,'auto');
  await p.prompt('fresh after abort');assert.deepEqual(h.events().filter(e=>e.kind==='decision').map(e=>e.task),['abort while checking auth','fresh after abort']);
  assert.deepEqual(h.events().filter(e=>e.kind==='chat').map(e=>[e.task[0].text,e.thinking]),[['fresh after abort','high']]);
});

import {enableBudget,bridgeEnv} from '../fixtures/acceptance/budget.mjs';
test('budget substitute receives the original message and selected level on CLI launch and repeated /model selections',t=>{
  const h=harness(t);enableBudget(h);
  const opts={extraEnv:{...bridgeEnv,TRACE_AUTO:'1'}},settings=()=>JSON.parse(readFileSync(join(h.agent,'settings.json'))),before=settings();
  const r=h.run(['--model',auto,'-p','launch'],opts);
  assert.match(r.stderr,/Auto · applied:.*example\/build · high.*over daily budget/);
  h.tty('auto-turns',[],opts);
  const events=h.events(),trace=events.filter(e=>['decision','quota','chat'].includes(e.kind));
  assert.deepEqual(trace.map(e=>e.kind==='chat'?[e.model,e.thinking,e.task[0].text]:[e.kind,e.task??e.model]),[
    ['decision','launch'],['quota','latest/review'],['build','high','launch'],
    ['parent','off','first concrete'],['parent','off','second concrete'],
    ['decision','first auto'],['quota','latest/review'],['build','high','first auto'],['build','high','still concrete'],
    ['decision','second auto'],['quota','latest/review'],['build','high','second auto']]);
  const reports=readFileSync(events.findLast(e=>e.kind==='start').file,'utf8').trim().split('\n').map(JSON.parse).filter(e=>e.customType==='pi-task-router:report');
  assert.deepEqual(reports.map(e=>[e.data.status,e.data.chosenRole,e.data.effective]),Array(2).fill(['applied','substitute','high']));
  for(const key of ['defaultProvider','defaultModel','defaultThinkingLevel'])assert.equal(settings()[key],before[key]);
});
