import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseConfig} from '../src/config.ts';

test('public quickstart gives consumer prerequisites, install/load paths, and a valid starter policy before the try command',()=>{
  const readme=readFileSync(new URL('../README.md',import.meta.url),'utf8');
  const section=readme.match(/## Install and try\n([\s\S]*?)(?=\n## )/)?.[1];assert.ok(section);
  for(const text of ['Node.js 24','Pi 1.7.0','pi install npm:pi-task-router','pi -e .','task-router.json','pi --model pi-task-router/auto'])assert.ok(section.includes(text),text);
  const example=section.match(/```json\n([\s\S]*?)\n```/);assert.ok(example);assert.ok(section.indexOf(example[0])<section.indexOf('pi --model pi-task-router/auto'));
  assert.ok(parseConfig(JSON.parse(example[1]!)).classes.length);
});
