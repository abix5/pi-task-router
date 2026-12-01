import type {ThinkingLevel} from './config.ts';
import type {Model} from './decision.ts';

// Model and level writes are journaled synchronously, before Pi awaits extension
// observers. Read only selection metadata appended since this submission.
type Entry={type:string;parentId:string|null;provider?:string;modelId?:string;thinkingLevel?:ThinkingLevel};
export type Journal={getLeafId():string|null;getEntry(id:string):Entry|undefined};
export type Selected={model:Model;level:ThinkingLevel};
export class UncertainSelection extends Error {}
export function changesSince(j:Journal,anchor:string|null){
  const changes:Entry[]=[];
  for(let id=j.getLeafId();id!==anchor;){
    const e=id && j.getEntry(id);
    if(!e)throw new UncertainSelection();
    if(e.type==='model_change'||e.type==='thinking_level_change')changes.push(e);
    id=e.parentId;
  }
  return changes.reverse();
}

// Pi 1.7.0 writes model_change, then (only if different from the live level)
// the effective switch default, without an await between them. Match exactly
// that journal footprint. Event delivery order does not establish ownership.
export function concurrentSelection(changes:Entry[],initial:Selected,requested:Model,
  switchLevel:(prior:ThinkingLevel)=>ThinkingLevel,find:(p:string,id:string)=>Model|undefined):Selected|undefined{
  const own=(e:Entry)=>e.type==='model_change' && e.provider===requested.provider && e.modelId===requested.id;
  if(changes.filter(own).length!==1)throw new UncertainSelection();
  let current={provider:initial.model.provider,id:initial.model.id,level:initial.level};
  let latest:typeof current|undefined;
  for(let i=0;i<changes.length;i++){
    const entry=changes[i]!;
    if(own(entry)){
      const level=switchLevel(current.level);
      if(level!==current.level){
        const next=changes[++i];
        if(next?.type!=='thinking_level_change' || next.thinkingLevel!==level)throw Error('Auto: unexpected switch default');
      }
      current={provider:requested.provider,id:requested.id,level};
    }else if(entry.type==='model_change' && entry.provider && entry.modelId){
      latest=current={provider:entry.provider,id:entry.modelId,level:current.level};
    }else if(entry.thinkingLevel){
      latest=current={...current,level:entry.thinkingLevel};
    }
  }
  if(!latest)return;
  const model=find(latest.provider,latest.id);
  if(!model)throw new UncertainSelection();
  return {model,level:latest.level};
}
