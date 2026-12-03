import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {harness} from '../fixtures/acceptance/harness.mjs';

for (const failure of ['500','redirect','missing-effort','choice-only']) test(`native Pi registry transport: ${failure} blocks after one POST`,t=>{
  const h=harness(t),file=join(h.agent,'task-router.json'),config=JSON.parse(readFileSync(file));
  config.classifier={protocol:'pi-registry',ref:'typesafe/jev-latest',timeoutMs:8000,maxTaskChars:1000};writeFileSync(file,JSON.stringify(config));
  const spec=h.cliArgs(['-p','/route Review this migration'],{extraEnv:{NATIVE_CLASSIFIER:failure}});
  const run=spawnSync(process.execPath,spec.args,{...spec.options,timeout:12000});
  assert.deepEqual(h.events().filter(e=>e.kind==='decision').map(e=>[e.task,e.redirect]),[['Review this migration','error']]);
  assert.equal(h.events().some(e=>e.kind==='followedRedirect'||e.kind==='chat'),false);assert.match(run.stderr,/Route blocked: unavailable/);
});
