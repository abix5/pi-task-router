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

// Remove the one model write made by our awaited setter. All remaining model
// writes are authoritative external selections, even if model_select is held.
export function concurrentSelection(changes:Entry[],initial:Selected,requested:Model,find:(p:string,id:string)=>Model|undefined):Selected|undefined{
  const writes:{provider:string;id:string;level:ThinkingLevel}[]=[];
  let level=initial.level;
  for(const entry of changes){
    if(entry.type==='thinking_level_change' && entry.thinkingLevel){
      level=entry.thinkingLevel;
      if(writes.length)writes[writes.length-1]!.level=level;
    }else if(entry.provider && entry.modelId)writes.push({provider:entry.provider,id:entry.modelId,level});
  }
  const own=writes.filter(w=>w.provider===requested.provider && w.id===requested.id);
  if(own.length===1 && writes.length===1)return;
  // Repeated same-ID writes cannot be attributed from an ordered list of IDs.
  // Do not guess a thinking level, restore an arbitrary pair or release a worker.
  if(own.length!==1)throw new UncertainSelection();
  const external=writes.filter(w=>w!==own[0]).at(-1)!;
  const model=find(external.provider,external.id);
  if(!model)throw new UncertainSelection();
  return {model,level:external.level};
}
