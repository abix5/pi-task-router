import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,unlinkSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync,spawnSync} from 'node:child_process';
import {harness,root} from '../fixtures/acceptance/harness.mjs';

test('packed manifest loads in isolated Pi: preview with no spawn integration',t=>{
  const dir=mkdtempSync(join(tmpdir(),'router-pack-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const env={PATH:process.env.PATH,HOME:dir,npm_config_cache:join(dir,'cache')};
  const [pkg]=JSON.parse(execFileSync('npm',['pack','--offline','--ignore-scripts','--json','--pack-destination',dir],{cwd:root,env,encoding:'utf8'}));
  const h=harness(t,{tarball:join(dir,pkg.filename)});
  const preview=h.run(['-p','/route review this migration']);
  assert.match(preview.stderr,/Preview: review → example\/latest\/review/);
  assert.deepEqual(h.events().filter(e=>['decision','chat','pane'].includes(e.kind)).map(e=>e.kind),['decision']);
  for (const model of ['example/build','auto']) {
    const offset=h.events().length;
    const args={task:'do not route this',model};
    h.run(['-p','CALL '+JSON.stringify({name:'subagent',arguments:args})]);
    const events=h.events().slice(offset);
    assert.deepEqual(events.filter(e=>e.kind==='unrelatedSpawn').map(e=>e.args),[args]);
    assert.ok(!events.some(e=>['decision','setter'].includes(e.kind)));
  }
});
test('print-mode failed preview emits a reason on stderr, no stdout or work, and exits zero',t=>{
  const h=harness(t);unlinkSync(join(h.agent,'task-router.json'));
  const spec=h.cliArgs(['-p','/route Review this migration']);
  const run=spawnSync(process.execPath,spec.args,{...spec.options,timeout:10000});
  assert.equal(run.status,0);assert.equal(run.stdout,'');assert.match(run.stderr,/Extension error \(command:route\): Route blocked: config/);
  assert.equal(h.events().some(e=>['decision','chat','host','pane','launch'].includes(e.kind)),false);
});

test('Pi exposes exact supported levels: configured clamp is visible before a worker; no eligible level fails closed',t=>{
  const h=harness(t),file=join(h.agent,'task-router.json');
  const c=JSON.parse(readFileSync(file,'utf8'));
  const preview=(choice='high')=>h.run(['-p','/route review the same task'],{extraEnv:{EFFORT_CHOICE:choice}}).stderr;
  assert.match(preview(),/review → example\/latest\/review · high/);
  c.effort={levels:['high','max'],thresholds:[0.5]};writeFileSync(file,JSON.stringify(c));
  assert.match(preview('max'),/clamp: max → high/);
  c.effort={levels:['max'],thresholds:[]};writeFileSync(file,JSON.stringify(c));
  assert.match(preview('max'),/review → unavailable \(ineligible-target\)/);
  assert.deepEqual(h.events().filter(e=>['decision','setter','chat'].includes(e.kind)).map(e=>e.kind),['decision','decision','decision']);
});

import {rpc} from '../fixtures/acceptance/rpc.mjs';
test('packed extension: both MIT notices, real tool and command, standalone and generic launcher auto',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'router-pack-auto-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const [pkg]=JSON.parse(execFileSync('npm',['pack','--offline','--ignore-scripts','--json','--pack-destination',dir],{cwd:root,env:{PATH:process.env.PATH,HOME:dir,npm_config_cache:join(dir,'cache')},encoding:'utf8'}));
  const files=pkg.files.map(f=>f.path);
  // Relative links from the npm README must point into the installed package.
  for(const [,link] of readFileSync(join(root,'README.md'),'utf8').matchAll(/\]\(([^)#]+)\)/g))
    if(!/^https?:/.test(link))assert.ok(files.includes(link),`not packed: ${link}`);
  for(const name of ['MODEL-ROUTER-LICENSE','PI-LICENSE'])assert.ok(files.includes(`notices/${name}`));
  const h=harness(t,{tarball:join(dir,pkg.filename)}),opts={extraEnv:{NO_SPAWNER:'1'}};
  const args=['--model','pi-task-router/auto'];
  h.run([...args,'-p','standalone'],opts);
  const p=rpc(t,h,args,opts);
  assert.ok((await p.send('get_available_models')).models.some(m=>m.provider==='pi-task-router'&&m.id==='auto'));
  assert.ok((await p.send('get_commands')).commands.some(c=>c.name==='route'));
  await p.prompt('launched by generic caller');await p.prompt('later concrete');
  assert.deepEqual(h.events().filter(e=>e.kind==='decision').map(e=>e.task),['standalone','launched by generic caller']);
  assert.deepEqual(h.events().filter(e=>e.kind==='chat').map(e=>[e.provider,e.model,e.thinking,e.task[0].text]),
    ['standalone','launched by generic caller','later concrete'].map(s=>['example','latest/review','high',s]));
  await p.prompt('CALL '+JSON.stringify({name:'route_task',arguments:{task:'tool smoke'}}));
  const r=h.events().find(e=>e.kind==='result'&&e.tool==='route_task');assert.equal(JSON.parse(r.text).target.model,'example/latest/review');
  assert.deepEqual(p.invalidStdout,[]);assert.ok(!h.events().some(e=>e.kind==='unrelatedSpawn'));
});

test('auto discloses a configured effort clamp before the physical stream',t=>{
  const h=harness(t),file=join(h.agent,'task-router.json'),c=JSON.parse(readFileSync(file));
  c.effort={levels:['high','max'],thresholds:[0.5]};writeFileSync(file,JSON.stringify(c));
  const p=h.run(['--model','pi-task-router/auto','-p','review'],{extraEnv:{EFFORT_CHOICE:'max',TRACE_CLAMP:'1'}});
  assert.match(p.stderr,/Auto · applied:.*clamp: max → high/);
  assert.deepEqual(h.events().filter(e=>['decision','clamp','chat'].includes(e.kind)).map(e=>[e.kind,e.thinking]),
    [['decision',undefined],['clamp',undefined],['chat','high']]);
});

// Unlike the small registry fixtures above, this consumer uses the installed starter
// and fake providers at the IDs it actually declares.
for(const npmInstall of [true,false])test(`public ${npmInstall?'tarball':'directory'} install: discover, route, restart with stale quota and preserve the concrete pin`,async t=>{
  const dir=mkdtempSync(join(tmpdir(),'router-consumer-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const [pkg]=JSON.parse(execFileSync('npm',['pack','--offline','--ignore-scripts','--json','--pack-destination',dir],{cwd:root,env:{PATH:process.env.PATH,HOME:dir,npm_config_cache:join(dir,'cache')},encoding:'utf8'}));
  const h=harness(t,{tarball:join(dir,pkg.filename),fresh:true,npmInstall}),auto=['--model','pi-task-router/auto'];
  const opts=sample=>({extraEnv:{BRIDGE_SAMPLE:sample,PI_PROXY_KEY:'fixture',PUBLIC_WORKERS:'1',NO_SPAWNER:'1',TRACE_AUTO:'1'}});
  assert.ok(!h.cliArgs([]).args.includes('-e'));
  // Exercise first launch from the installed package, not the checkout.
  const active=join(h.agent,'task-router.json'),example=join(h.agent,'task-router.example.json');
  h.tty('example-hint',[],opts('under'));
  assert.deepEqual(readFileSync(example),readFileSync(join(root,'examples/task-router.json')));
  const policy=JSON.parse(readFileSync(example));assert.deepEqual(policy.quota,{enabled:false});
  Object.assign(policy.classifier,{endpoint:'https://classifier.example/v1/systemone',model:'decider'});
  writeFileSync(active,JSON.stringify(policy));
  assert.match(h.run(['-p','/route first preview'],opts('under')).stderr,/Preview: review → openai\/gpt-6.2-sol/);
  assert.deepEqual(h.events().map(e=>e.kind).filter(k=>['decision','quota','chat'].includes(k)),['decision']);
  assert.ok(h.run(['-p','/route init'],opts('under')).stderr.includes(example));
  policy.quota=JSON.parse(readFileSync(join(root,'examples/cliproxyapi-quota.json')));writeFileSync(active,JSON.stringify(policy));
  const p=rpc(t,h,auto,opts('under'));
  assert.ok((await p.send('get_available_models')).models.some(m=>m.provider==='pi-task-router'&&m.id==='auto'));
  assert.ok((await p.send('get_commands')).commands.some(c=>c.name==='route'));
  await p.prompt('primary');await p.prompt('CALL '+JSON.stringify({name:'route_task',arguments:{task:'tool smoke'}}));
  const tool=h.events().find(e=>e.kind==='result'&&e.tool==='route_task');assert.ok(tool,JSON.stringify({trace:h.events(),stderr:p.stderr(),end:p.events.findLast(e=>e.type==='agent_end')?.messages?.at(-1)?.errorMessage}));assert.equal(JSON.parse(tool.text).chosenRole,'primary');await p.close();
  const q=rpc(t,h,auto,opts('over'));await q.prompt('over budget');assert.match(q.stderr(),/openai over daily budget/);
  const {sessionFile}=await q.send('get_state');await q.close();
  const restored=rpc(t,h,['--session',sessionFile],opts('stale'));
  const state=await restored.send('get_state');assert.deepEqual([state.model.provider,state.model.id,state.thinkingLevel],['anthropic','claude-opus-5-5','high']);
  await restored.prompt('still pinned');await restored.send('set_model',{provider:'pi-task-router',modelId:'auto'});await restored.prompt('stale decision');
  assert.match(restored.stderr(),/openai budget hold: last known/);await restored.close();
  const unavail=h.run([...auto,'--models','anthropic/claude-opus-5-5,pi-task-router/auto','-p','unavailable'],opts('under'));assert.match(unavail.stderr,/primary unavailable/);
  const chats=h.events().filter(e=>e.kind==='chat' && ['primary','over budget','still pinned','stale decision','unavailable'].includes(e.task[0].text));
  assert.deepEqual(chats.map(e=>[e.task[0].text,e.provider,e.model,e.thinking]),['primary','over budget','still pinned','stale decision','unavailable'].map((s,i)=>[s,i?'anthropic':'openai',i?'claude-opus-5-5':'gpt-6.2-sol','high']));
  assert.deepEqual(h.events().filter(e=>e.kind==='decision').map(e=>e.task),['first preview','primary','tool smoke','over budget','stale decision','unavailable']);
  assert.deepEqual(h.events().filter(e=>e.kind==='quota').map(e=>e.provider),Array(4).fill('codex'));
  h.tty('auto-turns',[],opts('stale')); // driver waits for the rendered applied card
});
