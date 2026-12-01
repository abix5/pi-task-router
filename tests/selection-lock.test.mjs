import {test} from 'node:test';
import assert from 'node:assert/strict';
import {guardSelection} from '../src/selection-lock.ts';

test('guard affects just one session and restores its original property descriptors',()=>{
  class Session{
    sessionManager={appendModelChange(){}};extensionRunner={async emit(){}};agent={state:{model:{id:'auto'}}};level='off';
    settingsManager={setModelThinkingLevel(){},removeModelThinkingLevel(){},setDefaultThinkingLevel(){}};
    get thinkingLevel(){return this.level;}
    setModel(m){this.agent.state.model=m;this.setThinkingLevel('off');}
    setThinkingLevel(l){this.level=l;}cycleModel(){}cycleThinkingLevel(){}
  }
  const a=new Session(),b=new Session(),keys=Object.keys(a),pref=a.settingsManager.setModelThinkingLevel,get=Object.getOwnPropertyDescriptor(Session.prototype,'thinkingLevel');
  const lock=guardSelection(Session.prototype,{getThinkingLevel:()=>a.thinkingLevel},{sessionManager:a.sessionManager,mode:'tui',hasUI:true,ui:{notify(){}}},new AbortController().signal);
  try{assert.deepEqual(Object.getOwnPropertyDescriptor(Session.prototype,'thinkingLevel'),get);a.setThinkingLevel('low');b.setThinkingLevel('high');assert.deepEqual([a.level,b.level],['off','high']);}
  finally{lock.release();}
  assert.deepEqual(Object.keys(a),keys);assert.equal(a.settingsManager.setModelThinkingLevel,pref);a.setThinkingLevel('low');assert.equal(a.level,'low');
});
