import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {parseConfig} from '../src/config.ts';

const file=new URL('../README.md',import.meta.url),readme=readFileSync(file,'utf8');
test('quickstart fits 90 lines and covers install, configure, preview, auto and subagents',()=>{
  assert.ok(readme.trimEnd().split('\n').length<=90);
  for(const text of ['Node.js 24','Pi 1.7.0','pi install npm:pi-task-router','task-router.example.json','/route init','/route <task>',
    'route_task','pi-task-router/auto','enabledModels','model: "pi-task-router/auto"','CLIProxyAPI'])assert.ok(readme.includes(text),text);
});
test('all relative README links resolve',()=>{
  for(const [,link] of readme.matchAll(/\[[^\]]+\]\(([^)#]+)(?:#[^)]*)?\)/g)){
    const url=new URL(link!,file);if(url.protocol==='file:')assert.ok(existsSync(url),link);
  }
});

test('each README classifier block can replace the classifier in the starter',()=>{
  const starter=JSON.parse(readFileSync(new URL('../examples/task-router.json',import.meta.url),'utf8'));
  const section=readme.split('### Classifier')[1]?.split('| Field |')[0] ?? '';
  const protocols=Array.from(section.matchAll(/```json\n([\s\S]*?)\n```/g),([,body])=>
    parseConfig({...starter,classifier:JSON.parse(body!)}).classifier.protocol);
  assert.deepEqual(protocols,['system-one','openai-chat-json','pi-registry']);
});
