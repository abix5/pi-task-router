import {stripVTControlCharacters} from 'node:util';
import type {Report} from './report.ts';

export type Layout={visibleWidth(s:string):number;wrapTextWithAnsi(s:string,width:number):string[]};
// Reports retain raw data. Only terminal text loses escape sequences, control
// characters (including bidi overrides), and embedded line breaks.
export const clean=(s:string)=>stripVTControlCharacters(s).replace(/[\p{Cc}\p{Zl}\p{Zp}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu,' ');
const pair=(p:{model:string;thinking:string})=>`${p.model} · ${p.thinking}`;
const clamp=(r:Report,p:{thinking:string})=>r.ok && r.requested && p.thinking!==r.requested ? ` (clamp: ${r.requested} → ${p.thinking})` : '';
const label=(r:Report)=>r.mode==='auto'?'Auto':r.mode==='advice'?'Advice':'Preview';
const source=(r:Report,format:(s:string)=>string=s=>s)=>'adapter' in r ? `${format(r.classifier)} · ${r.adapter} · ${r.elapsedMs===null?'latency unavailable':`${r.elapsedMs} ms`}` : 'unavailable';
const reason=(r:Extract<Report,{ok:false}>)=>r.reason+('detail' in r && r.detail ? ` (${r.detail})` : '');
const percent=new Intl.NumberFormat('en-US',{style:'percent',maximumSignificantDigits:16});
type Success=Extract<Report,{ok:true}>;
function suffix(r:Success){
  if(!r.target || r.chosenRole!=='substitute' || (r.status!=='applied' && r.status!=='recommended'))return '';
  if(r.selectionReason==='primary-unavailable')return ' (primary unavailable)';
  const provider=(r.resolvedPrimary??r.primary).split('/')[0], b=r.budget;
  if(r.selectionReason==='retained-provider-mode')return ` (${provider} budget hold${b?.fresh?'':': last known'})`;
  if(r.selectionReason==='weekly-budget' && b?.fresh && b.evidence)return ` (${provider} over daily budget: 7d ${Math.round(b.evidence.used)}% used vs ${Math.round(b.evidence.allowed)}% allowed)`;
  return '';
}
const pct=(p:number)=>`${Math.round(100*p)}%`;
function effortText(r:Success){
  if(r.effortEvidence.kind==='choice-only')return `${r.effort} · choice only, no probabilities`;
  return Object.entries(r.effortEvidence.byLevel).map(([id,p])=>`${id} ${pct(p)}`).join(', ')+
    ` → ${r.requested}`;
}
function currentRows(r:Success){
  const selected=r.picked??r.target;
  const via=r.dispatched?` = ${r.dispatched.model}`:'';
  const head=`${label(r)} · ${r.status}${selected?' → '+pair(selected)+via+clamp(r,selected)+suffix(r):''}`;
  const byClass=r.evidence.kind==='probabilities'?r.evidence.byClass:null;
  const ranked=byClass ? [[r.classId,byClass[r.classId]!] as const,...Object.entries(byClass).filter(([id])=>id!==r.classId).sort((a,b)=>b[1]-a[1])]
    .map(([id,p])=>`${id} ${pct(p)}`).join(', ') : `${r.classId} · choice only, no probabilities`;
  return [head,...(r.failure?[`Reason  ${r.failure}`]:[]),...(!r.target?[`Unavailable  ${r.primary} / ${r.substitute} (${r.unavailableReason})`]:[]),
    `Class   ${ranked}`,`Effort  ${effortText(r)}`,`Via     ${source(r)}`].map(clean);
}
function rows(r:Report) {
  if(r.ok && r.primary && r.effortEvidence)return currentRows(r); // old saved entries retain their original layout
  const lines=[`${label(r)} · ${r.status}`];
  if(r.picked)lines.push(`User pick  ${pair(r.picked)}${r.dispatched?` = ${r.dispatched.model}`:''}${clamp(r,r.picked)}`);
  if(r.failure)lines.push(`Reason  ${r.failure}`);
  if(r.ok){
    lines.push(`Target  ${r.target ? pair(r.target)+clamp(r,r.target) : `unavailable (${r.unavailableReason})`}`,`Class   ${r.classId}`);
    if(r.evidence.kind==='choice-only') lines.push('choice only, no probabilities');
    else for(const [id,p] of Object.entries(r.evidence.byClass)) {
      const n=Math.round(10*p);lines.push(`${id}  ${'█'.repeat(n)}${'░'.repeat(10-n)}  ${percent.format(p)}`);
    }
    lines.push(`Why     ${r.why}`,'Eligible:');
    if(!r.candidates.length)lines.push('  none');
    for(const c of r.candidates)lines.push(`  ${c.classId}: ${pair(c)}`);
  } else lines.push(`Reason  ${reason(r)}`,'Evidence unavailable');
  if(!r.ok && r.choices?.length)lines.push('Eligible:',...r.choices.map(c=>`  ${c.classId}: ${pair(c)}`));
  lines.push(`Source  ${source(r)}`);
  return lines.map(clean);
}
export function card(r:Report,tui:Layout) {
  return {invalidate(){},render(width:number) {
    const w=Math.min(80,Math.floor(width));if(w<1)return [];
    const border=w>=6, body=border?w-4:w;
    const note=ignoredNote(r);
    const lines=[...rows(r),...(note?[note]:[])].flatMap(s=>tui.wrapTextWithAnsi(s,body)).map(s=>tui.visibleWidth(s)>body?'?':s);
    if(!border)return lines;
    const inner=lines.reduce((n,s)=>Math.max(n,tui.visibleWidth(s)),0);
    const rule='─'.repeat(inner+2);
    return [`┌${rule}┐`,...lines.map(s=>`│ ${s}${' '.repeat(inner-tui.visibleWidth(s))} │`),`└${rule}┘`];
  }};
}
function compact(s:string,max=100){const chars=Array.from(clean(s));return chars.length<=max?chars.join(''):chars.slice(0,max-1).join('')+'…';}
function few<T>(list:T[],format:(v:T)=>string){return [...list.slice(0,3).map(format),...(list.length>3?[`… (+${list.length-3})`]:[])].join(', ') || 'none';}
function ignoredNote(r:Report){return r.mode==='auto' && r.ignoredThinking?`requested ${clean(r.ignoredThinking)} ignored`:'';}
export function summary(r:Report) {
  const note=ignoredNote(r);return summaryBody(r)+(note?` | ${note}`:'');
}
function summaryBody(r:Report) {
  const disposition=r.picked?` | user pick=${compact(pair(r.picked))}${r.dispatched?` = ${compact(r.dispatched.model)}`:''}${clamp(r,r.picked)}`:r.failure?` | ${compact(r.failure)}`:'';
  if(!r.ok && r.mode==='auto')return `Auto · ${r.status}: ${compact(reason(r))}${disposition} | evidence unavailable | ${source(r,compact)}`;
  if(!r.ok)return `${label(r)}: Route blocked: ${compact(reason(r))} | evidence unavailable | ${source(r,compact)}`;
  const target=r.target ? `${compact(r.target.model)} · ${r.target.thinking}${clamp(r,r.target)}${clean(suffix(r))}` : `unavailable (${r.unavailableReason})`;
  const evidence=r.evidence.kind==='choice-only'?'choice only, no probabilities':few(Object.entries(r.evidence.byClass),([k,v])=>`${compact(k,32)}=${v}`);
  const eligible=few(r.candidates,c=>`${compact(c.classId,32)}: ${compact(c.model)} · ${c.thinking}`);
  const sent=r.dispatched && !r.picked?` | dispatched=${compact(r.dispatched.model)} · ${r.dispatched.thinking}`:'';
  return `${label(r)}${r.mode==='auto'?` · ${r.status}`:''}: ${compact(r.classId)} → ${target}${sent} | ${evidence}${r.effortEvidence?' | effort='+compact(effortText(r),220):''} | why=${compact(r.why)}${disposition} | eligible=${eligible} | ${source(r,compact)}`;
}
