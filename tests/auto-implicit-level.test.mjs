import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {harness,root} from '../fixtures/acceptance/harness.mjs';
import {rpc,until} from '../fixtures/acceptance/rpc.mjs';
const auto='pi-task-router/auto';
function preferred(h){const f=join(h.agent,'settings.json'),s=JSON.parse(readFileSync(f));s.modelThinkingLevels={'example/latest/review':'medium'};writeFileSync(f,JSON.stringify(s));}
function record(p,h,end,live){return {error:end.messages.at(-1)?.errorMessage,live:[live.model.id,live.thinkingLevel],chat:h.events().filter(e=>e.kind==='chat').map(e=>[e.model,e.thinking,e.task[0].text]), route:p.stderr()};}

test('delay of the router’s own implicit level notification cannot invent an operator edit',async t=>{
  const h=harness(t);preferred(h);
  const p=rpc(t,h,['--model',auto],{extraEnv:{HOLD_LEVEL:'medium'}});
  const run=p.prompt('ordinary auto with delayed notification');
  await until(()=>h.events().some(e=>e.kind==='level-wait'),'earlier observer received the implicit default');
  const end=await run,live=await p.send('get_state');
  await p.send('prompt',{message:'/fixture-release-level'});
  const got=record(p,h,end,live);
  assert.deepEqual(got.chat,[['latest/review','high','ordinary auto with delayed notification']]);
  assert.deepEqual(got.live,['latest/review','high']);assert.match(got.route,/Auto · applied/);
  assert.doesNotMatch(got.route,/your choice kept/);
});

test('a held implicit notification cannot erase a known newer distinct model selection',async t=>{
  const h=harness(t);preferred(h);
  const p=rpc(t,h,['-e',`${root}/fixtures/acceptance/delayed-auth.mjs`,'--model',auto],{extraEnv:{HOLD_LEVEL:'medium'}});
  await p.send('prompt',{message:'/fixture-arm-auth'});const run=p.prompt('do not send stale task');
  await until(()=>h.events().some(e=>e.kind==='auth-wait'),'auth delayed');
  await p.send('set_model',{provider:'example',modelId:'build'});
  const external=await p.send('get_state');assert.deepEqual([external.model.id,external.thinkingLevel],['build','off']);
  await p.send('prompt',{message:'/fixture-release-auth'});
  await until(()=>h.events().some(e=>e.kind==='level-wait'),'earlier observer received the implicit default');
  const end=await run,live=await p.send('get_state');
  await p.send('prompt',{message:'/fixture-release-level'});
  const got=record(p,h,end,live);
  assert.deepEqual(got.chat,[]);assert.deepEqual(got.live,['build','off']);assert.match(got.route,/your choice kept/);
});

test('aborting still rolls back when the implicit notification is held',async t=>{
  const h=harness(t);preferred(h);
  const p=rpc(t,h,['-e',`${root}/fixtures/acceptance/delayed-auth.mjs`,'--model',auto],{extraEnv:{HOLD_LEVEL:'medium'}});
  await p.send('prompt',{message:'/fixture-arm-auth'});const run=p.prompt('abort without an operator selection');
  await until(()=>h.events().some(e=>e.kind==='auth-wait'),'auth delayed');
  const abort=p.send('abort');await p.send('get_state');await p.send('prompt',{message:'/fixture-release-auth'});
  await until(()=>h.events().some(e=>e.kind==='level-wait'),'earlier observer received the implicit default');
  await abort;const end=await run,live=await p.send('get_state');
  await p.send('prompt',{message:'/fixture-release-level'});
  const got=record(p,h,end,live);
  assert.deepEqual(got.chat,[]);assert.deepEqual(got.live,['auto','off']);assert.doesNotMatch(got.route,/your choice kept/);
});

test('an explicit level edit after a held implicit default is not part of the setter',async t=>{
  const h=harness(t);preferred(h);
  const p=rpc(t,h,['--model',auto],{extraEnv:{HOLD_LEVEL:'medium',HOLD_SELECTION:'latest/review'}});
  const run=p.prompt('do not use the routed level');
  await until(()=>['level-wait','select-wait'].every(k=>h.events().some(e=>e.kind===k)),'implicit write complete with both observers held');
  assert.equal((await p.send('get_state')).thinkingLevel,'medium');
  await p.send('set_thinking_level',{level:'low'});
  await p.send('prompt',{message:'/fixture-release-selection'});const end=await run;
  await p.send('prompt',{message:'/fixture-release-level'});
  const got=record(p,h,end,await p.send('get_state'));assert.deepEqual(got.chat,[]);assert.deepEqual(got.live,['latest/review','low']);
  assert.match(got.error,/your choice kept/);
});
