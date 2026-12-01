// Use real session/input/route/setters. Only the operator's dialog is a test double:
// leave it unanswered or deliver a stale answer after switching sessions.
import {getAgentDir} from '@earendil-works/pi-coding-agent';
import {getSupportedThinkingLevels} from '@earendil-works/pi-ai';
import {registerAuto} from '../../src/auto.ts';
import {autoResolver} from '../../src/apply.ts';
import {loadConfig} from '../../src/config.ts';
export default function delayedDialog(pi){
  let release;
  const resolver=autoResolver(pi,()=>loadConfig(getAgentDir()),async()=>getSupportedThinkingLevels,
    (_ctx,r)=>record('dialog-result',{status:r.status}),process.env.SHORT_DIALOG?50:60_000);
  registerAuto(pi,(task,ctx,...args)=>resolver(task,new Proxy(ctx,{get(c,key){
    if(key==='mode')return 'tui';if(key==='hasUI')return true;
    if(key==='ui')return {select:(_,labels)=>new Promise(resolve=>{record('dialog');release=()=>resolve(labels[0]);})};
    return c[key];
  }}),...args));
  pi.registerCommand('fixture-old-answer',{handler:()=>release?.()});
}
