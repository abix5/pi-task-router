import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {realpathSync,existsSync,readFileSync} from 'node:fs';
import {join,delimiter} from 'node:path';
import {card,summary} from '../src/display.ts';

// Measure cells with the same peer Pi uses to lay out the actual terminal.
const cli=process.env.PI_TEST_CLI || process.env.PATH.split(delimiter).map(d=>join(d,'pi')).find(existsSync);
const tui=await import(createRequire(realpathSync(cli)).resolve('@earendil-works/pi-tui'));
const pair={model:'example/latest/reviewer',thinking:'high'};
const scored={mode:'preview',status:'recommended',ok:true,classId:'review',target:pair,selectedClassEligible:true,
  candidates:[{classId:'review',...pair},{classId:'build',model:'example/build',thinking:'off'}],why:'Check a change for defects',
  evidence:{kind:'probabilities',byClass:{review:.8,build:.2}},adapter:'system-one',classifier:'decider',elapsedMs:42};
const cases={scored,choice:{...scored,evidence:{kind:'choice-only'}},unavailable:{...scored,status:'unavailable',selectedClassEligible:false,
  target:null,unavailableReason:'auth',candidates:[]},failure:{mode:'advice',status:'failed',ok:false,reason:'config'}};
for(const [name,r] of Object.entries(cases)) test(`card: ${name}`,t=>{
  const lines=card(r,tui).render(80);assert.ok(lines.every(s=>tui.visibleWidth(s)<=80));
  t.assert.snapshot(lines.join('\n'),{serializers:[x=>x]});
  if(r.ok){assert.ok(lines.some(s=>s.includes(r.why)));if(r.target)assert.ok(lines.some(s=>s.includes('example/latest/reviewer · high')));
    if(r.evidence.kind==='choice-only')assert.doesNotMatch(lines.join(''),/[█░%]/);}
  else assert.doesNotMatch(lines.join(''),/choice only|Why|\b0 ms/);
});
test('terminal cells, wrapping and controls',t=>{
  const raw={...scored,target:{model:'wide/'+ '模'.repeat(43)+'終',thinking:'high'},why:'line\n\x1b[31mred\x1b[0m\x07 \u202espoof '+ '界'.repeat(30)+'末'};
  for(const width of [1,4,11,24,80,120]) {
    const lines=card(raw,tui).render(width);assert.ok(lines.every(s=>tui.visibleWidth(s)<=Math.min(width,80)),`overflow at ${width}`);
    assert.doesNotMatch(lines.join(''),/[\x00-\x1f\x7f\u202e]/);
    if(width>=4)assert.match(lines.join(''),/末/);
    if(width===24)t.assert.snapshot(lines.join('\n'),{serializers:[x=>x]});
  }
  const line=summary(raw);assert.doesNotMatch(line,/[\x00-\x1f\x7f\u202e]/);assert.match(line,/decider.*system-one.*42\s?ms/);
});

const current={...scored,mode:'auto',status:'applied',classId:'build',primary:'anthropic/claude-opus-5-5',substitute:'openai/gpt-6.2-sol',target:{model:'openai/gpt-6.2-sol',thinking:'high'},chosenRole:'substitute',evidence:{kind:'probabilities',byClass:{review:.1,build:.8,quick:.1}},effort:'high',effortEvidence:{kind:'probabilities',byLevel:{medium:.1,high:.7,xhigh:.2}},requested:'high',selectionReason:'weekly-budget',budget:{fresh:true,evidence:{used:52,allowed:100/7*3,observedAt:100,resetTime:200}}};
for(const [name,changes,suffix] of [
 ['crossing',{},'(anthropic over daily budget: 7d 52% used vs 43% allowed)'],
 ['last-known',{selectionReason:'retained-provider-mode',budget:{...current.budget,fresh:false}},'(anthropic budget hold: last known)'],
 ['in-band',{selectionReason:'retained-provider-mode'},'(anthropic budget hold)'],
 ['unavailable',{selectionReason:'primary-unavailable',requested:'xhigh'},'(primary unavailable)'],
 ['primary',{chosenRole:'primary',target:{model:current.primary,thinking:'high'},selectionReason:'primary'},''],
 ['failed',{status:'failed',failure:'selection changed'},''],['manual',{status:'picked',picked:pair},'']
])test(`current report: ${name}`,t=>{
 const r={...current,...changes};const line=summary(r);const lines=card(r,tui).render(80);
 assert.ok(lines.every(l=>tui.visibleWidth(l)<=80));assert.doesNotMatch(line,/\n/);const inner=lines.slice(1,-1).map(l=>l.slice(2,-2).trim()).join(' ');
 for(const text of [inner,line]){if(suffix)assert.ok(text.includes(suffix),text);else assert.doesNotMatch(text,/daily budget|budget hold|primary unavailable/i);assert.match(text,/effort/i);assert.doesNotMatch(text,/score/i);assert.match(text,/medium 10%, high 70%, xhigh 20% → (x?high)/)}
 assert.ok(!lines.some(l=>/^[│ ]*(quota|budget)\s*[:=]/i.test(l)));if(name==='unavailable')assert.match(inner,/xhigh → high/);
 if(name==='crossing')assert.match(inner,/build 80%.*review 10%.*quick 10%/);
 if(name==='primary'){
   const readme=readFileSync(new URL('../README.md',import.meta.url),'utf8');
   assert.equal(readme.match(/```text\n([\s\S]*?)\n```/)?.[1],lines.join('\n'),'README card matches actual renderer');
 }
 if(['crossing','last-known','unavailable','primary'].includes(name))t.assert.snapshot(lines.join('\n'),{serializers:[x=>x]});
});

test('auto card distinguishes the ignored launcher level from the router effort',()=>{
 const report={...current,ignoredThinking:'xhigh'};
 assert.match(card(report,tui).render(80).join('\n'),/requested xhigh ignored/);
});
