import {existsSync, readFileSync, realpathSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, copyFileSync, chmodSync} from 'node:fs';
import {join, dirname, resolve, delimiter} from 'node:path';
import {homedir, tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync,execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';

const here=dirname(fileURLToPath(import.meta.url));
export const root=resolve(here,'../..');
const source=p=>JSON.stringify(p);
export function harness(t, {tarball}={}) {
  const home=mkdtempSync(join(tmpdir(),'pi-router-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const piCommand=process.env.PI_TEST_CLI || process.env.PATH.split(delimiter).map(d=>join(d,'pi')).find(existsSync);
  assert.ok(piCommand,'install Pi 1.7.0 or set PI_TEST_CLI');
  const cli=realpathSync(piCommand);
  assert.equal(JSON.parse(readFileSync(resolve(dirname(cli),'../../package.json'))).version,'1.7.0');
  const agent=join(home,'.pi/agent'); mkdirSync(agent,{recursive:true});
  const routerRoot=tarball?join(agent,'package'):root;
  if(tarball) execFileSync('tar',['-xzf',tarball,'-C',agent]);
  copyFileSync(join(routerRoot,'examples/task-router.json'),join(agent,'task-router.json'));
  writeFileSync(join(agent,'settings.json'),JSON.stringify({retry:{enabled:false},defaultProvider:'example',defaultModel:'parent'}));
  const trace=join(home,'trace'); writeFileSync(trace,'');
  const env={HOME:home,PATH:dirname(process.execPath),LANG:'en_US.UTF-8',PI_CODING_AGENT_DIR:agent,PI_OFFLINE:'1',TASK_ROUTER_KEY:'fake',TRACE:trace};
  const provider=join(here,'provider.mjs');
  // Pack smoke passes the extracted directory itself to Pi's manifest loader;
  // no wrapper importing the checkout can mask a missing packaged entry.
  const router=tarball?routerRoot:join(home,'observed-router.ts');
  if(!tarball) writeFileSync(router,`import load from ${source(join(routerRoot,'index.ts'))};\nexport default pi => load(new Proxy(pi,{get(o,k){if(k==='setModel')return (...args)=>{record('setter');return o.setModel(...args)};return o[k]}}));`);
  // The fake surface runs Herdr's own quoted command in a PATH containing only
  // this Pi fixture. Never resolve a real terminal host or inherit credentials.
  const bin=join(home,'bin');mkdirSync(bin);env.PATH=bin;
  const shQuote=s=>"'"+s.replaceAll("'", "'\\''")+"'";
  const worker=join(bin,'pi');
  writeFileSync(worker,'#!/bin/sh\nif [ -n "$CAPTURE_CHILD" ]; then exec '+[process.execPath,'--require',join(here,'offline.cjs'),join(here,'capture-child.cjs')].map(shQuote).join(' ')+' "$@"; fi\nexec '+[process.execPath,'--require',join(here,'offline.cjs'),cli,'-ne','-e',provider,'-e',router,'-p'].map(shQuote).join(' ')+' "$@"\n');
  chmodSync(worker,0o700);
  function herdr() {
    const pkg=process.env.PI_TEST_HERDR || join(homedir(),'.pi/agent/npm/node_modules/pi-herdr-agents');
    const manifest=JSON.parse(readFileSync(join(pkg,'package.json')));
    assert.equal(manifest.version,'3.12.1');
    const rel='pi-extension/subagents/index.ts', wrapper=join(home,'host',rel);
    mkdirSync(dirname(wrapper),{recursive:true});
    writeFileSync(join(home,'host/package.json'),JSON.stringify(manifest));
    // Use Pi's real file loader/source metadata, not a forged getAllTools result.
    writeFileSync(wrapper,`import load from ${source(join(pkg,rel))}; import {infrastructure} from ${source(join(here,'host.mjs'))};\nexport default pi=>load(new Proxy(pi,{get(o,k){if(k!=='registerTool')return o[k];return t=>o.registerTool(t.name!=='subagent'?t:{...t,execute(id,p,...args){record('host',{model:p.model});return t.execute(id,p,...args)}})}}),{infrastructure});`);
    return wrapper;
  }
  function cliArgs(args,{adapter=true,host,extraEnv={}}={}) {
    return {args:['--require',join(here,'offline.cjs'),cli,'-ne','-e',provider,...(adapter?['-e',router]:[]),...(host?['-e',host]:[]),...args],options:{cwd:home,env:{...env,...extraEnv},encoding:'utf8'}};
  }
  function run(args, opts) {
    const command=cliArgs(args,opts);
    const p=spawnSync(process.execPath,command.args,{...command.options,timeout:20000});
    assert.equal(p.status,0,`${p.error??''} ${p.stderr} ${p.stdout}`);
    assert.doesNotMatch(p.stderr,/Failed to load extension|Extension error/i);
    return p;
  }
  function tty(mode,args) {
    const spec=cliArgs(args);
    const python=process.env.PATH.split(delimiter).map(d=>join(d,'python3')).find(existsSync);
    assert.ok(python,'POSIX PTY tests require Python 3');
    const p=spawnSync(python,[join(here,'drive_tui.py'),mode,process.execPath,...spec.args],{...spec.options,timeout:30000});
    assert.equal(p.status,0,`${p.error??''} ${p.stderr}`);
  }
  return {home,agent,herdr,run,tty,cliArgs,events:()=>readFileSync(trace,'utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s))};
}
