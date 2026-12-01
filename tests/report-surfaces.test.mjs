import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from '../fixtures/acceptance/harness.mjs';
import {rpc,until} from '../fixtures/acceptance/rpc.mjs';
const call='CALL '+JSON.stringify({name:'route_task',arguments:{task:'inspect'}});
const entries=file=>readFileSync(file,'utf8').trimEnd().split('\n').map(s=>JSON.parse(s));
const reports=file=>entries(file).filter(e=>e.type==='custom' && e.customType==='pi-task-router:report');
function checkLine(stderr,label){
  const lines=stderr.trimEnd().split('\n');assert.equal(lines.length,1,stderr);
  assert.match(lines[0],new RegExp(`^${label}: review → example/latest/review · high.*review=1.*build=0.*why=Evaluate.*decider · system-one · \\d+ ms$`));
}
test('80-column session renders a durable preview on arrival and reopen, not as model context',t=>{
  const h=harness(t);h.run(['-p','seed']);const file=h.events()[0].file;
  h.tty('preview-card',['--session',file]);assert.equal(reports(file).length,1);assert.equal(reports(file)[0].data.mode,'preview');
  h.tty('saved-card',['--session',file]);h.run(['--session',file,'-p','continue']);
  assert.equal(reports(file).length,1);assert.equal(h.events().filter(e=>e.kind==='decision').length,1);
  assert.deepEqual(h.events().filter(e=>e.kind==='chat').map(e=>[e.model,e.reportInContext]),[['parent',false],['parent',false]]);
});
test('interactive tool renders in its own result, without an extra custom entry',t=>{
  const h=harness(t);h.run(['-p','seed']);const file=h.events()[0].file;
  h.tty('tool-card',['--session',file]);assert.deepEqual(reports(file),[]);
  assert.equal(h.events().filter(e=>e.kind==='decision').length,1);
});
for(const mode of ['text','json'])test(`unattended ${mode} keeps reports off stdout`,t=>{
  const h=harness(t);for(const [input,label] of [['/route inspect','Preview'],[call,'Advice']]){
    const {stdout,stderr}=h.run(['--mode',mode,'-p',input]);checkLine(stderr,label);
    if(mode==='text')assert.equal(stdout.trim(),input===call?'ok':'');
    else for(const line of stdout.trim().split('\n').filter(Boolean))JSON.parse(line);
  }
  assert.deepEqual(h.events().filter(e=>['decision','chat','setter','unrelatedSpawn'].includes(e.kind)).map(e=>e.kind),['decision','chat','decision','chat']);
  const r=JSON.parse(h.events().find(e=>e.kind==='reply').text);assert.equal(r.target.thinking,'high');assert.equal(r.mode,'advice');
});
test('RPC with UI plumbing: normal frames and one stderr summary per decision',async t=>{
  const h=harness(t),p=rpc(t,h);await p.send('prompt',{message:'/route inspect'});
  await until(()=>p.stderr().includes('\n'),'preview stderr');checkLine(p.stderr(),'Preview');await p.prompt(call);
  const lines=p.stderr().trimEnd().split('\n');assert.equal(lines.length,2);checkLine(lines[1],'Advice');assert.deepEqual(p.invalidStdout,[]);
  assert.ok(p.events.some(e=>e.type==='tool_execution_end' && e.toolName==='route_task' && e.result.details.target.thinking==='high'));
  assert.ok(!p.events.some(e=>e.type==='extension_ui_request'));await p.close();
});
