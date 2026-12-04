import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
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
