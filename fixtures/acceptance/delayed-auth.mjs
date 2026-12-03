// A controllable offline auth lookup. Both competing setters, model_select,
// branch writes, and the worker stream remain the real Pi implementations.
import {ModelRuntime} from '@earendil-works/pi-coding-agent';
export default function delayedAuth(pi){
  const check=ModelRuntime.prototype.checkAuth;
  let armed=false, release;
  pi.registerCommand('fixture-arm-auth',{handler:()=>{armed=true;}});
  pi.registerCommand('fixture-release-auth',{handler:()=>{release?.();}});
  ModelRuntime.prototype.checkAuth=async function(provider,...args){
    if(armed && provider==='example'){
      armed=false;record('auth-wait');await new Promise(r=>{release=r;});
    }
    return check.call(this,provider,...args);
  };
}
