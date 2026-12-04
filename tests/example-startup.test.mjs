import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chmodSync,existsSync,mkdtempSync,readFileSync,readdirSync,rmSync,statSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {registerRouter} from '../index.ts';
import {loadConfig} from '../src/config.ts';

const shipped=readFileSync(new URL('../examples/task-router.json',import.meta.url),'utf8');
function setup(t,mode='tui') {
  const dir=mkdtempSync(join(tmpdir(),'example-start-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const notices=[],events={};let command;
  registerRouter({on:(e,f)=>events[e]=f,registerCommand:(_,c)=>command=c,registerTool(){},registerEntryRenderer(){}},
    ()=>assert.fail('should not load policy'),()=>assert.fail('should not query registry'),{},async()=>dir);
  const ctx={mode,hasUI:true,ui:{notify:text=>notices.push(text)}};
  return {dir,example:join(dir,'task-router.example.json'),active:join(dir,'task-router.json'),notices,
    start:()=>events.session_start({},ctx),init:()=>command.handler(' init ',ctx)};
}
test('competing starts publish one complete private example and notify only once',async t=>{
  const h=setup(t); await Promise.all(Array.from({length:8},h.start)); await h.start();
  assert.deepEqual(readdirSync(h.dir),['task-router.example.json']);assert.equal(statSync(h.example).mode&0o777,0o600);
  assert.equal(readFileSync(h.example,'utf8'),shipped);assert.equal(h.notices.length,1);assert.match(h.notices[0],/copy to task-router.json and edit$/);
  const edited=JSON.parse(shipped);assert.match(edited.classifier.endpoint,/YOUR-CLASSIFIER/);
  edited.classifier.endpoint='https://classifier.example/v1/systemone';edited.classifier.model='decider';
  writeFileSync(h.active,JSON.stringify(edited));const config=loadConfig(h.dir);assert.equal(config.classes.length,6);assert.deepEqual(config.quota,{enabled:false});
});
for(const mode of ['print','rpc','json'])test(`first start in ${mode} writes silently`,async t=>{
  const h=setup(t,mode);await h.start();assert.equal(readFileSync(h.example,'utf8'),shipped);assert.deepEqual(h.notices,[]);
});
test('existing active policy suppresses startup; explicit init reports path without replacing either file',async t=>{
  const h=setup(t);writeFileSync(h.active,'owner');await h.start();assert.equal(existsSync(h.example),false);
  await h.init();assert.equal(readFileSync(h.example,'utf8'),shipped);writeFileSync(h.example,'mine');await h.init();await h.start();
  assert.equal(readFileSync(h.active,'utf8'),'owner');assert.equal(readFileSync(h.example,'utf8'),'mine');
  assert.equal(h.notices.length,2);assert.ok(h.notices.every(text=>text.includes(h.example)));
});
test('existing edited example or dangling active link suppresses startup',async t=>{
  const h=setup(t);writeFileSync(h.example,'mine');await h.start();assert.equal(readFileSync(h.example,'utf8'),'mine');
  rmSync(h.example);symlinkSync(join(h.dir,'absent'),h.active);await h.start();assert.equal(existsSync(h.example),false);assert.deepEqual(h.notices,[]);
});
test('read-only agent directory does not break startup or hint', {skip:process.getuid?.()===0},async t=>{
  const h=setup(t);chmodSync(h.dir,0o500);try{await h.start();assert.deepEqual(readdirSync(h.dir),[]);assert.deepEqual(h.notices,[]);}finally{chmodSync(h.dir,0o700);}
});
