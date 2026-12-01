import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {realpathSync,existsSync} from 'node:fs';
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
