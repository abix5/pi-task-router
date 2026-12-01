import { loadConfig, type RouterConfig } from './src/config.ts';
import { blocked, routeTask } from './src/route.ts';

import { prelaunchHook, scopedRegistry, type RouterContext, type ToolCatalog, type ToolHook } from './src/prelaunch.ts';

export type RouteCommand = {description:string; handler(task:string, ctx:RouterContext): Promise<void>};
type Commands = ToolCatalog & {
  on(...subscription:['session_shutdown', () => void] | ['tool_call', ToolHook]):void;
  registerCommand(name:string, command:RouteCommand):void;
};

async function ownerPolicy() {
  const { getAgentDir } = await import('@earendil-works/pi-coding-agent');
  return loadConfig(getAgentDir());
}

// Maestro 0.1.2 launch.ts and launch-resume.ts: resume omits the fresh
// process marker. Recognize identity, not parent settings such as model scope,
// allowed skills, self-spawn or PI_CODING_AGENT_DIR.
function isHerdrChild(env:NodeJS.ProcessEnv): boolean {
  const markers = ['PI_HERDR_AGENTS_SESSION', 'PI_SUBAGENT_SESSION', 'PI_SUBAGENT_ID',
    'PI_SUBAGENT_NAME', 'PI_SUBAGENT_AGENT', 'PI_SUBAGENT_ACTIVITY_FILE', 'PI_SUBAGENT_PROCESS_FILE',
    'PI_SUBAGENT_SURFACE', 'PI_SUBAGENT_GENERATION_ID', 'PI_SUBAGENT_TASK_ID'];
  return markers.some(key => env[key] !== undefined) || env.PI_SUBAGENT_PERSISTENT === '1' ||
    (env.PI_SUBAGENT_DEPTH !== undefined && env.PI_SUBAGENT_DEPTH !== '0');
}

export default function taskRouter(pi: Commands, readPolicy: () => Promise<RouterConfig> = ownerPolicy): void {
  if (isHerdrChild(process.env)) return;
  let session = new AbortController();
  pi.on('session_shutdown', () => { session.abort(); session = new AbortController(); });
  pi.on('tool_call', prelaunchHook(pi, readPolicy, () => session.signal));
  pi.registerCommand('route', {
    description:'Preview the class and model for a task (does not dispatch)',
    async handler(task, ctx) {
      const show = (message:string, type:'info'|'error' = 'info') => {
        if (ctx.hasUI) ctx.ui.notify(message, type); else process.stderr.write(`${message}\n`);
      };
      if (!task.trim()) { show('Usage: /route <task>'); return; }
      const lifetime = session.signal;
      const signal = ctx.signal ? AbortSignal.any([ctx.signal, lifetime]) : lifetime;
      const ask = ctx.hasUI ? ctx.ui.select.bind(ctx.ui) : undefined;
      const decision = await routeTask(readPolicy, task, scopedRegistry(ctx), signal, ask);
      if (lifetime.aborted) return; // never render into a replaced session
      const result = signal.aborted ? {ok:false, reason:'aborted'} as const : decision;
      if (result.ok) show(`Preview: ${result.classId} → ${result.target}`);
      else if (!ctx.hasUI) throw new Error(blocked(result)); // Pi emits a command error
      else show(blocked(result), 'error');
    },
  });
}
