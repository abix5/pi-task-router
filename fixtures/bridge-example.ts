import {readFileSync} from 'node:fs';

// Exercise the documented opt-in quota fragment on top of the shipped starter.
export function bridgeExample() {
  const read=(name:string)=>JSON.parse(readFileSync(new URL(`../examples/${name}.json`,import.meta.url),'utf8'));
  return {...read('task-router'),quota:read('cliproxyapi-quota')};
}
