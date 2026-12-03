import { test } from 'node:test';
import assert from 'node:assert/strict';
import { piRegistry, type ClassifierRegistry } from '../src/adapters/pi-registry.ts';

const policy = {protocol:'pi-registry',ref:'service/nested/id',maxTaskChars:20,timeoutMs:1000} as const;
const input = {task:'my assignment',criteria:{build:'Implement',review:'Evaluate'},effortCriteria:{medium:'M'}};
const choice = (choice: string) => ({stopReason:'stop',answers:{class:{type:'choice',choice},effort:{type:'choice',choice:'medium'}}});
function fixture(result: unknown = choice('review'), missing = false) {
  const model = {id:'nested/id'};
  const lookups: unknown[] = [], requests: unknown[] = [], signals: AbortSignal[] = [];
  const registry: ClassifierRegistry<typeof model> = {
    findOfType(...args){lookups.push(args); return missing ? undefined : model;},
    async classify(m, context, {signal}) {assert.equal(m,model); requests.push(context); signals.push(signal); return result;},
  };
  return {run:piRegistry(policy, registry), lookups, requests, signals};
}
const live = () => new AbortController().signal;
test('Pi uses exact typed lookup and one task and two choice questions',async () => {
  const f = fixture(); assert.deepEqual(await f.run(input,live(),Date.now()+1000),{classId:'review',effort:'medium',effortEvidence:{kind:'choice-only'},evidence:{kind:'choice-only'}});
  assert.deepEqual(f.lookups,[['classifier','service','nested/id']]);
  assert.deepEqual(f.requests,[{state:{task:input.task},questions:{class:{type:'choice',instructions:assertInstructions(f.requests[0]),criteria:input.criteria},effort:{type:'choice',instructions:assertInstructions(f.requests[0],'effort'),criteria:input.effortCriteria}}}]);
  assert.equal(f.signals[0]?.aborted,false);
});
function assertInstructions(request: unknown, key:'class'|'effort'='class') {
  const value = (request as {questions:Record<string,{instructions:string}>}).questions[key]!.instructions;
  assert.ok(value.trim()); return value;
}
for (const [name,result,reason] of [
  ['remote stop error',{...choice('review'),stopReason:'error',errorMessage:'private'},'unavailable'],
  ['remote abort',{...choice('review'),stopReason:'aborted'},'aborted'],
  ['unknown label',choice('toString'),'invalid-result'],
  ['wrong answer type',{stopReason:'stop',answers:{class:{type:'score',choice:'build'}}},'invalid-result'],
] as const) test(`Pi rejects ${name}`,async () => {
  const f = fixture(result); await assert.rejects(f.run(input,live(),Date.now()+1000),{reason,message:reason}); assert.equal(f.requests.length,1);
});
test('missing typed classifier fails before classify',async () => {
  const f = fixture(undefined,true); await assert.rejects(f.run(input,live(),Date.now()+1000),{reason:'unavailable'}); assert.equal(f.requests.length,0);
});
for (const reason of ['timeout','aborted'] as const) test(`Pi ${reason} bounds an uncooperative classifier`,async () => {
  const f = fixture(new Promise(() => {})); const c = new AbortController();
  const pending = f.run(input,c.signal,Date.now()+(reason==='timeout'?25:2000));
  if (reason==='aborted') setImmediate(()=>c.abort());
  await assert.rejects(pending,{reason}); assert.equal(f.signals.length,1); assert.equal(f.signals[0]?.aborted,true);
});

test('native evidence preserves every configured score, without normalization',async()=>{
  const probabilities={review:0.61,build:0.39};
  const result={stopReason:'stop',answers:{...choice('build').answers,class:{type:'choice',choice:'build',probabilities}}};
  assert.deepEqual(await fixture(result).run(input,live(),Date.now()+1000),{classId:'build',effort:'medium',effortEvidence:{kind:'choice-only'},evidence:{kind:'probabilities',byClass:probabilities}});
  for(const invalid of [{build:1},{...probabilities,unknown:0},{...probabilities,build:NaN},{...probabilities,review:Infinity},null,undefined]) {
    await assert.rejects(fixture({...result,answers:{...result.answers,class:{...result.answers.class,probabilities:invalid}}}).run(input,live(),Date.now()+1000),{reason:'invalid-result'});
  }
});
