import {ModelRuntime} from '@earendil-works/pi-coding-agent';

// A valid host operation finishes after the 600 ms overall limit, before
// timers can run. Check each partial-commit position, not just classification.
export default function stalledHost(pi){
  const stage=process.env.STALL_WRITE;
  const stall=()=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,700);
  if(stage==='auth'){
    const check=ModelRuntime.prototype.checkAuth;let armed=false;
    pi.on('before_agent_start',()=>{armed=true;});
    ModelRuntime.prototype.checkAuth=async function(p,...args){
      const valid=await check.call(this,p,...args);
      if(armed && p==='example'){armed=false;stall();}return valid;
    };
  }else if(stage==='model')pi.on('model_select',e=>{if(e.model.id==='latest/review')stall();});
  else pi.on('thinking_level_select',e=>{if(e.level==='high')stall();});
}
