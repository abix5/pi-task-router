import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {parseConfig} from '../src/config.ts';
import {decide} from '../src/decision.ts';
import {budgetReader} from '../src/budget-reader.ts';
import {fakeRegistry} from '../fixtures/offline.ts';
const config=parseConfig(JSON.parse(readFileSync(new URL('../examples/task-router.json',import.meta.url))));
const day=86400000,t=Date.UTC(2026,1,4),obs=r=>({observedAt:t,expiresAt:t+1000,resetTime:t+4*day,remainingFraction:r});
const model=(provider,id,extra={})=>({provider,id,api:'chat',authenticated:true,levels:['xhigh'],...extra});
const sol=model('openai','gpt-6.2-sol'), opus=model('anthropic','claude-opus-5-5',{levels:['high']});
function setup(ctx){const dir=mkdtempSync(join(tmpdir(),'router-read-'));ctx.after(()=>rmSync(dir,{recursive:true,force:true}));let w=null;const reads=[];
 const reader=budgetReader(async()=>dir,'private-session',()=>async(route)=>{reads.push(route);return w ? {serving:'a'.repeat(64),accounts:{['a'.repeat(64)]:w}} : {serving:'a'.repeat(64),accounts:{}}},()=>t);
 return {set(v){w=v},reads,async run(id,models=[sol,opus]){const result=await decide(config,'private task',async()=>{return {classId:id,effort:'xhigh',evidence:{kind:'choice-only'},effortEvidence:{kind:'choice-only'}}},fakeRegistry(models),new AbortController().signal,reader);assert.ok(result.ok);return result}};}
test('review consults only OpenAI; build/diagnose share Anthropic; never recurse; last-known mode and clamp',async ctx=>{const h=setup(ctx);h.set(obs(.48));assert.equal((await h.run('build')).target.model,'openai/gpt-6.2-sol');h.set(null);assert.equal((await h.run('diagnose')).selectionReason,'retained-provider-mode');assert.equal((await h.run('review')).target.model,'openai/gpt-6.2-sol');h.set(obs(.48));const r=await h.run('review');assert.deepEqual(r.target,{model:'anthropic/claude-opus-5-5',thinking:'high'});assert.equal(r.requested,'xhigh');assert.equal(r.effective,'high');assert.deepEqual(r.clamp,{requested:'xhigh',effective:'high'});assert.equal(r.chosenRole,'substitute');assert.equal(r.selectionReason,'weekly-budget');assert.deepEqual(h.reads.map(q=>q.provider),['anthropic','anthropic','openai','openai']);assert.doesNotMatch(JSON.stringify(r),/private-session|private task/);h.set(null);assert.equal((await h.run('review',[sol])).target,null)});
test('missing, scoped-out or no-auth primary bypasses quota; neither eligible does not cascade',async ctx=>{const h=setup(ctx);for(const models of [[opus],[opus,{...sol,available:false}],[opus,{...sol,authenticated:false}]]){const r=await h.run('review',models);assert.deepEqual(r.target,{model:'anthropic/claude-opus-5-5',thinking:'high'});assert.equal(r.selectionReason,'primary-unavailable')}const r=await h.run('review',[]);assert.equal(r.target,null);assert.equal(r.chosenRole,null);assert.equal(h.reads.length,0)});
test('quota latency never inflates classifier latency; state error is explicit, not unknown mode',async ctx=>{
 const clock=ctx.mock.method(performance,'now',()=>5), registry=fakeRegistry([sol,opus]),live=new AbortController().signal;
 const classify=async()=>{clock.mock.mockImplementation(()=>12);return {classId:'review',effort:'xhigh',evidence:{kind:'choice-only'},effortEvidence:{kind:'choice-only'}}};
 const r=await decide(config,'review',classify,registry,live,async()=>{clock.mock.mockImplementation(()=>512);return {mode:'primary',fresh:false,evidence:null,record:null,reason:'primary'}});
 assert.equal(r.elapsedMs,7);assert.equal(r.target.model,'openai/gpt-6.2-sol');
 const failed=await decide(config,'review',classify,registry,live,async()=>{throw Error('private IO path')});assert.equal(failed.reason,'quota-state');assert.doesNotMatch(JSON.stringify(failed),/private IO/);
});
