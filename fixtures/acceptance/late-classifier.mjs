import {performance} from 'node:perf_hooks';
export default function classifierTiming(){
  const original=globalThis.fetch, kind=process.env.LATE_CLOCK;
  globalThis.fetch=async (url,options)=>{
    const response=await original(url,options), started=performance.now();
    const wait=process.env.FULL_CLOCK?59_000:kind==='intime'?180:kind==='late-ordinary'?850:270;
    await new Promise(resolve=>setTimeout(()=>{
      if(kind==='late-stalled-loop'){
        // Stall the event loop without spinning a CPU core.
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,process.env.FULL_CLOCK?1_700:445);
      }
      resolve();
    },wait));
    record('classifier-return',{elapsed:Math.round(performance.now()-started),aborted:options.signal?.aborted??null});
    return response;
  };
}
