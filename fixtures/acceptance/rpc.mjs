import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';

export async function until(fn, label, timeout=10000) {
  const end=Date.now()+timeout;
  do { const value=fn(); if(value)return value; await delay(20); } while(Date.now()<end);
  throw Error(`timed out: ${label}`);
}
export function rpc(t,h,args=[],opts={}) {
  const spec=h.cliArgs(['--mode','rpc',...args],opts);
  const child=spawn(process.execPath,spec.args,spec.options);
  const events=[],invalidStdout=[]; let errors='',seq=0;
  child.stderr.on('data',s=>{errors+=s});
  createInterface({input:child.stdout}).on('line',line=>{try {events.push(JSON.parse(line))}catch{invalidStdout.push(line)}});
  const closed=new Promise(resolve=>child.once('exit',resolve));
  async function close(){if(child.exitCode===null && !child.signalCode)child.kill(); await closed;}
  t.after(close);
  async function send(type,data={}) {
    const id=`rpc-${++seq}`;
    child.stdin.write(JSON.stringify({id,type,...data})+'\n');
    const r=await until(()=>events.find(e=>e.id===id)||((child.exitCode!==null||child.signalCode)&&assert.fail(errors)),type);
    assert.ok(r.success,JSON.stringify(r));return r.data;
  }
  async function prompt(message){const start=events.length;await send('prompt',{message});return until(()=>events.slice(start).find(e=>e.type==='agent_end'),'agent_end');}
  return {send,prompt,close,events,invalidStdout,stderr:()=>errors};
}
