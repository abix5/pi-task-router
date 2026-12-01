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

test('Pi exposes exact supported levels: high is eligible, unsupported max is not clamped',t=>{
  const h=harness(t),file=join(h.agent,'task-router.json');
  const c=JSON.parse(readFileSync(file,'utf8'));
  const preview=()=>h.run(['-p','/route review the same task']).stderr;
  assert.match(preview(),/review → example\/latest\/review · high/);
  c.classes[0].thinking='max';writeFileSync(file,JSON.stringify(c));
  assert.match(preview(),/review → unavailable \(ineligible-target\)/);
  assert.deepEqual(h.events().filter(e=>['decision','setter','chat'].includes(e.kind)).map(e=>e.kind),['decision','decision']);
});
