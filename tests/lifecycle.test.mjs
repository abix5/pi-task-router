import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {harness} from '../fixtures/acceptance/harness.mjs';
import {rpc} from '../fixtures/acceptance/rpc.mjs';

function counts(events,chat=[]) {
  assert.deepEqual(events.filter(e=>['decision','setter','launch'].includes(e.kind)),[]);
  assert.deepEqual(events.filter(e=>e.kind==='chat').map(e=>e.model),chat);
}
test('plain interactive pi, /new and /reload do not route', t=>{
  const h=harness(t);h.tty('plain',[]);
  assert.deepEqual(h.events().filter(e=>e.kind==='start').map(e=>e.reason),['startup','new','reload']);counts(h.events());
});
test('CLI restore flags open the exact persisted fixture without routing',async t=>{
  const h=harness(t),id=randomUUID();
  h.run(['--session-id',id,'-p','picker-fixture']);
  for(const flags of [['-c'],['--continue'],['--session',h.events()[0].file],['--session-id',id],['--resume']]) {
    const offset=h.events().length;
    if(flags[0]==='--resume')h.tty('resume',[...flags,'-p','/fixture-noop']);
    else h.run([...flags,'-p','/fixture-noop']);
    const events=h.events().slice(offset);
    assert.equal(events.find(e=>e.kind==='start').id,id);assert.ok(events.some(e=>e.kind==='noop'));counts(events);
  }
});
test('restarting the same requested session ID before first flush does not route',async t=>{
  const h=harness(t),id=randomUUID();
  for(let i=0;i<2;i++){
    const p=rpc(t,h,['--session-id',id]);const state=await p.send('get_state');
    assert.equal(state.sessionId,id);assert.equal(state.messageCount,0); assert.ok(!existsSync(state.sessionFile));await p.close();
  }
  assert.equal(h.events().filter(e=>e.kind==='start').length,2);counts(h.events());
});
test('CLI pin, RPC prompts, manual model selection, rewind and fork do not route',async t=>{
  const h=harness(t),p=rpc(t,h,['--model','example/build']);
  await p.prompt('first'); await p.send('set_model',{provider:'example',modelId:'latest/review'}); await p.prompt('second');
  const entries=(await p.send('get_entries')).entries;
  const firstAssistant=entries.find(e=>e.message?.role==='assistant').id;
  await p.send('prompt',{message:'/fixture-rewind '+firstAssistant});
  const tree=h.events().find(e=>e.kind==='tree');assert.equal(tree.leaf,firstAssistant);assert.notEqual(tree.old,tree.leaf);
  const forkAt=(await p.send('get_fork_messages')).messages[0].entryId;
  const fork=await p.send('fork',{entryId:forkAt});assert.equal(fork.cancelled,false);
  assert.ok(h.events().some(e=>e.kind==='start'&&e.reason==='fork'));counts(h.events(),['build','latest/review']);
});
