import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {harness} from '../fixtures/acceptance/harness.mjs';
import {rpc} from '../fixtures/acceptance/rpc.mjs';
const auto=['--model','pi-task-router/auto'];
const calls=e=>e.filter(e=>e.kind==='decision'||e.kind==='chat').map(e=>e.kind==='decision'?['decision',e.task]:[e.model,e.thinking,e.task[0].text]);
const worker=text=>['latest/review','high',text];
const opted=text=>[['decision',text],worker(text)];
const entries=file=>readFileSync(file,'utf8').trim().split('\n').map(l=>JSON.parse(l));
function saved(h){h.run([...auto,'-p','picker-fixture']);const file=h.events().findLast(e=>e.kind==='start').file;
  const branch=entries(file);assert.deepEqual(branch.filter(e=>e.type==='model_change').map(e=>e.provider+'/'+e.modelId),['pi-task-router/auto','example/latest/review']);
  assert.equal(branch.filter(e=>e.type==='thinking_level_change').at(-1).thinkingLevel,'high');return file;}
test('continued, explicit file, and resume picker send the next prompt on the persisted concrete pair',async t=>{
  const h=harness(t),file=saved(h);
  for(const flags of [['-c'],['--session',file],['--resume']]){
    const offset=h.events().length;
    if(flags[0]==='--resume')h.tty('resume-prompt',[...flags,'-p','after reopen']);
    else{const p=rpc(t,h,flags);const state=await p.send('get_state');assert.deepEqual([state.model.id,state.thinkingLevel],['latest/review','high']);assert.deepEqual(calls(h.events().slice(offset)),[]);await p.prompt('after reopen');await p.close();}
    assert.deepEqual(calls(h.events().slice(offset)),[worker('after reopen')]);
  }
});
test('restored auto and explicit auto override use new text only, not the saved task',async t=>{
  const h=harness(t),file=saved(h);
  const p=rpc(t,h,['--session',file]);await p.send('set_model',{provider:'pi-task-router',modelId:'auto'});await p.close();
  for(const flags of [[],auto]){
    const offset=h.events().length,q=rpc(t,h,['--session',file,...flags]);const state=await q.send('get_state');
    assert.equal(state.model.provider,'pi-task-router');assert.deepEqual(calls(h.events().slice(offset)),[]);
    await q.prompt('new only');await q.close();assert.deepEqual(calls(h.events().slice(offset)),opted('new only'));
  }
});
for(const beforeAuto of [false,true])test(`fork before ${beforeAuto?'auto':'concrete'} user turn follows its branch point`,async t=>{
  const h=harness(t),file=saved(h),p=rpc(t,h,['--session',file]);
  if(beforeAuto)await p.send('set_model',{provider:'pi-task-router',modelId:'auto'});
  await p.prompt('fork point');const msg=(await p.send('get_fork_messages')).messages.at(-1),offset=h.events().length;
  const fork=await p.send('fork',{entryId:msg.entryId});assert.equal(fork.cancelled,false);
  const state=await p.send('get_state');assert.notEqual(state.sessionFile,file);assert.deepEqual(calls(h.events().slice(offset)),[]);
  assert.equal(state.model.id,beforeAuto?'auto':'latest/review');await p.prompt('after fork');
  assert.deepEqual(calls(h.events().slice(offset)),beforeAuto?opted('after fork'):[worker('after fork')]);
});
test('unflushed auto selection is not persisted; missing saved worker uses Pi fallback without classification',async t=>{
  const h=harness(t),id=randomUUID(),p=rpc(t,h,[...auto,'--session-id',id]);
  const empty=await p.send('get_state');assert.equal(empty.model.id,'auto');assert.ok(!existsSync(empty.sessionFile));await p.close();
  const q=rpc(t,h,['--session-id',id]);assert.equal((await q.send('get_state')).model.id,'parent');await q.prompt('fresh default');await q.close();assert.deepEqual(calls(h.events()),[['parent','off','fresh default']]);
  const file=saved(h),offset=h.events().length,r=rpc(t,h,['--session',file],{extraEnv:{MISSING_WORKER:'1'}});
  assert.equal((await r.send('get_state')).model.id,'parent');await r.prompt('fallback');assert.deepEqual(calls(h.events().slice(offset)),[['parent','off','fallback']]);
});
