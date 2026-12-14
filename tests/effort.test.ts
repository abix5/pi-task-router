import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseConfig} from '../src/config.ts';
import {eligibleRows, requestedEffort} from '../src/decision.ts';
import {fakeRegistry} from '../fixtures/offline.ts';
import {scopedRegistry} from '../src/context.ts';
const config=parseConfig(JSON.parse(readFileSync(new URL('../fixtures/task-router.json',import.meta.url),'utf8')));
test('the classifier label decides the requested level; probabilities never override it',()=>{
  for(const [medium,high,xhigh,choice] of [[.51,.49,0,'high'],[.5,.5,0,'medium'],[0,.51,.49,'xhigh'],[0,.5,.5,'high'],[.01,.49,.5,'xhigh']] as const){
    assert.deepEqual(requestedEffort(config.effort,choice),{requested:choice},`${medium}/${high}/${xhigh}`);
  }
  assert.deepEqual(requestedEffort({levels:['medium','max']},'max'),{requested:'max'});
  assert.throws(()=>requestedEffort(config.effort,'max'),/invalid-result/);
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
