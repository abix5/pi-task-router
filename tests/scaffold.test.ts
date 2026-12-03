import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect } from 'node:net';
import { offlineHarness } from '../fixtures/offline.ts';

test('loading without configuration or Herdr is inert', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'task-router-'));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    rmSync(dir, {recursive: true, force: true});
  });
  const h = offlineHarness();
  const { default: load } = await import(new URL(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).pi.extensions[0], new URL('../', import.meta.url)).href);
  await load({...h.pi, registerVirtualModel() {}, on() {}, registerCommand() {},registerTool() {},appendEntry() {},registerEntryRenderer() {}},async()=>({visibleWidth:()=>0,wrapTextWithAnsi:()=>[]}));
  assert.deepEqual(h.events, []);
  assert.equal(h.currentModel(), 'example/parent');
});

test('offline harness records ordered, attributable calls, not just totals', async () => {
  const h = offlineHarness();
  const parent = h.at('parent-1', 'call-4');
  const child = h.at('child-1', 'call-4');
  parent.chat('parent', 'example/parent');
  await parent.classifier({task: 'test', criteria: {build: 'write'}}, AbortSignal.timeout(1000));
  child.chat('worker', 'example/build');
  assert.deepEqual(h.events.map(e => [e.sessionId, e.callId, e.kind]), [
    ['parent-1', 'call-4', 'parent'], ['parent-1', 'call-4', 'decision'], ['child-1', 'call-4', 'worker'],
  ]);
  assert.equal(h.count('worker'), 1);
});

test('test processes reject both fetch and socket transports before connecting', async () => {
  await assert.rejects(fetch('https://unreachable.invalid'), /network disabled/);
  assert.throws(() => connect(443, 'unreachable.invalid'), /network disabled/);
});
