import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {root} from './harness.mjs';

// Keep the real bridge contract; only its provider mapping and response are fixtures.
export function enableBudget(h,substitute='example/build') {
  const file=join(h.agent,'task-router.json'),c=JSON.parse(readFileSync(file));
  c.quota=JSON.parse(readFileSync(join(root,'examples/task-router.json'))).quota;
  c.quota.source.providers={example:'claude'};c.quota.source.sessionPrefixes={example:'claude:'};c.quota.source.timeoutMs=30000;
  c.classes[0].substitute=substitute;
  writeFileSync(file,JSON.stringify(c));
}
export const bridgeEnv={PI_PROXY_KEY:'fixture',REASONING_BUILD:'1',BRIDGE_SAMPLE:'over'};
