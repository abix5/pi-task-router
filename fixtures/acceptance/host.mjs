import {spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
// Options for the installed Herdr extension's closed-world infrastructure seam.
// Herdr still validates arguments, resolves plans and builds the child command.
export const infrastructure = {
  surfaceProvider:{name:'fake', isAvailable:()=>true, setupHint:()=>'', listSurfaces:()=>[], closeSurface:()=>{}},
  launchOperations:{
    createPane() { record('pane'); return 'fixture-pane'; }, waitForShellReady:async()=>{},
    runScript(surface, command, {scriptPath}) { record('launch');
      // Capturing an invocation transfers its process lifetime to the RPC driver.
      // Do not execute Herdr's post-exit shell trailer while that child is still live.
      if(process.env.CAPTURE_CHILD) command=command.replace(/\bpi --session /,'exec pi --session ');
      if(process.env.PAIR || process.env.CAPTURE_CHILD){const child=spawnSync('/bin/sh',['-c',command],{encoding:'utf8',timeout:15000});record('workerExit',{screen:child.stdout,stderr:child.stderr,status:child.status});}
      return scriptPath; },
    waitForPiReady:async()=>{}, closePane:()=>{},
  },
  supervision:{register:()=>({wait:async()=>{await delay(30);return 'reconcile'},inspectPane:async()=>({}),unregister(){}}),close(){},diagnostics:()=>({mode:'polling(forced)',watcherCount:0})},
};
