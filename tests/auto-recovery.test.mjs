import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {harness} from '../fixtures/acceptance/harness.mjs';
import {rpc} from '../fixtures/acceptance/rpc.mjs';
const args=['--model','pi-task-router/auto'];
function policy(h,edit){const f=join(h.agent,'task-router.json'),c=JSON.parse(readFileSync(f));edit(c);writeFileSync(f,JSON.stringify(c));}
const unavailable=c=>{c.classes[0].target='example/absent';};
const lines=text=>text.trim().split('\n').filter(l=>l.startsWith('Auto'));
for(const mode of ['text','json','rpc'])test(`${mode}: timeout yields one stderr decision, failed run, no worker or dialog`,async t=>{
  const h=harness(t),opts={extraEnv:{CLASSIFIER_STALL:'1'}};
  policy(h,c=>{c.classifier.timeoutMs=75;});let stderr;
  if(mode==='rpc'){
    const p=rpc(t,h,args,opts);const end=await p.prompt('timeout');stderr=p.stderr();
    assert.match(end.messages.at(-1).errorMessage,/classifier deadline expired/);assert.deepEqual(p.invalidStdout,[]);
    assert.ok(!p.events.some(e=>e.type==='extension_ui_request'));
  }else{
    const cli=h.cliArgs([...args,'-p','--mode',mode,'timeout'],opts),r=spawnSync(process.execPath,cli.args,{...cli.options,timeout:10000});stderr=r.stderr;
    if(mode==='text'){assert.equal(r.status,1);assert.equal(r.stdout,'');}
    else{const events=r.stdout.trim().split('\n').map(l=>JSON.parse(l));assert.match(events.find(e=>e.type==='agent_end').messages.at(-1).errorMessage,/classifier deadline expired/);}
  }
  assert.equal(lines(stderr).length,1);assert.match(lines(stderr)[0],/timeout/);
  assert.deepEqual(h.events().filter(e=>['decision','setter','chat'].includes(e.kind)).map(e=>e.kind),['decision']);
});
test('no automatic runner-up; a new RPC prompt on auto makes a new decision',async t=>{
  const h=harness(t);policy(h,unavailable);const p=rpc(t,h,args);
  const failed=await p.prompt('old');assert.match(failed.messages.at(-1).errorMessage,/unavailable/);
  policy(h,c=>{c.classes[0].target='reviewer';});await p.prompt('new');
  assert.deepEqual(h.events().filter(e=>e.kind==='decision').map(e=>e.task),['old','new']);
  assert.deepEqual(h.events().filter(e=>e.kind==='chat').map(e=>e.task[0].text),['new']);assert.equal(lines(p.stderr()).length,2);
});
for(const mode of ['pick','timeout-pick','cancel','none'])test(`interactive ${mode}: exactly one final report`,t=>{
  const h=harness(t),stalled=mode==='timeout-pick';
  policy(h,c=>{unavailable(c);if(mode==='none')c.classes[1].target='example/missing';if(stalled)c.classifier.timeoutMs=75;});
  h.tty(`recovery-${stalled?'pick':mode}`,args,{extraEnv:{REASONING_BUILD:'1',TRACE_AUTO:'1',...(stalled?{CLASSIFIER_STALL:'1'}:{})}});
  const events=h.events(),picked=mode==='pick'||stalled;
  assert.deepEqual(events.filter(e=>e.kind==='chat').map(e=>[e.model,e.thinking]),picked?[['build',stalled?'medium':'high']]:[]);
  assert.equal(events.filter(e=>e.kind==='decision').length,1);
  const reports=readFileSync(events.find(e=>e.kind==='start').file,'utf8').trim().split('\n').map(l=>JSON.parse(l)).filter(e=>e.customType==='pi-task-router:report').map(e=>e.data);
  assert.equal(reports.length,1);const [r]=reports;assert.equal(r.status,picked?'picked':'failed');
  if(picked)assert.deepEqual(r.picked,{classId:'build',model:'example/build',thinking:stalled?'medium':'high'});
  if(stalled){assert.equal(r.ok,false);assert.equal(r.reason,'timeout');assert.equal(r.evidence,undefined);}
  else{assert.equal(r.classId,'review');assert.deepEqual(r.evidence.byClass,{review:1,build:0});assert.equal(r.target,null);}
});

import {root} from '../fixtures/acceptance/harness.mjs';
import {until} from '../fixtures/acceptance/rpc.mjs';
for(const expired of [true,false])test(`an ${expired?'expired':'invalidated'} operator dialog cannot release a late answer`,async t=>{
  const h=harness(t);policy(h,unavailable);
  const p=rpc(t,h,[...args,'-e',`${root}/fixtures/acceptance/delayed-dialog.mjs`],{adapter:false,extraEnv:{REASONING_BUILD:'1',...(expired?{SHORT_DIALOG:'1'}:{})}});
  await p.send('prompt',{message:'old question'});await until(()=>h.events().some(e=>e.kind==='dialog'),'awaiting pick');
  if(!expired){const previous=(await p.send('get_state')).sessionId;await p.send('new_session');assert.notEqual((await p.send('get_state')).sessionId,previous);} else await until(()=>p.events.some(e=>e.type==='agent_end'),'dialog deadline');
  await p.send('prompt',{message:'/fixture-old-answer'});
  if(expired){const end=p.events.find(e=>e.type==='agent_end');assert.equal(end.messages.at(-1).stopReason,'error');}
  assert.deepEqual(h.events().filter(e=>e.kind==='chat'),[]);
});

test('stock Pi cannot retry a failed auto prompt on a newly selected worker',async t=>{
  const h=harness(t);policy(h,c=>{c.classifier.timeoutMs=75;});
  const p=rpc(t,h,args,{extraEnv:{CLASSIFIER_STALL:'1'}});
  await p.send('prompt',{message:'must not replay'});
  await until(()=>p.events.some(e=>['auto_retry_start','agent_end'].includes(e.type)),'retry or terminal event');
  await p.send('set_model',{provider:'example',modelId:'build'});
  if(p.events.some(e=>e.type==='auto_retry_start'))await until(()=>p.events.some(e=>e.type==='auto_retry_end'),'retry finished');
  assert.deepEqual(h.events().filter(e=>e.kind==='chat'),[]);
  assert.ok(!p.events.some(e=>e.type==='auto_retry_start'));
  assert.match(p.events.findLast(e=>e.type==='agent_end').messages.at(-1).errorMessage,/classifier deadline expired/);
  assert.match(p.stderr(),/timeout/);
});

import {enableBudget,bridgeEnv} from '../fixtures/acceptance/budget.mjs';
test('budget-selected substitute missing: no unattended fallback to the still-eligible primary',async t=>{
  const h=harness(t);enableBudget(h,'example/absent');
  const p=rpc(t,h,args,{extraEnv:bridgeEnv}),end=await p.prompt('must not fall back');
  assert.match(end.messages.at(-1).errorMessage,/substitute unavailable/);
  assert.equal(lines(p.stderr()).length,1);assert.ok(!p.events.some(e=>['extension_ui_request','auto_retry_start'].includes(e.type)));
  assert.deepEqual(h.events().filter(e=>['decision','quota','chat','setter'].includes(e.kind)).map(e=>e.kind),['decision','quota']);
});
test('interactive recovery can explicitly pick a substitute-only pair from another row',t=>{
  const h=harness(t);policy(h,c=>{unavailable(c);c.classes[1].target='example/absent';c.classes[1].substitute='example/build';});
  h.tty('recovery-pick',args,{extraEnv:{REASONING_BUILD:'1',TRACE_AUTO:'1'}});
  const events=h.events(),reports=readFileSync(events.find(e=>e.kind==='start').file,'utf8').trim().split('\n').map(JSON.parse).filter(e=>e.customType==='pi-task-router:report');
  assert.equal(reports.length,1);const {data}=reports[0];
  assert.deepEqual([data.status,data.classId,data.effort,data.target,data.picked],['picked','review','high',null,{classId:'build',model:'example/build',thinking:'high'}]);
  assert.deepEqual(events.filter(e=>e.kind==='chat').map(e=>[e.model,e.thinking]),[['build','high']]);
});
