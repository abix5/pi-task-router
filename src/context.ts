import type { Registry } from './route.ts';

export type RouterContext = {
  sessionManager?:{getSessionId():string}; mode?:string; hasUI: boolean; ui: {notify(message:string, type?:'info'|'error'):void;
    select(message:string, options:string[], opts:{signal:AbortSignal;timeout:number}):Promise<string|undefined>};
  modelRegistry: Omit<Registry,'supportedLevels'>; scopedModels?:readonly {model:{provider:string;id:string}}[]; signal?: AbortSignal;
};
// Pi RPC exposes ui.select even if the client never handles dialogs.
export function operatorDialog(ctx:RouterContext) {
  return ctx.mode==='tui' && ctx.hasUI && typeof ctx.ui?.select==='function' ? ctx.ui.select.bind(ctx.ui) : undefined;
}
// Pi's empty scopedModels means the registry is unrestricted.
export function scopedRegistry(ctx:RouterContext,supportedLevels:Registry['supportedLevels']):Registry {
  const r=ctx.modelRegistry;
  return {
    supportedLevels, find:(p,id)=>r.find(p,id), hasConfiguredAuth:m=>r.hasConfiguredAuth(m),
    findOfType:(...args)=>r.findOfType(...args), classify:(...args)=>r.classify(...args),
    getAvailable() {
      const scope=ctx.scopedModels;
      return r.getAvailable().filter(m=>!scope?.length || scope.some(({model})=>m.id===model.id && m.provider===model.provider));
    },
  };
}
