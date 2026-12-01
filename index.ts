import { loadConfig, type RouterConfig } from './src/config.ts';
import { attempt, type Registry } from './src/route.ts';

type PreviewContext = {
  hasUI: boolean; ui: {notify(message:string, type?:'info'|'error'):void};
  modelRegistry: Registry; signal?: AbortSignal;
};
export type RouteCommand = {description:string; handler(task:string, ctx:PreviewContext): Promise<void>};
type Commands = {registerCommand(name:string, command:RouteCommand):void};

async function ownerPolicy() {
  const { getAgentDir } = await import('@earendil-works/pi-coding-agent');
  return loadConfig(getAgentDir());
}

export default function taskRouter(pi: Commands, readPolicy: () => Promise<RouterConfig> = ownerPolicy): void {
  if (process.env.PI_HERDR_AGENTS_SESSION !== undefined) return;
  pi.registerCommand('route', {
    description:'Preview the class and model for a task (does not dispatch)',
    async handler(task, ctx) {
      const show = (message:string, type:'info'|'error' = 'info') => {
        if (ctx.hasUI) ctx.ui.notify(message, type); else process.stderr.write(`${message}\n`);
      };
      if (!task.trim()) { show('Usage: /route <task>'); return; }
      let config: RouterConfig;
      try { config = await readPolicy(); } catch { show('Route blocked: config', 'error'); return; }
      const result = await attempt(config, task, ctx.modelRegistry, ctx.signal ?? new AbortController().signal);
      if (result.ok) show(`Preview: ${result.classId} → ${result.target}`);
      else show(`Route blocked: ${result.reason}`, 'error');
    },
  });
}
