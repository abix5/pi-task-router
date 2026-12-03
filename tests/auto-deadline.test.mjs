import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
import {harness,root} from '../fixtures/acceptance/harness.mjs';
import {rpc,until} from '../fixtures/acceptance/rpc.mjs';
for(const type of ['intime','late-ordinary','late-stalled-loop'])test(`valid classifier result: ${type}`,async t=>{
  const h=harness(t),stock=process.env.ROUTER_TEST_FULL_CLOCK==='1' && type==='late-stalled-loop';
  const file=join(h.agent,'task-router.json'),c=JSON.parse(readFileSync(file));c.classifier.timeoutMs=120_000;writeFileSync(file,JSON.stringify(c));
  const p=rpc(t,h,['-e',`${root}/fixtures/acceptance/late-classifier.mjs`,...(stock?[]:['-e',`${root}/fixtures/acceptance/short-deadline.mjs`]),'--model','pi-task-router/auto'],{adapter:stock,extraEnv:{LATE_CLOCK:type,...(stock?{FULL_CLOCK:'1'}:{})}});
  await p.send('prompt',{message:'valid task for the overall limit'});
  const end=await until(()=>p.events.find(e=>e.type==='agent_end'),'settled overall routing window',stock?67_000:10_000);
  const done=await until(()=>h.events().find(e=>e.kind==='classifier-return'),'fake valid response actually completed');
  const chats=h.events().filter(e=>e.kind==='chat').map(e=>[e.model,e.thinking,e.task[0].text]);
  const state=await p.send('get_state');

  assert.equal(h.events().filter(e=>e.kind==='decision').length,1);assert.ok(!p.events.some(e=>e.type==='auto_retry_start'));
  if(type==='intime'){assert.deepEqual(chats,[['latest/review','high','valid task for the overall limit']]);return;}
  if(type==='late-stalled-loop'){assert.ok(done.elapsed>=(stock?60_000:600));assert.equal(done.aborted,false,'valid response before timer callback');}
  assert.match(p.stderr(),/Auto · failed.*routing deadline expired.*decider · system-one/);assert.doesNotMatch(p.stderr(),/Auto · applied/);
  assert.deepEqual(chats,[]);assert.match(end.messages.at(-1)?.errorMessage??'',/routing deadline expired/);
  assert.deepEqual([state.model.id,state.thinkingLevel],['auto','off']);
});

for(const stage of ['auth','model','level'])test(`elapsed deadline at ${stage} boundary cannot release a pair or success report`,async t=>{
  const h=harness(t),p=rpc(t,h,['-e',`${root}/fixtures/acceptance/late-writes.mjs`,'-e',`${root}/fixtures/acceptance/short-deadline.mjs`,'--model','pi-task-router/auto'],{adapter:false,extraEnv:{STALL_WRITE:stage}});
  const end=await p.prompt('do not dispatch');assert.match(end.messages.at(-1).errorMessage,/routing deadline expired/);
  const state=await p.send('get_state');assert.deepEqual([state.model.id,state.thinkingLevel],['auto','off']);
  const entries=(await p.send('get_entries')).entries;
  assert.equal(entries.some(e=>e.type==='model_change' && e.modelId==='latest/review'),stage!=='auth');
  assert.equal(entries.some(e=>e.type==='thinking_level_change' && e.thinkingLevel==='high'),stage==='level');
  assert.equal(entries.filter(e=>e.type==='model_change').at(-1).modelId,'auto');
  assert.deepEqual(h.events().filter(e=>e.kind==='chat'),[]);assert.ok(!p.events.some(e=>e.type==='auto_retry_start'));
  assert.deepEqual(p.stderr().split('\n').filter(l=>l.startsWith('Auto')).map(l=>l.split(':')[0]),['Auto · failed']);
});
