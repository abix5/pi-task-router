import { test } from 'node:test';
import assert from 'node:assert/strict';
import { systemOne } from '../src/adapters/system-one.ts';

const cfg = {protocol:'system-one',model:'decider',endpoint:'https://classifier.example/v1/systemone',response:'choice-only',apiKeyEnv:'DEMO_KEY',maxTaskChars:40,timeoutMs:1000} as const;
const input = {task:'my assignment',criteria:{a:'A',b:'B'},effortCriteria:{high:'H'}};
// cpa-decision/plugin_test.go's success body, with our question ID `class` in place of `tier`.
const bare = {answers:{class:{type:'choice',choice:'a'},effort:{type:'choice',choice:'high'}},usage:{input_tokens:7,output_tokens:1}};
const strict = {answers:{class:{...bare.answers.class, probabilities:{a:0.9,b:0.1},confidence:0.9},effort:{...bare.answers.effort,probabilities:{high:1},confidence:1}}};
function fixture(value: unknown, mode: 'strict-pi'|'choice-only', status=200) {
  const calls: Parameters<typeof fetch>[] = [];
  const run = systemOne({...cfg,response:mode},{env:{DEMO_KEY:'fixture'},fetch:async (...args) => {
    calls.push(args); return Response.json(value,{status});
  }});
  return {call:()=>run(input,new AbortController().signal,Date.now()+1000), calls};
}
for (const [mode,body] of [['strict-pi',strict],['choice-only',bare],['choice-only',strict]] as const) test(`System One ${mode}: one POST to full URL, preserves supplied evidence`,async () => {
  const f = fixture(body,mode); assert.deepEqual(await f.call(),{classId:'a',effort:'high',effortEvidence:body===strict?{kind:'probabilities',byLevel:{high:1}}:{kind:'choice-only'},evidence:body===strict?{kind:'probabilities',byClass:{a:0.9,b:0.1}}:{kind:'choice-only'}}); assert.equal(f.calls.length,1);
  const [url,opts] = f.calls[0]!; assert.equal(url,cfg.endpoint); assert.equal(opts?.method,'POST'); assert.equal(opts?.redirect,'error');
  const headers = new Headers(opts.headers); assert.equal(headers.get('Authorization'),'Bearer fixture'); assert.equal(headers.get('Content-Type'),'application/json');
  const req = JSON.parse(String(opts.body)); assert.equal(typeof req.questions.class.instructions,'string'); assert.ok(req.questions.class.instructions.length);
  assert.deepEqual(req,{model:'decider',state:{task:input.task},questions:{class:{criteria:input.criteria,type:'choice',instructions:req.questions.class.instructions},effort:{type:'choice',criteria:input.effortCriteria,instructions:req.questions.effort.instructions}}});
});
for (const [name,value] of [
  ['missing probabilities',{...bare.answers.class,confidence:1}], ['missing confidence',{...bare.answers.class,probabilities:{a:1,b:0}}],
  ['nonnumeric probability',{...strict.answers.class,probabilities:{a:'1'}}], ['array probabilities',{...strict.answers.class,probabilities:[]}],
] as const) test(`strict-pi rejects ${name}`,async () => {
  const f = fixture({answers:{...strict.answers,class:value}},'strict-pi'); await assert.rejects(f.call(),{reason:'invalid-result'}); assert.equal(f.calls.length,1);
});
for (const [name,body,status,reason] of [
  ['nonmember',{answers:{class:{type:'choice',choice:'__proto__'}}},200,'invalid-result'],
  ['wrong type',{answers:{class:{type:'other',choice:'a'}}},200,'invalid-result'],['wrong envelope',{},200,'invalid-result'],
  ['unauthorized',{},401,'auth'],['forbidden',{},403,'auth'],['server failure',{},503,'unavailable'],
] as const) test(`System One: ${name} without fallback`,async () => {
  const f = fixture(body,'choice-only',status); await assert.rejects(f.call(),{reason,message:reason}); assert.equal(f.calls.length,1);
});
test('missing System One credential reference fails before POST',async () => {
  let calls=0; const run=systemOne(cfg,{env:{},fetch:async()=>{calls++;return Response.json(bare);}});
  await assert.rejects(run(input,new AbortController().signal,Date.now()+1000),{reason:'auth'}); assert.equal(calls,0);
});
test('System One timeout aborts one pending POST',async () => {
  const signals: (AbortSignal|null|undefined)[]=[]; const run=systemOne(cfg,{env:{DEMO_KEY:'fixture'},fetch:async(_,init)=>{
    signals.push(init?.signal); return new Promise(()=>{});
  }});
  await assert.rejects(run(input,new AbortController().signal,Date.now()+30),{reason:'timeout'});
  assert.equal(signals.length,1); assert.equal(signals[0]?.aborted,true);
});

for(const mode of ['choice-only','strict-pi'] as const) test(`${mode} rejects a present but invalid score map`,async()=>{
  for(const probabilities of [{a:.2,b:.3},{a:1},{a:1,b:0,c:0},{a:-0.1,b:1},{a:1.1,b:0},{a:'1',b:0},null]) {
    const f=fixture({answers:{...strict.answers,class:{...strict.answers.class,probabilities}}},mode);
    await assert.rejects(f.call(),{reason:'invalid-result'});assert.equal(f.calls.length,1);
  }
});

test('effort evidence is independent; strict mode checks either confidence',async()=>{
  const mixed={answers:{class:strict.answers.class,effort:bare.answers.effort}};
  assert.deepEqual((await fixture(mixed,'choice-only').call()).effortEvidence,{kind:'choice-only'});
  for(const key of ['class','effort'] as const){
    const ans=structuredClone(strict);Reflect.deleteProperty(ans.answers[key],'confidence');
    await assert.rejects(fixture(ans,'strict-pi').call(),{reason:'invalid-result'});
    Reflect.deleteProperty(ans.answers,key);
    await assert.rejects(fixture(ans,'choice-only').call(),{reason:'incomplete-answer'});
  }
  for(const effort of [{type:'choice',choice:'other'}, {...bare.answers.effort,probabilities:{high:.2}},
    {...bare.answers.effort,probabilities:{high:1,low:0}}, {...bare.answers.effort,probabilities:{high:1.2}}]){
    const f=fixture({answers:{...strict.answers,effort}},'choice-only');await assert.rejects(f.call(),{reason:'invalid-result'});assert.equal(f.calls.length,1);
  }
});
