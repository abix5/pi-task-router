import {copyFileSync, existsSync, readFileSync, realpathSync, writeFileSync, mkdirSync, mkdtempSync, rmSync} from 'node:fs';
import {join, dirname, resolve, delimiter} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync,execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';

const here=dirname(fileURLToPath(import.meta.url));
export const root=resolve(here,'../..');
const source=p=>JSON.stringify(p);
export function harness(t, {tarball,publicPolicy=false,npmInstall=false}={}) {
  const home=mkdtempSync(join(tmpdir(),'pi-router-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const piCommand=process.env.PI_TEST_CLI || process.env.PATH.split(delimiter).map(d=>join(d,'pi')).find(existsSync);
  assert.ok(piCommand,'install Pi 1.7.0 or set PI_TEST_CLI');
  const cli=realpathSync(piCommand);
  assert.equal(JSON.parse(readFileSync(resolve(dirname(cli),'../../package.json'))).version,'1.7.0');
  const agent=join(home,'.pi/agent'); mkdirSync(agent,{recursive:true});
  const routerRoot=!tarball?root:npmInstall?join(agent,'npm/node_modules/pi-task-router'):join(home,'package');
  const env={HOME:home,PATH:dirname(process.execPath),LANG:'en_US.UTF-8',PI_CODING_AGENT_DIR:agent,PI_OFFLINE:'1',BRIDGE_RESET:new Date(Date.now()+4*86400000).toISOString(),TASK_ROUTER_KEY:'fake',TRACE:join(home,'trace'),npm_config_offline:'true'};
  const preload=tarball?join(home,'offline.cjs'):join(here,'offline.cjs');
  if(tarball){
    copyFileSync(join(here,'offline.cjs'),preload);
    if(!npmInstall)execFileSync('tar',['-xzf',tarball,'-C',home]);
    const spec=npmInstall?`npm:pi-task-router@file:${tarball}`:routerRoot;
    execFileSync(process.execPath,['--require',preload,cli,'install',spec],{cwd:home,env:{...env,PATH:process.env.PATH},timeout:20000});
    mkdirSync(join(agent,'extensions'),{recursive:true});copyFileSync(join(here,'provider.mjs'),join(agent,'extensions/fixture.ts'));
  }
  // Start with the packaged policy, then map its routes to this offline registry.
  const policy=JSON.parse(readFileSync(join(routerRoot,'examples/task-router.json'),'utf8'));
  const fixture=JSON.parse(readFileSync(join(root,'fixtures/task-router.json'),'utf8'));
  if(publicPolicy)copyFileSync(join(routerRoot,'examples/task-router.json'),join(agent,'task-router.json'));
  else writeFileSync(join(agent,'task-router.json'),JSON.stringify({...policy,classifier:fixture.classifier,classes:fixture.classes,aliases:fixture.aliases,quota:fixture.quota}));
  const settings=join(agent,'settings.json');
  writeFileSync(settings,JSON.stringify({...existsSync(settings)&&JSON.parse(readFileSync(settings)),defaultProvider:'example',defaultModel:'parent',defaultThinkingLevel:'off'}));
  const trace=join(home,'trace'); writeFileSync(trace,'');
  const provider=join(here,'provider.mjs');
  // Only source-tree runs instrument the router; installed runs use discovery.
  const router=tarball?routerRoot:join(home,'observed-router.ts');
  if(!tarball) writeFileSync(router,`import load from ${source(join(routerRoot,'index.ts'))};\nexport default pi => load(new Proxy(pi,{get(o,k){if(k==='setModel')return (...args)=>{record('setter');if(process.env.SETTER_FAULT==='reject')return false;const result=o.setModel(...args);return process.env.TRACE_SETTER_END?result.finally(()=>record('setter-returned')):result};
    if(k==='setThinkingLevel' && process.env.SETTER_FAULT==='clamp')return ()=>o.setThinkingLevel('off');
    if(k==='registerVirtualModel' && process.env.SETTER_FAULT==='scope')return def=>o.registerVirtualModel({...def,route:(req,ctx)=>def.route(req,new Proxy(ctx,{get(c,key){if(key==='scopedModels' && c.model?.provider==='example')return [{model:{provider:'example',id:'build'}}];return c[key]}}))});return o[k]}}));`);
  function cliArgs(args,{adapter=true,extraEnv={}}={}) {
    return {args:['--require',preload,cli,...(tarball?[]:['-ne','-e',provider,...(adapter?['-e',router]:[])]),...args],options:{cwd:home,env:{...env,...extraEnv},encoding:'utf8'}};
  }
  function run(args, opts) {
    const command=cliArgs(args,opts);
    const p=spawnSync(process.execPath,command.args,{...command.options,timeout:20000});
    assert.equal(p.status,0,`${p.error??''} ${p.stderr} ${p.stdout}`);
    assert.doesNotMatch(p.stderr,/Failed to load extension|Extension error/i);
    return p;
  }
  function tty(mode,args,opts) {
    const spec=cliArgs(args,opts);
    const python=process.env.PATH.split(delimiter).map(d=>join(d,'python3')).find(existsSync);
    assert.ok(python,'POSIX PTY tests require Python 3');
    const p=spawnSync(python,[join(here,'drive_tui.py'),mode,process.execPath,...spec.args],{...spec.options,timeout:30000});
    assert.equal(p.status,0,`${p.error??''} ${p.stderr}`);
  }
  return {home,agent,run,tty,cliArgs,events:()=>readFileSync(trace,'utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s))};
}
