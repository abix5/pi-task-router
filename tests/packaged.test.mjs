import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync,spawnSync} from 'node:child_process';
import {harness,root} from '../fixtures/acceptance/harness.mjs';

test('packed manifest loads in isolated Pi: preview without Herdr, same policy with Herdr',t=>{
  const dir=mkdtempSync(join(tmpdir(),'router-pack-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const env={PATH:process.env.PATH,HOME:dir,npm_config_cache:join(dir,'cache')};
  const [pkg]=JSON.parse(execFileSync('npm',['pack','--offline','--ignore-scripts','--json','--pack-destination',dir],{cwd:root,env,encoding:'utf8'}));
  const h=harness(t,{tarball:join(dir,pkg.filename)});
  const preview=h.run(['-p','/route review this migration']);
  assert.match(preview.stderr,/Preview: review → example\/latest\/review/);
  assert.deepEqual(h.events().filter(e=>['decision','chat','pane'].includes(e.kind)).map(e=>e.kind),['decision']);
  const offset=h.events().length;
  h.run(['-p','CALL '+JSON.stringify({name:'subagent',arguments:{name:'packaged',model:'auto',task:'review this migration',fork:false}})],{host:h.herdr(),extraEnv:{PAIR:'ok'}});
  const events=h.events().slice(offset);
  assert.deepEqual(events.filter(e=>['decision','host','pane','launch'].includes(e.kind)||e.kind==='chat'&&e.role==='child').map(e=>[e.role,e.kind,e.model]),[
    ['parent','decision',undefined],['parent','host','example/latest/review'],['parent','pane',undefined],['parent','launch',undefined],['child','chat','latest/review'],['child','chat','latest/review']]);
});
test('print-mode failed preview emits a reason on stderr, no stdout or work, and exits zero',t=>{
  const h=harness(t);unlinkSync(join(h.agent,'task-router.json'));
  const spec=h.cliArgs(['-p','/route Review this migration']);
  const run=spawnSync(process.execPath,spec.args,{...spec.options,timeout:10000});
  assert.equal(run.status,0);assert.equal(run.stdout,'');assert.match(run.stderr,/Extension error \(command:route\): Route blocked: config/);
  assert.equal(h.events().some(e=>['decision','chat','host','pane','launch'].includes(e.kind)),false);
});
