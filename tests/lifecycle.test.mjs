import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {harness} from '../fixtures/acceptance/harness.mjs';
import {rpc,until} from '../fixtures/acceptance/rpc.mjs';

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

const call=(name,args)=>'CALL '+JSON.stringify({name,arguments:args});
test('explicit child pin and subagent_resume reuse one saved session without routing',async t=>{
  const h=harness(t),p=rpc(t,h,[],{host:h.herdr(),extraEnv:{PAIR:'explicit'}});
  await p.prompt(call('subagent',{name:'pinned',task:'first',fork:false,model:'example/build'}));
  const start=h.events().find(e=>e.kind==='start'&&e.role==='child'); assert.ok(start);
  await p.prompt(call('subagent_resume',{sessionPath:start.file,message:'second'}));
  const events=h.events();assert.match(events.find(e=>e.kind==='result'&&e.tool==='subagent_resume').text,/resumed/);
  assert.deepEqual(events.filter(e=>e.kind==='start'&&e.role==='child').map(e=>e.id),[start.id,start.id]);
  assert.deepEqual(events.filter(e=>e.kind==='chat'&&e.role==='child').map(e=>e.model),['build','build']);
  assert.deepEqual(events.filter(e=>['decision','setter'].includes(e.kind)),[]);
});
test('a resumed Herdr child cannot classify even if preview is requested',async t=>{
  const h=harness(t),host=h.herdr();
  h.run(['-p',call('subagent',{name:'pinned',task:'first',fork:false,model:'example/build'})],{host,extraEnv:{PAIR:'explicit'}});
  const saved=h.events().find(e=>e.kind==='start'&&e.role==='child');
  h.run(['-p',call('subagent_resume',{sessionPath:saved.file,autoExit:false})],{host,extraEnv:{CAPTURE_CHILD:'1'}});
  const launch=h.events().find(e=>e.kind==='childInvocation');assert.ok(launch);
  const child=rpc(t,h,launch.args,{extraEnv:launch.env});
  assert.equal((await child.send('get_state')).sessionId,saved.id);
  const {commands}=await child.send('get_commands');
  if(commands.some(cmd=>cmd.name==='route')) await child.send('prompt',{message:'/route review resumed child'});
  assert.deepEqual(h.events().filter(e=>e.kind==='decision'),[], 'a child must not classify');
  assert.ok(!commands.some(cmd=>cmd.name==='route'), 'a child must not register the preview');
});

test('subagent_send reuses the same live persistent specialist and model',async t=>{
  const h=harness(t),p=rpc(t,h,[],{host:h.herdr(),extraEnv:{CAPTURE_CHILD:'1'}});
  await p.prompt(call('subagent',{name:'specialist',task:'first request',model:'example/build',fork:false,persistent:true}));
  const launch=h.events().find(e=>e.kind==='childInvocation');assert.ok(launch);
  const args=launch.args.slice(),input=args.pop();assert.ok(input.startsWith('@'));
  const child=rpc(t,h,args,{extraEnv:launch.env});await child.prompt(readFileSync(input.slice(1),'utf8'));
  await until(()=>p.events.some(e=>e.type==='message_end' && e.message?.role==='custom' && e.message.content.includes('is idle and accepting subagent_send')),'parent sees idle specialist');
  await p.prompt(call('subagent_send',{name:'specialist',message:'second request'}));
  assert.match(h.events().find(e=>e.kind==='result'&&e.tool==='subagent_send').text,/dispatched/);
  await until(()=>child.events.filter(e=>e.type==='agent_end').length===2,'second specialist run');
  const events=h.events();assert.equal(events.filter(e=>e.kind==='pane').length,1);
  assert.equal(events.filter(e=>e.kind==='start'&&e.role==='child').length,1);
  assert.deepEqual(events.filter(e=>e.kind==='chat'&&e.role==='child').map(e=>e.model),['build','build']);
  assert.deepEqual(events.filter(e=>['decision','setter'].includes(e.kind)),[]);
});
