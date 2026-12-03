// A non-cooperative bridge: a cancelled fetch may still deliver its cached body.
export default function heldQuota(pi){
  const fetch=globalThis.fetch;let release;
  globalThis.fetch=async (url,options)=>{
    const response=await fetch(url,options);
    if(new URL(url).origin!=='https://proxy.example')return response;
    await new Promise(resolve=>{release=resolve;record('quota-wait');});
    if(process.env.EXPIRE_QUOTA){
      // Advance the authorization clock, not the timer queue: the response wins
      // the promise race but cannot authorize a provider-state or session write.
      const now=performance.now.bind(performance);
      Object.defineProperty(performance,'now',{value:()=>now()+60_001,configurable:true});
    }
    record('quota-return');return response;
  };
  pi.registerCommand('fixture-release-quota',{handler:()=>release?.()});
}
