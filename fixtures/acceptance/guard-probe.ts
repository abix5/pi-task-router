// Drive ambiguous input and non-user turns through Pi, independently of the decider.
import {registerAuto} from '../../src/auto.ts';
export default function probe(pi:any) {
  registerAuto(pi,async (text,ctx)=>{record('guard',{text});return {model:ctx.modelRegistry.find('example','build')!,thinkingLevel:'off'};});
  pi.on('input',async(e:any)=>{
    if(e.text==='dismiss')return {action:'handled'};
    if(e.text==='held') { record('held');await new Promise<void>(r=>{release=r;}); }
  });
  let release:undefined|(()=>void);
  pi.registerCommand('fixture-release',{handler:()=>release?.()});
  pi.registerCommand('fixture-custom',{handler:()=>pi.sendMessage({customType:'fixture',content:'not a user task',display:false},{triggerTurn:true})});
}
declare const record:(event:string,data?:unknown)=>void;
