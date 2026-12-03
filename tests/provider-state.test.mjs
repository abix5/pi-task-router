import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,statSync,readFileSync,writeFileSync,mkdirSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {providerBudget} from '../src/provider-state.ts';
const policy={dailyBudgetPercent:14,hysteresisPoints:3,source:{type:'cliproxyapi-pi-bridge',origin:'https://redacted.invalid',apiKeyEnv:'PRIVATE_ENV',providers:{a:'claude',b:'codex'}}};
const day=86400000,t0=Date.UTC(2026,1,1),t=t0+3*day;
const id='a'.repeat(64);
function windowAt(remainingFraction,observedAt=t){return {serving:id,accounts:{[id]:{remainingFraction,observedAt,expiresAt:t+100,resetTime:t0+7*day}}};}
function sandbox(ctx){const dir=mkdtempSync(join(tmpdir(),'pi-budget-'));ctx.after(()=>rmSync(dir,{recursive:true,force:true}));return {dir,file:join(dir,'task-router-account-state.json')};}
function child(dir,p,w){const script=`import {providerBudget} from ${JSON.stringify(new URL('../src/provider-state.ts',import.meta.url).href)};const r=await providerBudget(...JSON.parse(process.argv[1]),new AbortController().signal,()=>${t});console.log(JSON.stringify(r));`;
 return new Promise((resolve,reject)=>{const c=spawn(process.execPath,['--input-type=module','-e',script,JSON.stringify([dir,policy,p,w])],{env:{...process.env,HOME:dir}});let out='',err='';c.stdout.on('data',x=>out+=x);c.stderr.on('data',x=>err+=x);c.on('error',reject);c.on('close',n=>n?reject(Error(err)):resolve(JSON.parse(out)))});}
test('concurrent processes preserve unrelated keys; restart shares provider hold, reads never rewrite',async ctx=>{
 const {dir,file}=sandbox(ctx);await Promise.all([child(dir,'a',windowAt(.48)),child(dir,'b',windowAt(.9))]);const before=statSync(file,{bigint:true});assert.equal(Number(before.mode&0o777n),0o600);
 for(const [provider,w,mode] of [['a',null,'substitute'],['a',windowAt(.57),'substitute'],['a',windowAt(.99,t-1),'substitute'],['b',null,'primary'],['unseen',null,'primary']])assert.equal((await child(dir,provider,w)).mode,mode);
 assert.equal(statSync(file,{bigint:true}).ino,before.ino);assert.equal(statSync(file,{bigint:true}).mtimeNs,before.mtimeNs);assert.doesNotMatch(readFileSync(file,'utf8'),/PRIVATE_ENV|redacted|authIndex|session/i);assert.deepEqual(readdirSync(dir),['task-router-account-state.json']);
});
test('unreadable/torn state blocks rather than resetting; clean up lock',async ctx=>{const {dir,file}=sandbox(ctx);writeFileSync(file,'{"version":1,',{mode:0o600});await assert.rejects(providerBudget(dir,policy,'a',windowAt(.48),new AbortController().signal,()=>t),/quota state/);assert.equal(readFileSync(file,'utf8'),'{"version":1,');assert.deepEqual(readdirSync(dir),['task-router-account-state.json']);});
test('lock contention is bounded; cancellation never breaks another writer’s lock',async ctx=>{const {dir,file}=sandbox(ctx);mkdirSync(file+'.lock');const c=new AbortController();const pending=providerBudget(dir,policy,'a',windowAt(.48),c.signal,()=>t);c.abort();await assert.rejects(pending);await assert.rejects(providerBudget(dir,policy,'a',windowAt(.48),new AbortController().signal,()=>t),/quota state/);assert.deepEqual(readdirSync(dir),['task-router-account-state.json.lock']);});
test('failed atomic replace leaves original state intact and releases lock/temp',async ctx=>{
 const {dir,file}=sandbox(ctx);await child(dir,'a',windowAt(.48));const before=readFileSync(file,'utf8');
 const fs=(await import('node:fs')).default,{syncBuiltinESMExports}=await import('node:module');
 const rename=ctx.mock.method(fs,'renameSync',()=>{throw Error('private disk diagnostic')});syncBuiltinESMExports();
 try {await assert.rejects(providerBudget(dir,policy,'a',windowAt(.99,t+1),new AbortController().signal,()=>t+1),/^Error: quota state unavailable$/);}finally {rename.mock.restore();syncBuiltinESMExports();}
 assert.equal(readFileSync(file,'utf8'),before);assert.deepEqual(readdirSync(dir),['task-router-account-state.json']);
});

test('N processes × M alternating bound accounts persist a two-account snapshot exactly once',async ctx=>{
  const {dir,file}=sandbox(ctx), n=4,m=7;
  // Count successful atomic writes in every worker, not just their final states.
  const script=`import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';
    let writes=0;const rename=fs.renameSync;fs.renameSync=(...args)=>{rename(...args);writes++};syncBuiltinESMExports();
    const {providerBudget}=await import(${JSON.stringify(new URL('../src/provider-state.ts',import.meta.url).href)});
    const [dir,policy,id,samples]=JSON.parse(process.argv[1]),modes=[];
    for(let i=0;i<${m};i++)modes.push((await providerBudget(dir,policy,'a',samples[(id+i)%2],new AbortController().signal,()=>${t})).mode);
    console.log(JSON.stringify({modes,writes}));`;
  const batch={['a'.repeat(64)]:windowAt(.30).accounts[id],['b'.repeat(64)]:windowAt(.90).accounts[id]};
  const run=id=>new Promise((resolve,reject)=>{
    const c=spawn(process.execPath,['--input-type=module','-e',script,JSON.stringify([dir,policy,id,[{serving:'a'.repeat(64),accounts:batch},{serving:'b'.repeat(64),accounts:batch}]])],{env:{...process.env,HOME:dir}});
    let out='',err='';c.stdout.on('data',x=>out+=x);c.stderr.on('data',x=>err+=x);c.on('error',reject);c.on('close',code=>code?reject(Error(err)):resolve(JSON.parse(out)));
  });
  const results=await Promise.all(Array.from({length:n},(_,i)=>run(i)));
  const modes=results.flatMap(r=>r.modes);assert.equal(modes.length,n*m);for(const [worker,r] of results.entries())assert.deepEqual(r.modes,Array.from({length:m},(_,i)=>(i+worker)%2?'primary':'substitute'));
  assert.equal(results.reduce((sum,r)=>sum+r.writes,0),1);const records=JSON.parse(readFileSync(file)).providers.a.accounts;assert.deepEqual(Object.values(records).map(r=>[r.mode,r.observedAt]),[['substitute',t],['primary',t]]);
});
test('provider-only legacy state is neither assigned to an account nor overwritten during upgrade',async ctx=>{
 const {dir}=sandbox(ctx),legacy=join(dir,'task-router-state.json'),bytes=JSON.stringify({version:1,providers:{a:{record:{mode:'substitute'}}}});
 writeFileSync(legacy,bytes,{mode:0o600});assert.equal((await child(dir,'a',null)).mode,'primary');await child(dir,'a',windowAt(.9));assert.equal(readFileSync(legacy,'utf8'),bytes);
});
