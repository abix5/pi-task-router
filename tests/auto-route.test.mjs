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

import {readFileSync,writeFileSync} from 'node:fs';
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
test('a later explicit selection must survive an in-flight router setter auth check',async t=>{
  const h=harness(t), p=rpc(t,h,['-e',`${root}/fixtures/acceptance/delayed-auth.mjs`,'--model',auto]);
  await p.send('prompt',{message:'/fixture-arm-auth'});
  const run=p.prompt('review during auth');
  await until(()=>h.events().some(e=>e.kind==='auth-wait'),'router awaiting physical credentials');
  await p.send('set_model',{provider:'example',modelId:'build'});
  assert.equal((await p.send('get_state')).model.id,'build');
  await p.send('prompt',{message:'/fixture-release-auth'});
  const ended=await run;
  assert.equal(ended.messages.at(-1).stopReason,'error');
  assert.equal(h.events().filter(e=>e.kind==='decision').length,1);
  assert.deepEqual(h.events().filter(e=>e.kind==='chat'),[]);
  assert.equal((await p.send('get_state')).model.id,'build','router overwrote the newer explicit selection');
  assert.match(p.stderr(),/selection changed during routing; your choice kept/);
  await p.prompt('next on my selection');
  assert.deepEqual(h.events().filter(e=>e.kind==='chat').map(e=>[e.model,e.thinking,e.task[0].text]),[['build','off','next on my selection']]);
});

test('newer explicit model AND nondefault level survive a delayed setter',async t=>{
  const h=harness(t),file=join(h.agent,'task-router.json'),c=JSON.parse(readFileSync(file));
  Object.assign(c.classes[0],{target:'example/build',thinking:'off'});writeFileSync(file,JSON.stringify(c));
  const p=rpc(t,h,['-e',`${root}/fixtures/acceptance/delayed-auth.mjs`,'--model',auto]);
  await p.send('prompt',{message:'/fixture-arm-auth'});const run=p.prompt('stale task');
  await until(()=>h.events().some(e=>e.kind==='auth-wait'),'auth check');
  await p.send('set_model',{provider:'example',modelId:'latest/review'});
  await p.send('set_thinking_level',{level:'low'});
  await p.send('prompt',{message:'/fixture-release-auth'});await run;
  const state=await p.send('get_state');assert.deepEqual([state.model.id,state.thinkingLevel],['latest/review','low']);
  assert.deepEqual(h.events().filter(e=>e.kind==='chat'),[]);
});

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

test('a newer live pair wins even while an earlier model_select observer delays notification',async t=>{
  const h=harness(t),file=join(h.agent,'task-router.json'),c=JSON.parse(readFileSync(file));Object.assign(c.classes[0],{target:'example/build',thinking:'off'});writeFileSync(file,JSON.stringify(c));
  const p=rpc(t,h,['-e',`${root}/fixtures/acceptance/delayed-auth.mjs`,'--model',auto],{extraEnv:{HOLD_SELECTION:'latest/review'}});
  await p.send('prompt',{message:'/fixture-arm-auth'});const run=p.prompt('do not send stale task');
  await until(()=>h.events().some(e=>e.kind==='auth-wait'),'router awaiting credentials');
  const selection=p.send('set_model',{provider:'example',modelId:'latest/review'});
  await until(()=>h.events().some(e=>e.kind==='select-wait'),'live model, observer delayed');
  assert.equal((await p.send('get_state')).model.id,'latest/review');await p.send('set_thinking_level',{level:'low'});
  await p.send('prompt',{message:'/fixture-release-auth'});const ended=await run;
  await p.send('prompt',{message:'/fixture-release-selection'});await selection;
  assert.equal(ended.messages.at(-1).stopReason,'error');assert.deepEqual(h.events().filter(e=>e.kind==='chat'),[]);
  const state=await p.send('get_state');assert.deepEqual([state.model.id,state.thinkingLevel],['latest/review','low']);
});

test('concurrent writes to the identical ID without provable provenance fail closed',async t=>{
  const h=harness(t),p=rpc(t,h,['-e',`${root}/fixtures/acceptance/delayed-auth.mjs`,'--model',auto]);
  await p.send('prompt',{message:'/fixture-arm-auth'});const run=p.prompt('ambiguous commit');
  await until(()=>h.events().some(e=>e.kind==='auth-wait'),'auth held');
  await p.send('set_model',{provider:'example',modelId:'latest/review'});
  await p.send('prompt',{message:'/fixture-release-auth'});const ended=await run;
  assert.match(ended.messages.at(-1).errorMessage,/check your model and thinking level/);
  assert.deepEqual(h.events().filter(e=>e.kind==='chat'),[]);assert.doesNotMatch(p.stderr(),/your choice kept/);
});

for(const holdLevel of [false,true])test(`thinking-only edit wins while router model observer waits (level observer held: ${holdLevel})`,async t=>{
  const h=harness(t),p=rpc(t,h,['--model',auto],{extraEnv:{HOLD_SELECTION:'latest/review',...(holdLevel?{HOLD_LEVEL:'low'}:{})}});
  const run=p.prompt('must not dispatch at the router level');
  await until(()=>h.events().some(e=>e.kind==='select-wait'),'router model is live');
  assert.equal((await p.send('get_state')).model.id,'latest/review');
  await p.send('set_thinking_level',{level:'low'});
  if(holdLevel)await until(()=>h.events().some(e=>e.kind==='level-wait'),'earlier thinking observer held');
  assert.equal((await p.send('get_state')).thinkingLevel,'low');
  await p.send('prompt',{message:'/fixture-release-selection'});const ended=await run;
  if(holdLevel)await p.send('prompt',{message:'/fixture-release-level'});
  assert.match(ended.messages.at(-1).errorMessage??'',/selection changed during routing; your choice kept/);
  assert.deepEqual(h.events().filter(e=>e.kind==='chat'),[]);
  const s=await p.send('get_state');assert.deepEqual([s.model.id,s.thinkingLevel],['latest/review','low']);
  const entries=(await p.send('get_entries')).entries;
  assert.equal(entries.filter(e=>e.type==='thinking_level_change').at(-1).thinkingLevel,'low');
  assert.match(p.stderr(),/Auto · failed.*your choice kept/);
  await p.prompt('fresh on my level');
  assert.deepEqual(h.events().filter(e=>e.kind==='decision').map(e=>e.task),['must not dispatch at the router level']);
  assert.deepEqual(h.events().filter(e=>e.kind==='chat').map(e=>[e.task[0].text,e.thinking]),[['fresh on my level','low']]);
});

test('Pi’s per-model switch default is not an operator edit; a later edit back to that default is',async t=>{
  const h=harness(t),file=join(h.agent,'settings.json'),settings=JSON.parse(readFileSync(file));
  settings.modelThinkingLevels={'example/latest/review':'medium'};writeFileSync(file,JSON.stringify(settings));
  const p=rpc(t,h,['--model',auto]);await p.prompt('ordinary switch');await p.close();
  assert.deepEqual(h.events().filter(e=>e.kind==='chat').map(e=>e.thinking),['high']);
  const offset=h.events().length,q=rpc(t,h,['--model',auto],{extraEnv:{HOLD_SELECTION:'latest/review'}});
  const run=q.prompt('no worker after explicit level changes');await until(()=>h.events().some(e=>e.kind==='select-wait'),'model observer held');
  assert.equal((await q.send('get_state')).thinkingLevel,'medium');
  for(const level of ['low','medium'])await q.send('set_thinking_level',{level});
  await q.send('prompt',{message:'/fixture-release-selection'});const ended=await run;
  assert.match(ended.messages.at(-1).errorMessage,/your choice kept/);
  assert.equal((await q.send('get_state')).thinkingLevel,'medium');assert.deepEqual(h.events().slice(offset).filter(e=>e.kind==='chat'),[]);
});
