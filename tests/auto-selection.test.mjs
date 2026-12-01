import {test} from 'node:test';
import assert from 'node:assert/strict';
import {harness} from '../fixtures/acceptance/harness.mjs';
import {rpc} from '../fixtures/acceptance/rpc.mjs';

const auto={provider:'pi-task-router',modelId:'auto'};
test('Pi exposes qualified auto at launch and by selection; neither dispatches',async t=>{
  const h=harness(t), p=rpc(t,h,['--model','pi-task-router/auto']);
  assert.equal((await p.send('get_state')).model.provider,auto.provider);
  await p.send('prompt',{message:'/fixture-noop'});
  assert.deepEqual(h.events().map(e=>e.kind),['start','noop']);
  await p.send('set_model',{provider:'example',modelId:'build'});
  await p.send('set_model',auto);
  await p.send('set_model',{provider:'example',modelId:'build'});
  await p.prompt('stay concrete');
  assert.deepEqual(h.events().filter(e=>['decision','chat'].includes(e.kind)).map(e=>[e.kind,e.model]),[['chat','build']]);
});

import {root} from '../fixtures/acceptance/harness.mjs';
import {until} from '../fixtures/acceptance/rpc.mjs';
const probe=['-e',`${root}/fixtures/acceptance/guard-probe.ts`,'--model','pi-task-router/auto'];
test('handled input cannot authorize a non-user turn; overlapping inputs cannot cross-wire tasks',async t=>{
  const h=harness(t), p=rpc(t,h,probe,{adapter:false});
  await p.send('prompt',{message:'dismiss'});
  await p.send('prompt',{message:'/fixture-custom'});
  await until(()=>p.events.some(e=>e.type==='agent_end'),'custom turn ended');
  const held=p.send('prompt',{message:'held'});
  await until(()=>h.events().some(e=>e.kind==='held'),'first input in preflight');
  await p.prompt('replacement');
  await p.send('prompt',{message:'/fixture-release'});await held;
  await until(()=>p.events.filter(e=>e.type==='agent_end').length>=3,'both runs ended');
  assert.deepEqual(h.events().filter(e=>e.kind==='chat').map(e=>e.model),['build']);
  await p.prompt('fresh');
  assert.deepEqual(h.events().filter(e=>e.kind==='guard').map(e=>e.text),['replacement','fresh']);
});
test('preview on auto and restoring its selection do not claim a worker request',async t=>{
  const h=harness(t), p=rpc(t,h);
  await p.prompt('persist');
  await p.send('set_model',auto);
  await p.send('prompt',{message:'/route preview-only'});
  const {sessionFile}=await p.send('get_state');await p.close();
  const q=rpc(t,h,['--session',sessionFile]);
  assert.equal((await q.send('get_state')).model.provider,auto.provider);
  assert.deepEqual(h.events().filter(e=>e.kind==='decision').map(e=>e.task),['preview-only']);
  assert.deepEqual(h.events().filter(e=>e.kind==='chat').map(e=>e.model),['parent']);
});
test('changing away and back invalidates a request still in preflight',async t=>{
  const h=harness(t), p=rpc(t,h,probe,{adapter:false});
  const held=p.send('prompt',{message:'held'});await until(()=>h.events().some(e=>e.kind==='held'),'captured');
  await p.send('set_model',{provider:'example',modelId:'build'});await p.send('set_model',auto);
  await p.send('prompt',{message:'/fixture-release'});await held;
  await until(()=>p.events.some(e=>e.type==='agent_end'),'stale run ended');
  assert.deepEqual(h.events().filter(e=>['guard','chat'].includes(e.kind)),[]);
});

for(const first of ['older-text','newer-text'])test(`superseded preflight, ${first} released first: classifier and stream both see only newer text`,async t=>{
  const h=harness(t),p=rpc(t,h,['-e',`${root}/fixtures/acceptance/held-inputs.mjs`,'--model','pi-task-router/auto']);
  const prompts={};
  for(const text of ['older-text','newer-text']){
    prompts[text]=p.send('prompt',{message:text});
    await until(()=>h.events().some(e=>e.kind==='held' && e.text===text),`preflight: ${text}`);
  }
  let runs=0;
  for(const text of [first,first==='older-text'?'newer-text':'older-text']){
    await p.send('prompt',{message:'/fixture-release '+text});await prompts[text];runs++;
    await until(()=>p.events.filter(e=>e.type==='agent_end').length>=runs,`ended ${text}`);
    if(runs===1 && first==='older-text')assert.deepEqual(h.events().filter(e=>e.kind==='chat'||e.kind==='decision'),[]);
  }
  assert.deepEqual(h.events().filter(e=>e.kind==='decision'||e.kind==='chat').map(e=>[e.kind,e.kind==='decision'?e.task:e.task[0].text]),[['decision','newer-text'],['chat','newer-text']]);
});
