import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseConfig} from '../src/config.ts';
import {eligibleRows, requestedEffort} from '../src/decision.ts';
import {fakeRegistry} from '../fixtures/offline.ts';
import {scopedRegistry} from '../src/context.ts';
const config=parseConfig(JSON.parse(readFileSync(new URL('../fixtures/task-router.json',import.meta.url),'utf8')));
test('effort threshold comparisons use the ordinal mean, not the winning label or rounded score',()=>{
  for(const [medium,high,xhigh,score,requested] of [[.51,.49,0,.49,'medium'],[.5,.5,0,.5,'high'],[0,.51,.49,1.49,'high'],[0,.5,.5,1.5,'xhigh']] as const){
    assert.deepEqual(requestedEffort(config.effort,'medium',{kind:'probabilities',byLevel:{medium,high,xhigh}}),{score,requested});
  }
  assert.deepEqual(requestedEffort({levels:['medium','max'],thresholds:[.25]},'medium',{kind:'probabilities',byLevel:{medium:.75,max:.25}}),{score:.25,requested:'max'});
  assert.deepEqual(requestedEffort(config.effort,'high',{kind:'choice-only'}),{score:null,requested:'high'});
});
test('both roles use the same request; ties go up, nearest stays above floor and within the current registry/scope',()=>{
  const row={...config.classes[0]!,substitute:'other/backup/deep'};
  const m={provider:'example',id:'latest/review',api:'mock',authenticated:true,levels:['medium','xhigh']};
  const sub={...m,provider:'other',id:'backup/deep',levels:['low','medium']};
  for(const [target,scope,ok] of [[sub,[],true],[{...sub,authenticated:false},[],false],[{...sub,api:'pi-virtual'},[],false],[{...sub,levels:['low','off']},[],false],[sub,[{model:m}],false]] as const){
    const r=fakeRegistry([m,target]);const reg=scopedRegistry({mode:'rpc',hasUI:false,ui:{notify(){},async select(){return undefined;}},modelRegistry:{...r,findOfType:()=>undefined,classify:async()=>{}},scopedModels:scope},model=>r.supportedLevels(model as typeof m));
    const resolve=(role:'target'|'substitute')=>eligibleRows({...config,classes:[row]},reg,'high',role).candidates[0];
    assert.equal(resolve('target')?.thinking,'xhigh');assert.equal(resolve('substitute')?.thinking,ok?'medium':undefined);
  }
});
