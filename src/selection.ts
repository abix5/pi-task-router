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

// setModel writes the model and may immediately write its implicit default
// level. Only that first transition, attested by this setter's async context,
// is ours. A later level edit is a selection of the then-live model AND level.
export type ModelWrite={model:Model;levelChange?:{from:ThinkingLevel;to:ThinkingLevel}};
export function concurrentSelection(changes:Entry[],initial:Selected,owner:ModelWrite,find:(p:string,id:string)=>Model|undefined):Selected|undefined{
  const own=(e:Entry)=>e.type==='model_change' && e.provider===owner.model.provider && e.modelId===owner.model.id;
  if(changes.filter(own).length!==1)throw new UncertainSelection();
  let current={provider:initial.model.provider,id:initial.model.id,level:initial.level};
  let latest:typeof current|undefined, afterOwn=false, ambiguous=false;
  for(const entry of changes){
    if(entry.type==='model_change' && entry.provider && entry.modelId){
      current={provider:entry.provider,id:entry.modelId,level:current.level};
      afterOwn=own(entry);
      if(!afterOwn){latest=current;ambiguous=false;}
    }else if(entry.thinkingLevel){
      const level=entry.thinkingLevel;
      const implicit=afterOwn && owner.levelChange?.from===current.level && owner.levelChange.to===level;
      current={...current,level};
      if(!implicit){
        // If a listener held even our default-level notification, never guess
        // that this transition is safe to overwrite. Two competing model IDs
        // and no proven last writer cannot authorize repair of either model.
        ambiguous=afterOwn && !owner.levelChange && !!latest && (latest.provider!==current.provider || latest.id!==current.id);
        latest=current;
      }
      afterOwn=false;
    }
  }
  if(!latest)return;
  if(ambiguous)throw new UncertainSelection();
  const model=find(latest.provider,latest.id);
  if(!model)throw new UncertainSelection();
  return {model,level:latest.level};
}
