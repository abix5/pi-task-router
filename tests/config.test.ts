import {bridgeExample} from '../fixtures/bridge-example.ts';
import '../fixtures/offline.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, parseConfig } from '../src/config.ts';

const sample = bridgeExample;
test('loads the documented example from the agent dir only and rereads on request', t => {
  const root = mkdtempSync(join(tmpdir(), 'task-router-'));
  const cwd = process.cwd();
  t.after(() => {process.chdir(cwd); rmSync(root, {recursive: true, force: true});});
  const owner = join(root, 'owner');
  mkdirSync(owner);
  process.chdir(root);
  mkdirSync('.pi');
  const config = sample();
  const shadow = sample();
  shadow.classifier.endpoint = 'https://shadow.invalid/decision';
  for (const dir of ['.', '.pi']) writeFileSync(join(dir, 'task-router.json'), JSON.stringify(shadow));
  const path = join(owner, 'task-router.json');
  assert.throws(() => loadConfig(owner), /configuration/i);
  writeFileSync(path, '{');
  assert.throws(() => loadConfig(owner), /configuration/i);
  writeFileSync(path, JSON.stringify(config));
  const first = loadConfig(owner);
  assert.deepEqual(first, config);
  config.classes.push({id:'triage',description:'Prioritize issues',substitute:'other/build',target:'example/build'});
  writeFileSync(path, JSON.stringify(config));
  assert.equal(loadConfig(owner).classes.length, 7);
  assert.equal(first.classes.length, 6);
});

type Edit = (c: ReturnType<typeof sample>) => void;
const invalid: Record<string, Edit> = {
  version: c => c.version++, empty: c => c.classes = [], duplicate: c => c.classes.push(c.classes[0]),
  description: c => c.classes[0].description = ' ', 'missing target': c => delete c.classes[0].target,
  'unknown alias': c => c.classes[0].target = 'nobody', cycle: c => c.aliases = {reviewer:'a', a:'reviewer'},
  'alias chain': c => c.aliases = {reviewer:'a', a:'p/m'}, 'shadow exact id': c => c.aliases = {'p/m':'q/n'},
  'plaintext key': c => c.classifier.apiKey = 'do-not-print-secret', 'bad env reference': c => c.classifier.apiKeyEnv = 'Bearer key',
  'wrong protocol field': c => c.classifier.output = 'json-schema', 'unknown mode': c => c.classifier.response = 'auto',
  'registry with endpoint': c => Object.assign(c.classifier, {protocol:'pi-registry',ref:'p/m'}),
  'wrong chat field': c => Object.assign(c.classifier, {protocol:'openai-chat-json',output:'json-object'}),
  timeout: c => c.classifier.timeoutMs = 0, 'long timeout': c => c.classifier.timeoutMs = 120001,
  'fractional length': c => c.classifier.maxTaskChars = 1.5, 'long input': c => c.classifier.maxTaskChars = 65537,
  'retry budget': c => c.onFailure.maxUserRetries = 4, 'negative budget': c => c.onFailure.maxUserRetries = -1,
  'missing substitute':c=>delete c.classes[0].substitute,'legacy thinking':c=>c.classes[0].thinking='high',
  'no levels':c=>c.effort.levels=[], 'bad level':c=>c.effort.levels[1]='unbounded',
  'duplicate level':c=>c.effort.levels[1]='medium','unordered levels':c=>c.effort.levels.reverse(),
  'old quota threshold':c=>c.quota.remainingThreshold=10,'quota key':c=>c.quota.source.apiKey='secret',
  'budget zero':c=>c.quota.dailyBudgetPercent=0,'budget over':c=>c.quota.dailyBudgetPercent=101,
  'band range':c=>c.quota.hysteresisPoints=100,'source path':c=>c.quota.source.origin+='/'+'admin',
  quota: c => c.quota.enabled = true, unattended: c => c.onFailure.unattended = 'keep-current',
  interactive: c => c.onFailure.interactive = 'switch',
};
for (const endpoint of ['http://remote.invalid/api','file:///tmp/api','https://user:pw@server/api',
  'https://server/api?key=secret','https://server/api#secret','http://localhost.example/api','/relative']) {
  invalid[`unsafe endpoint ${endpoint.split(':')[0]} ${Object.keys(invalid).length}`] = c => c.classifier.endpoint = endpoint;
}
for (const [name, edit] of Object.entries(invalid)) test(`configuration rejects ${name}`, () => {
  const c = sample(); edit(c); assert.throws(() => parseConfig(c), /configuration/i);
});
test('accepts explicit protocol forms and loopback HTTP', () => {
  const c = sample();
  for (const endpoint of ['http://localhost:8000/v1/systemone','http://127.0.0.1/x','http://[::1]/x']) {
    c.classifier.endpoint = endpoint;
    assert.deepEqual(parseConfig(c), c);
  }
  c.classifier = {protocol:'pi-registry', ref:'provider/latest/classifier',timeoutMs:100,maxTaskChars:500};
  assert.deepEqual(parseConfig(c), c);
  c.classifier = {protocol:'openai-chat-json',endpoint:'https://chat.example/v1/chat/completions',
    model:'labeler',output:'json-object',apiKeyEnv:'ROUTER_KEY',timeoutMs:100,maxTaskChars:500};
  assert.deepEqual(parseConfig(c), c);
});

test('legacy effort.thresholds is accepted, ignored and never validated',()=>{
  const expected=parseConfig(sample()).effort;
  for(const thresholds of [[0.5,1.5],[9,-1],'junk',null]){
    const c=sample();c.effort={...c.effort,thresholds};
    assert.deepEqual(parseConfig(c).effort,expected);
  }
});
test('custom exact providers, aliases and ordered scale are not tied to the example',()=>{
  const c=sample();c.classes=[{id:'one',description:'D',target:'here/deep/id',substitute:'other'}];
  c.aliases={other:'there/deep/id'};c.effort={levels:['minimal','medium','max']};
  c.quota.source.providers={here:'a',there:'b'};c.quota.source.sessionPrefixes={here:'header:'};assert.deepEqual(parseConfig(c),c);
});
test('shipped v2 pairs, effort and optional bridge mapping are explicit',()=>{
  const c=parseConfig(sample());
  const a='anthropic/claude-',o='openai/gpt-';
  assert.deepEqual(c.classes.map(r=>[r.id,r.target,r.substitute]),[
    ['quick',a+'haiku-5-5',o+'6-luna'],['scoped',a+'sonnet-5-5',o+'6.1-terra'],
    ['build',a+'opus-5-5',o+'6.2-sol'],['review',o+'6.2-sol',a+'opus-5-5'],
    ['diagnose',a+'opus-5-5',o+'6.2-sol'],['architect',a+'fable-5-2',o+'6.2-astra']]);
  assert.deepEqual(c.effort,{levels:['medium','high','xhigh']});
  assert.ok(c.quota && 'source' in c.quota);assert.deepEqual(c.quota.source.providers,{anthropic:'claude',openai:'codex'});
  assert.equal(c.quota.dailyBudgetPercent,100/7);assert.equal(c.quota.hysteresisPoints,3);
});
test('migration explains how to replace v1, not just an unknown version',()=>{
  assert.throws(()=>parseConfig({version:1}),/v2.*substitute.*effort/i);
});
