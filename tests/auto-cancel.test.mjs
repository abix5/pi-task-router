import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {harness,root} from '../fixtures/acceptance/harness.mjs';
import {rpc,until} from '../fixtures/acceptance/rpc.mjs';
const auto=['--model','pi-task-router/auto'];
const pair=async p=>{const s=await p.send('get_state');return [s.model.id,s.thinkingLevel];};
const journal=async p=>(await p.send('get_entries')).entries.filter(e=>['model_change','thinking_level_change'].includes(e.type));
for(const hold of ['auth','observer'])test(`RPC abort settles and unlocks before ${hold} completes; late completion cannot write`,async t=>{
  const h=harness(t),auth=hold==='auth',p=rpc(t,h,[...(auth?['-e',`${root}/fixtures/acceptance/delayed-auth.mjs`]:[]),...auto],{extraEnv:{TRACE_SETTER_END:'1',...(!auth?{HOLD_SELECTION:'latest/review',HOLD_RESTORE:'1'}:{})}});
  const settings=()=>readFileSync(join(h.agent,'settings.json'),'utf8'),before=settings();
  if(auth)await p.send('prompt',{message:'/fixture-arm-auth'});
  const run=p.prompt('cancel while the setter is waiting');await until(()=>h.events().some(e=>e.kind===(auth?'auth-wait':'select-wait')),'setter suspended');
  let done=false;const abort=p.send('abort').then(()=>{done=true;});let entries;
  try{
    await until(()=>done && p.events.some(e=>e.type==='agent_end'),'settled before release',1500);
    if(!auth)assert.ok(h.events().some(e=>e.kind==='restore-wait'),'rollback observer is still held');
    assert.deepEqual(await pair(p),['auto','off']);assert.equal((await journal(p)).filter(e=>e.type==='model_change').at(-1).modelId,'auto');
    await p.send('set_model',{provider:'example',modelId:'build'});entries=await journal(p);
  }finally{await p.send('prompt',{message:auth?'/fixture-release-auth':'/fixture-release-selection'});await abort;await run;if(!auth)await p.send('prompt',{message:'/fixture-release-restore'});}
  await until(()=>h.events().some(e=>e.kind==='setter-returned'),'abandoned setter finished');
  assert.deepEqual(await pair(p),['build','off']);assert.deepEqual(await journal(p),entries);assert.equal(settings(),before);
  assert.deepEqual(h.events().filter(e=>e.kind==='chat'),[]);
});
test('real Esc restores auto and permits /model before the blocked model observer returns',t=>{
  const h=harness(t);h.tty('cancel-before-release',auto,{extraEnv:{HOLD_SELECTION:'latest/review',TRACE_AUTO:'1',TRACE_SETTER_END:'1'}});
  const events=h.events();assert.deepEqual(events.find(e=>e.kind==='current'),{kind:'current',model:'auto',level:'off'});
  assert.deepEqual(events.filter(e=>e.kind==='chat'),[]);
  const saved=readFileSync(events.find(e=>e.kind==='start').file,'utf8').trim().split('\n').map(l=>JSON.parse(l));
  assert.equal(saved.filter(e=>e.type==='model_change').at(-1).modelId,'build');
});

for(const hold of ['auth','observer'])test(`hard deadline restores and unlocks without ${hold} or explicit abort`,async t=>{
  const h=harness(t),auth=hold==='auth',p=rpc(t,h,['-e',`${root}/fixtures/acceptance/short-deadline.mjs`,...(auth?['-e',`${root}/fixtures/acceptance/delayed-auth.mjs`]:[]),...auto],{adapter:false,extraEnv:auth?{}:{HOLD_SELECTION:'latest/review'}});
  if(auth)await p.send('prompt',{message:'/fixture-arm-auth'});
  const run=p.prompt('expire in the setter');await until(()=>h.events().some(e=>e.kind===(auth?'auth-wait':'select-wait')),'setter suspended');
  try{
    const end=await until(()=>p.events.find(e=>e.type==='agent_end'),'settled at overall deadline',2000);
    assert.match(end.messages.at(-1).errorMessage,/routing deadline expired/);assert.match(p.stderr(),/Auto · failed.*routing deadline expired/);
    assert.deepEqual(await pair(p),['auto','off']);await p.send('set_model',{provider:'example',modelId:'build'});
  }finally{await p.send('prompt',{message:auth?'/fixture-release-auth':'/fixture-release-selection'});await run;}
  assert.deepEqual(await pair(p),['build','off']);assert.deepEqual(h.events().filter(e=>e.kind==='chat'),[]);assert.ok(!p.events.some(e=>e.type==='auto_retry_start'));
});
