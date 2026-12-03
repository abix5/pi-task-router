import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {enableBudget,bridgeEnv} from '../fixtures/acceptance/budget.mjs';
import {harness,root} from '../fixtures/acceptance/harness.mjs';
import {rpc,until} from '../fixtures/acceptance/rpc.mjs';
const args=['-e',`${root}/fixtures/acceptance/held-quota.mjs`,'--model','pi-task-router/auto'];
const command=(p,cmd)=>p.send('prompt',{message:'/fixture-'+cmd});
const pair=async p=>{const s=await p.send('get_state');return [s.model.provider,s.model.id,s.thinkingLevel];};
const policies=h=>join(h.agent,'task-router-account-state.json');
for(const [sample,id] of [['under','latest/review'],['over','build']]){
  const opts={extraEnv:{...bridgeEnv,BRIDGE_SAMPLE:sample,HOLD_SELECTION:id,TRACE_AUTO:'1',TRACE_SETTER_END:'1'}};
  test(`${sample}: slow quota remains locked; partial ${id} switch rolls back before the observer returns`,async t=>{
    const h=harness(t);enableBudget(h);const p=rpc(t,h,args,opts),run=p.prompt('abort after quota');
    await until(()=>h.events().some(e=>e.kind==='quota-wait'),'quota awaiting release');
    await assert.rejects(p.send('set_model',{provider:'example',modelId:'parent'}),/wait or press Esc/i);
    await command(p,'release-quota');await until(()=>h.events().some(e=>e.kind==='select-wait'),'physical setter pending');
    assert.equal((await pair(p))[1],id);await p.send('abort');await run;assert.deepEqual(await pair(p),['pi-task-router','auto','off']);
    await p.send('set_model',{provider:'example',modelId:'parent'});
    const before=(await p.send('get_entries')).entries,state=readFileSync(policies(h));
    await command(p,'release-selection');await until(()=>h.events().some(e=>e.kind==='setter-returned'),'late observer complete');
    assert.deepEqual((await p.send('get_entries')).entries,before);assert.deepEqual(readFileSync(policies(h)),state);
    assert.deepEqual(await pair(p),['example','parent','off']);assert.deepEqual(h.events().filter(e=>e.kind==='chat'),[]);
    assert.deepEqual(p.stderr().split('\n').filter(l=>l.startsWith('Auto ·')).map(l=>l.split(':')[0]),['Auto · failed']);
  });
  test(`${sample}: actual Esc while quota is pending discards the late sample and leaves later selection intact`,t=>{
    const h=harness(t);enableBudget(h);h.tty('quota-esc',args,opts);
    assert.equal(existsSync(policies(h)),false);const events=h.events();assert.deepEqual(events.filter(e=>e.kind==='current').map(e=>[e.model,e.level]),[['auto','off'],['parent','off']]);
    assert.deepEqual(events.filter(e=>['setter','chat'].includes(e.kind)),[]);
    const entries=readFileSync(events.find(e=>e.kind==='start').file,'utf8').trim().split('\n').map(JSON.parse);
    assert.deepEqual(entries.filter(e=>e.customType==='pi-task-router:report').map(e=>e.data.status),['failed']);
  });
  test(`${sample}: quota completing beyond the monotonic deadline cannot write state, report success, or dispatch`,async t=>{
    const h=harness(t);enableBudget(h);const p=rpc(t,h,args,{extraEnv:{...opts.extraEnv,EXPIRE_QUOTA:'1'}}),run=p.prompt('expire while reading');
    await until(()=>h.events().some(e=>e.kind==='quota-wait'),'quota pending');await command(p,'release-quota');
    const end=await run;assert.match(end.messages.at(-1).errorMessage,/routing deadline expired/);
    assert.equal(existsSync(policies(h)),false);assert.deepEqual(await pair(p),['pi-task-router','auto','off']);
    assert.deepEqual(h.events().filter(e=>['setter','chat'].includes(e.kind)),[]);
    assert.deepEqual(p.stderr().split('\n').filter(l=>l.startsWith('Auto ·')).map(l=>l.split(':')[0]),['Auto · failed']);
  });
}
