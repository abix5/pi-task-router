import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {rpc} from '../fixtures/acceptance/rpc.mjs';
import {harness} from '../fixtures/acceptance/harness.mjs';
import {registerAuto} from '../src/auto.ts';

test('launcher can select every Pi level on auto',()=>{
  let definition;registerAuto({on(){},registerVirtualModel(def){definition=def;}},()=>assert.fail());
  assert.deepEqual(definition.thinkingLevels,['off','minimal','low','medium','high','xhigh','max']);
});
test('scoped child ignores launcher effort and routes its task file once',t=>{
  const h=harness(t),file=join(h.agent,'task-router.json'),policy=JSON.parse(readFileSync(file));
  delete policy.classifier.apiKeyEnv;policy.classifier.apiKeyFile='~/child.key';
  writeFileSync(join(h.home,'child.key'),'child-fixture-token\n',{mode:0o600});
  policy.aliases.reviewer='fixture/worker';writeFileSync(file,JSON.stringify(policy));
  writeFileSync(join(h.home,'task.md'),'Review this child task.');
  const r=h.run(['--model','pi-task-router/auto','--thinking','high','--models','pi-task-router/auto,fixture/worker','-p','@task.md'],{extraEnv:{TASK_ROUTER_KEY:undefined,CHILD_WORKER:'1',EFFORT_CHOICE:'medium'}});
  const calls=h.events().filter(e=>['decision','chat'].includes(e.kind));
  assert.deepEqual(calls.map(e=>e.kind),['decision','chat']);assert.match(calls[0].task,/Review this child task\./);
  assert.deepEqual([calls[1].provider,calls[1].model,calls[1].thinking],['fixture','worker','medium']);
  assert.match(r.stderr,/requested high ignored/);assert.doesNotMatch(r.stdout+r.stderr+JSON.stringify(h.events()),/child-fixture-token/);
});

const auto='pi-task-router/auto',worker=['example','latest/review','medium'];
const actualPair=state=>[state.model.provider,state.model.id,state.thinkingLevel];
const wire=calls=>calls.filter(e=>e.kind==='chat').map(e=>[e.provider,e.model,e.thinking]);

test('scoped child commits router effort for tool continuation and later prompts',async t=>{
  const h=harness(t),p=rpc(t,h,['--model',auto,'--thinking','high','--models',`${auto},example/latest/review`],{extraEnv:{EFFORT_CHOICE:'medium'}});
  await p.prompt('CALL {"name":"subagent","arguments":{}}');
  assert.deepEqual(actualPair(await p.send('get_state')),worker);
  await p.prompt('second prompt');await p.close();
  const calls=h.events();assert.equal(calls.filter(e=>e.kind==='decision').length,1);
  assert.deepEqual(wire(calls),[worker,worker,worker]);
});

test('saved auto/max reopens, reports max ignored and dispatches at medium',async t=>{
  const h=harness(t);h.run(['-p','create a saved session']);
  const file=h.events().find(e=>e.kind==='start').file,args=['--session',file];
  const p=rpc(t,h,args);await p.send('set_model',{provider:'pi-task-router',modelId:'auto'});
  await p.send('set_thinking_level',{level:'max'});await p.close();
  const offset=h.events().length,q=rpc(t,h,args,{extraEnv:{EFFORT_CHOICE:'medium'}});
  assert.deepEqual(actualPair(await q.send('get_state')),['pi-task-router','auto','max']);
  await q.prompt('after restart');assert.match(q.stderr(),/requested max ignored/);await q.close();
  const calls=h.events().slice(offset);assert.equal(calls.filter(e=>e.kind==='decision').length,1);
  assert.deepEqual(wire(calls),[worker]);
});
