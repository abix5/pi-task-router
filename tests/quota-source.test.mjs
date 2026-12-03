import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bridgeSource} from '../src/quota-source.ts';

const now=Date.parse('2026-03-04T00:00:00Z'), iso=ms=>new Date(ms).toISOString();
const quota={source:{origin:'https://proxy.invalid',apiKeyEnv:'KEY',providers:{p:'claude',q:'codex'},timeoutMs:100}};
const weekly={id:'seven-day',label:'7d Weekly',remainingFraction:.48,resetTime:iso(now+86400000)};
function fixture(provider='claude') {
  const group=provider==='claude'?weekly:{...weekly,id:'secondary-window',label:'7d Window'};
  return {schemaVersion:1,cache:{stale:false,updatedAt:iso(now-99),ttlMs:100},session:{status:'bound',authIndex:'private'},accounts:[{authIndex:'other',provider,supported:true,groups:[]},{authIndex:'private',provider,supported:true,groups:[{...group,id:'five-hour'},{...group,id:'seven-day-fable'},group]}]};
}
const route={provider:'p',model:'nested/model',session:'session/id'},live=new AbortController().signal;
function source(fetch,q=quota) {return bridgeSource(q,{fetch,now:()=>now,env:{KEY:'ordinary'}});}
function reply(body,contract='2'){return Response.json(body,{headers:{'X-Pi-Contract':contract}});}
for(const [p,up] of [['p','claude'],['q','codex']])test(`one cached attributable weekly GET for ${up}`,async()=>{
 let calls=0;
 const read=source(async(url,init)=>{calls++;assert.equal(url.origin,'https://proxy.invalid');assert.equal(url.pathname,'/v0/resource/plugins/pi-bridge/usage');assert.deepEqual(Object.fromEntries(url.searchParams),{provider:up,model:'nested/model',session:'session/id'});assert.equal(init.method,'GET');assert.equal(init.redirect,'error');assert.equal(init.headers.Authorization,'Bearer ordinary');assert.equal(init.headers['X-Pi-Contract'],'2');return reply(fixture(up));});
 const snapshot=await read({...route,provider:p},live);assert.match(snapshot.serving,/^[0-9a-f]{64}$/);assert.deepEqual(Object.keys(snapshot.accounts),[snapshot.serving]);assert.doesNotMatch(JSON.stringify(snapshot),/private|session\/id/);
 assert.deepEqual(snapshot.accounts[snapshot.serving],{remainingFraction:.48,resetTime:now+86400000,observedAt:now-99,expiresAt:now+1});assert.equal(calls,1);
});
for(const [name,mutate] of Object.entries({noCache:f=>delete f.cache,stale:f=>f.cache.stale=true,ttl:f=>f.cache.ttlMs=99,future:f=>f.cache.updatedAt=iso(now+1),missing:f=>delete f.session,unbound:f=>f.session.status='unbound',wrong:f=>f.session.authIndex='none',mixed:f=>f.accounts[0].authIndex='private',wrongProvider:f=>f.accounts[1].provider='codex',subcaps:f=>f.accounts[1].groups.pop(),pace:f=>{delete f.accounts[1].groups[2].remainingFraction;f.accounts[1].groups[2].pace={multiplier:10}},reset:f=>delete f.accounts[1].groups[2].resetTime,invalid:f=>f.accounts[1].groups[2].remainingFraction=-1,schema:f=>f.schemaVersion=2}))test(`unknown: ${name}`,async()=>{const f=fixture();mutate(f);const snap=await source(async()=>reply(f))(route,live);
 if(['missing','unbound','wrong'].includes(name)){assert.equal(snap.serving,null);assert.equal(Object.keys(snap.accounts).length,1);}
 else {assert.deepEqual(Object.values(snap?.accounts??{}),[]);if(['noCache','stale','ttl','future'].includes(name))assert.match(snap.serving,/^[0-9a-f]{64}$/);}
});
test('wrong duration and older contract never qualify',async()=>{const f=fixture('codex');f.accounts[1].groups[2].label='Secondary Window';assert.deepEqual((await source(async()=>reply(f))({...route,provider:'q'},live)).accounts,{});assert.equal(await source(async()=>reply(fixture(),'1'))(route,live),null)});
test('disabled, no mapping or no session does not fetch',async()=>{let calls=0;const get=()=>{calls++;throw Error()};for(const [q,r] of [[{enabled:false},route],[quota,{...route,provider:'constructor'}],[quota,{...route,session:undefined}]])assert.equal(await source(get,q)(r,live),null);assert.equal(calls,0)});
test('local failure/timeout is unknown; parent cancellation is terminal even during non-cooperative read',async()=>{assert.equal(await source(async()=>{throw Error('private')})(route,live),null);const never=()=>new Promise(()=>{});assert.equal(await source(never,{source:{...quota.source,timeoutMs:5}})(route,live),null);const c=new AbortController();const pending=source(never)(route,c.signal);c.abort();await assert.rejects(pending)});
