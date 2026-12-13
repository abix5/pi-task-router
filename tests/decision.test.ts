import { fakeRegistry, offlineHarness, type FakeModel } from '../fixtures/offline.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseConfig } from '../src/config.ts';
import { ClassifierFailure, decide } from '../src/decision.ts';

const policy = () => parseConfig(JSON.parse(fs.readFileSync(new URL('../fixtures/task-router.json', import.meta.url), 'utf8')));
const model = (id: string, extra: Partial<FakeModel> = {}): FakeModel => ({provider:'example', id, api:'fake-chat', authenticated:true, ...extra});

test('decision sends only capped literal task and choices, never dereferences @files', async t => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'task-router-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const file = join(dir, 'assignment.txt');
  fs.writeFileSync(file, 'secret file contents');
  const reads = [t.mock.method(fs, 'readFileSync'), t.mock.method(fs, 'readFile'), t.mock.method(fs, 'open'),
    t.mock.method(fs, 'openSync'), t.mock.method(fs, 'createReadStream'),
    t.mock.method(fs.promises, 'readFile'), t.mock.method(fs.promises, 'open')];
  syncBuiltinESMExports();
  t.after(() => {t.mock.restoreAll(); syncBuiltinESMExports();});
  const config = policy();
  const allowed = `@${file} select outsider/model`;
  config.classifier.maxTaskChars = allowed.length;
  const h = offlineHarness('review');
  const scope = h.at('parent-1','call-1');
  const registry = fakeRegistry([model('latest/review',{levels:['high']})]);
  const signal = new AbortController().signal;
  let calls = 0;
  const result = await decide(config, allowed + ' secret task suffix', async (input, sig, deadline) => {
    calls++;
    assert.equal(sig, signal);
    assert.ok(Number.isFinite(deadline));
    return scope.classifier(input, sig);
  }, registry, signal);
  assert.equal(calls, 1);
  assert.deepEqual(h.events.map(e => e.data), [{task:allowed,criteria:{review:'Evaluate an existing change for defects',build:'Implement a change'},effortCriteria:{medium:'Clear task, known path, simple check',high:'Multi-step task with coupled parts',xhigh:'Much uncertainty, shared contracts or costly rollback'}}]);
  assert.deepEqual(registry.lookups, [['example','latest/review'],['example','build']]);
  assert.ok(result.ok);
  assert.equal(result.classId, 'review');
  assert.deepEqual(result.target,{model:'example/latest/review',thinking:'high'});
  assert.equal(result.adapter, 'system-one');
  assert.deepEqual(result.evidence,{kind:'choice-only'});
  assert.ok(result.elapsedMs!==null && result.elapsedMs >= 0);
  assert.doesNotMatch(JSON.stringify(result), /secret|assignment\.txt|outsider/);
  assert.ok(reads.every(spy => spy.mock.calls.every(c => String(c.arguments[0]) !== file)));
  assert.equal(h.count('worker') + h.count('quota'), 0);
});

test('direct exact target survives unchanged, without display-name or alias guessing', async () => {
  const c = policy();
  const h = offlineHarness();
  const registry = fakeRegistry([model('build')]);
  const r = await decide(c,'go',h.at('p','c').classifier,registry,new AbortController().signal);
  assert.ok(r.ok);
  assert.deepEqual(r.target,{model:'example/build',thinking:'medium'});
  assert.deepEqual(registry.lookups,[['example','latest/review'],['example','build']]);
});

for (const [name, candidate, reason] of [
  ['missing',undefined,'ineligible-target'], ['non-chat', model('build',{type:'classifier'}),'ineligible-target'],
  ['dynamic',model('build',{api:'pi-virtual'}),'ineligible-target'], ['missing auth',model('build',{authenticated:false}),'auth'],
  ['not available',model('build',{available:false}),'ineligible-target'],
] as const) test(`rejects ${name} without selecting an unconfigured alternative`, async () => {
  const h = offlineHarness();
  const registry = fakeRegistry([model('alternative'), ...(candidate ? [candidate] : [])]);
  const result = await decide(policy(),'secret prompt',h.at('parent','call').classifier,registry,new AbortController().signal);
  assert.ok(result.ok && !result.selectedClassEligible); assert.equal(result.primaryUnavailableReason,reason);assert.equal(result.unavailableReason,'ineligible-target');
  assert.equal(result.target,null); assert.deepEqual(result.candidates,[]);
  assert.deepEqual(registry.lookups,[['example','latest/review'],['example','build'],['standby','build']]);
  assert.deepEqual(h.events.map(e=>e.kind), ['decision']);
});

for (const response of ['outsider/model', 'constructor', {classId:'build', target:'outsider/model'}]) {
  test(`rejects a nonmember or non-label response (${typeof response})`, async () => {
    const h = offlineHarness(response as string) // non-string models a malformed adapter;
    const registry = fakeRegistry([model('build')]);
    const r = await decide(policy(),'sensitive prompt',h.at('p','c').classifier,registry,new AbortController().signal);
    assert.ok(!r.ok); assert.equal(r.reason,'invalid-result');
    assert.deepEqual(registry.lookups, []); assert.deepEqual(h.events.map(e=>e.kind),['decision']);
    assert.doesNotMatch(JSON.stringify(r), /sensitive prompt|outsider|constructor/);
  });
}

test('public failures never copy exception text or response bodies', async () => {
  const r = await decide(policy(),'secret task',async () => {throw Error('response body containing secret-api-key');},fakeRegistry([]),new AbortController().signal);
  assert.ok(!r.ok); assert.equal(r.reason,'unavailable');
  assert.doesNotMatch(JSON.stringify(r), /secret|response body/);
});

// Transport adapters may wrap untrusted data; static types alone cannot keep
// arbitrary upstream reason strings out of user-visible diagnostics.
test('only recognized adapter failure reasons can become diagnostics', async () => {
  for (const [reason, expected] of [['auth', 'auth'], ['provider-secret-body', 'unavailable']] as const) {
    const r = await decide(policy(), 'secret task', async () => {
      throw new ClassifierFailure(reason as ClassifierFailure['reason']);
    }, fakeRegistry([]), new AbortController().signal);
    assert.ok(!r.ok);
    assert.equal(r.reason, expected);
  }
});

test('exact ID is eligible despite differently cased catalog twin', async () => {
  const r=await decide(policy(),'go',offlineHarness().at('p','c').classifier,
    fakeRegistry([model('Build'),model('build')]),new AbortController().signal);
  assert.ok(r.ok);assert.deepEqual(r.target,{model:'example/build',thinking:'medium'});
});

test('same scores and winner, locally distinct policy-ordered exact model/level candidates', async () => {
  const c=policy();
  c.classes.push({...c.classes[0]!,id:'quick'},
    {id:'case',description:'case matters',target:'example/Build',substitute:'other/case'},
    {id:'unsupported',description:'requires max',target:'other/unsupported',substitute:'other/max'});
  const byClass={build:.9,review:.07,case:.01,quick:.02,unsupported:0};
  const classify=async()=>({classId:'review',effort:'high',effortEvidence:{kind:'choice-only' as const},evidence:{kind:'probabilities' as const,byClass}});
  const all=[model('latest/review',{levels:['low','high']}),model('build')];
  for(const [models,expected] of [
    [all,[{classId:'review',model:'example/latest/review',thinking:'high'},{classId:'build',model:'example/build',thinking:'medium'},
       {classId:'quick',model:'example/latest/review',thinking:'high'}]],
    [[model('build')],[{classId:'build',model:'example/build',thinking:'medium'}]],
    [[],[]],
  ] as const) {
    const r=await decide(c,'same task',classify,fakeRegistry([...models]),new AbortController().signal);
    assert.ok(r.ok);assert.equal(r.classId,'review');assert.equal(r.why,c.classes[0]!.description);assert.deepEqual(r.evidence,{kind:'probabilities',byClass});
    assert.deepEqual(r.candidates,expected);
    assert.equal(r.selectedClassEligible,models===all);
    assert.deepEqual(r.target,models===all ? {model:'example/latest/review',thinking:'high'} : null);
  }
});

test('a close effort distribution never overrides the classifier choice', async () => {
  const registry = fakeRegistry([model('latest/review',{levels:['medium','high','xhigh']})]);
  const r = await decide(policy(), 'task', async () => ({classId:'review',evidence:{kind:'choice-only'},effort:'xhigh',
    effortEvidence:{kind:'probabilities',byLevel:{medium:.01,high:.49,xhigh:.5}}}), registry, new AbortController().signal);
  assert.ok(r.ok);
  assert.equal(r.requested,'xhigh');assert.equal(r.target?.thinking,'xhigh');assert.ok(!('score' in r));
  assert.deepEqual(r.effortEvidence,{kind:'probabilities',byLevel:{medium:.01,high:.49,xhigh:.5}});
});

test('former threshold boundary distributions all request the chosen label through decide()', async () => {
  const registry = fakeRegistry([model('latest/review',{levels:['medium','high','xhigh']})]);
  for (const [medium,high,xhigh,choice] of [[.51,.49,0,'high'],[.5,.5,0,'medium'],[0,.51,.49,'xhigh'],[0,.5,.5,'high']] as const) {
    const r = await decide(policy(), 'task', async () => ({classId:'review',evidence:{kind:'choice-only'},effort:choice,
      effortEvidence:{kind:'probabilities',byLevel:{medium,high,xhigh}}}), registry, new AbortController().signal);
    assert.ok(r.ok); assert.equal(r.requested, choice, `${medium}/${high}/${xhigh}`);
  }
});
