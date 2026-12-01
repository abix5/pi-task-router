import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {harness} from '../fixtures/acceptance/harness.mjs';
import {rpc,until} from '../fixtures/acceptance/rpc.mjs';
const task='Review this migration';
const auto='CALL '+JSON.stringify({name:'subagent',arguments:{name:'review',task,model:'auto',fork:false}});
for (const mode of ['ok','fail']) test(`parent decision → Herdr pin → child first and later turns (${mode})`,async t=>{
  const h=harness(t),parent=rpc(t,h,[],{host:h.herdr(),extraEnv:{PAIR:mode}});
  await parent.prompt(auto);
  const evidence=h.events();
  assert.deepEqual(evidence.filter(e=>['decision','host','pane','launch','setter'].includes(e.kind)||e.role==='child'&&e.kind==='chat').map(e=>[e.role,e.kind,e.model??e.task]),[
    ['parent','decision',task],['parent','host','example/latest/review'],['parent','pane',undefined],['parent','launch',undefined],['child','chat','latest/review'],['child','chat','latest/review']],JSON.stringify(evidence));
  const ledger=await until(()=>readdirSync(h.agent,{recursive:true}).find(p=>p.endsWith('/outcomes.jsonl')),'Herdr outcome ledger');
  const outcomes=readFileSync(join(h.agent,ledger),'utf8').trim().split('\n').map(s=>JSON.parse(s));
  assert.equal(outcomes.length,1); assert.equal(outcomes[0].model,'example/latest/review');
  assert.equal(outcomes[0].outcome,mode==='fail'?'failed':'completed');
  assert.equal(outcomes[0].requestedModel,'example/latest/review');
  assert.equal(h.events().filter(e=>e.kind==='pane').length,1);
  await parent.close();
});
test('unresolved auto without router cannot launch a default child',t=>{
  const h=harness(t);h.run(['-p',auto],{adapter:false,host:h.herdr()});
  const events=h.events();assert.deepEqual(events.filter(e=>['decision','host','pane','launch'].includes(e.kind)).map(e=>[e.kind,e.model]),[['host','auto']],JSON.stringify(events));
  const result=events.find(e=>e.kind==='result');assert.ok(result.error); assert.match(result.text,/auto/i);
});
