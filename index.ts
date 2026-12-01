import { loadConfig, type RouterConfig } from './src/config.ts';
import { blocked, routeTask, type Registry } from './src/route.ts';

import { operatorDialog, scopedRegistry, type RouterContext } from './src/context.ts';

export type RouteCommand = {description:string; handler(task:string, ctx:RouterContext): Promise<void>};
type Commands = {
  on(event:'session_shutdown', handler:() => void):void;
  registerCommand(name:string, command:RouteCommand):void;
};

async function ownerPolicy() {
  const { getAgentDir } = await import('@earendil-works/pi-coding-agent');
  return loadConfig(getAgentDir());
}

async function hostLevels():Promise<Registry['supportedLevels']> {
  return (await import('@earendil-works/pi-ai')).getSupportedThinkingLevels;
}

export default function taskRouter(pi: Commands, readPolicy: () => Promise<RouterConfig> = ownerPolicy, levels=hostLevels): void {
  let session = new AbortController();
  pi.on('session_shutdown', () => { session.abort(); session = new AbortController(); });
  pi.registerCommand('route', {
    description:'Preview the class and model for a task (does not dispatch)',
    async handler(task, ctx) {
      const show = (message:string, type:'info'|'error' = 'info') => {
        if (ctx.hasUI) ctx.ui.notify(message, type); else process.stderr.write(`${message}\n`);
      };
      if (!task.trim()) { show('Usage: /route <task>'); return; }
      const lifetime = session.signal;
      const signal = ctx.signal ? AbortSignal.any([ctx.signal, lifetime]) : lifetime;
      const ask = operatorDialog(ctx);
      const decision = await routeTask(readPolicy, task, scopedRegistry(ctx, await levels()), signal, ask);
      if (lifetime.aborted) return; // never render into a replaced session
      const result = signal.aborted ? {ok:false, reason:'aborted'} as const : decision;
      if (result.ok) show(`Preview: ${result.classId} → ${result.target ? `${result.target.model} · ${result.target.thinking}` : `unavailable (${result.unavailableReason})`}`);
      else if (!ask) throw new Error(blocked(result)); // Pi emits a command error
      else show(blocked(result), 'error');
    },
  });
}
