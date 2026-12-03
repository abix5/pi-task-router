import {test} from 'node:test';
import assert from 'node:assert/strict';
import {harness} from '../fixtures/acceptance/harness.mjs';
import {rpc,until} from '../fixtures/acceptance/rpc.mjs';
for(const method of ['steer','follow_up'])test(`${method} during auto cannot enter Pi's unidentifiable streaming queue`,async t=>{
  const h=harness(t),p=rpc(t,h,[],{extraEnv:{HOLD_PHYSICAL:'1'}});
  await p.send('prompt',{message:'hold physical'});await until(()=>h.events().some(e=>e.kind==='stream-wait'),'stream held');
  await p.send('set_model',{provider:'pi-task-router',modelId:'auto'});
  const result=await p.send(method,{message:'private queued task'});
  await p.send('set_model',{provider:'example',modelId:'build'});
  await p.send('prompt',{message:'/fixture-release-stream'});await until(()=>p.events.some(e=>e.type==='agent_end'),'stream completed');
  assert.equal(result.disposition,'handled');assert.match(p.stderr(),/not queued.*submit.*after/i);
  assert.deepEqual(h.events().filter(e=>e.kind==='chat').map(e=>e.task[0].text),['hold physical']);
  assert.deepEqual(h.events().filter(e=>e.kind==='decision'),[]);
  await p.send('set_model',{provider:'pi-task-router',modelId:'auto'});await p.prompt('fresh after streaming');
  assert.deepEqual(h.events().filter(e=>e.kind==='decision').map(e=>e.task),['fresh after streaming']);
});
