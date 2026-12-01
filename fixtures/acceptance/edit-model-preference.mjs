import {SettingsManager} from '@earendil-works/pi-coding-agent';
export default function surfaceSettings(pi) {
  // Capture the real live manager when Pi reads a switch preference;
  // invoke the same two operations as the TUI's per-model preference editor.
  const get=SettingsManager.prototype.getSettings;
  const lookup=SettingsManager.prototype.getModelThinkingLevel;
  let settings;
  SettingsManager.prototype.getModelThinkingLevel=function(...args){settings=this;return lookup.apply(this,args);};
  SettingsManager.prototype.getSettings=function(...args){settings=this;return get.apply(this,args);};
  pi.registerCommand('fixture-model-pref', {handler:(level,ctx)=>{
    const {provider,id}=ctx.model;
    if(!settings)throw Error('fixture: live SettingsManager not observed');
    if(level==='remove')settings.removeModelThinkingLevel(provider,id);
    else settings.setModelThinkingLevel(provider,id,level);
    pi.setThinkingLevel(level==='remove'?'off':level);
    record('pref-updated',{model:id,level});
  }});
}
