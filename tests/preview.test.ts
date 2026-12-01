import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeRegistry, offlineHarness } from '../fixtures/offline.ts';
import { parseConfig } from '../src/config.ts';
import taskRouter from '../index.ts';
import type { RouteCommand } from '../index.ts';

const policy = parseConfig({version:1, classifier:{protocol:'pi-registry',ref:'example/decider',timeoutMs:1000,maxTaskChars:40},
  classes:[{id:'review',description:'review a change',target:'example/latest/review'}],
  onFailure:{interactive:'ask',unattended:'block',maxUserRetries:1}});

function setup(child = false) {
  const h = offlineHarness('review');
  const commands = new Map<string, RouteCommand>();
  const notices: string[] = [];
  let loads = 0;
  const ctx = {model:{provider:'example',id:'parent'}, hasUI:true, ui:{notify:(text:string) => { notices.push(text); }},
    modelRegistry:{...fakeRegistry([{provider:'example',id:'latest/review',api:'mock',authenticated:true}]),
      findOfType:() => ({}), classify:async (_model:unknown, input:{state:{task:string};questions:{class:{criteria:Record<string,string>}}}, opts:{signal:AbortSignal}) => {
        const choice = await h.at('existing-parent','preview').classifier({task:input.state.task,criteria:input.questions.class.criteria},opts.signal);
        return {stopReason:'stop',answers:{class:{type:'choice',choice}}};
      }}};
  const previous = process.env.PI_HERDR_AGENTS_SESSION;
  if (child) process.env.PI_HERDR_AGENTS_SESSION = 'child'; else delete process.env.PI_HERDR_AGENTS_SESSION;
  try { taskRouter({...h.pi, registerCommand:(name:string,cmd:RouteCommand) => commands.set(name,cmd)}, async () => { loads++; return policy; }); }
  finally { if (previous === undefined) delete process.env.PI_HERDR_AGENTS_SESSION; else process.env.PI_HERDR_AGENTS_SESSION = previous; }
  return {h,commands,ctx,notices,loads:() => loads};
}

test('only /route: an existing session previews class and exact ID, without dispatch or a model switch', async () => {
  const {h, commands, ctx, notices, loads} = setup();
  assert.deepEqual([...commands.keys()], ['route']);
  assert.equal(loads(), 0);
  await commands.get('route')!.handler('review this migration',ctx);
  assert.match(notices.join('\n'), /\breview\b.*example\/latest\/review/);
  assert.deepEqual(h.events.map(e => e.kind), ['decision']);
  assert.equal(h.currentModel(), 'example/parent');
});
test('empty preview explains usage without even loading settings', async () => {
  const {h,commands,ctx,notices,loads} = setup();
  await commands.get('route')!.handler('  ',ctx);
  assert.match(notices.join('\n'), /Usage: \/route <task>/);
  assert.equal(loads(), 0); assert.deepEqual(h.events, []);
});
test('a marked child has no decision command', () => {
  const {commands,loads} = setup(true); assert.equal(commands.size, 0); assert.equal(loads(), 0);
});
