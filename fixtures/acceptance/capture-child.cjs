// In lieu of a long-lived terminal, export Herdr's actual invocation to the
// test's RPC driver. Only fake-child protocol variables, never general env.
record('childInvocation',{args:process.argv.slice(2),env:Object.fromEntries(Object.entries(process.env).filter(([k])=>k.startsWith('PI_SUBAGENT_')||k==='PI_HERDR_AGENTS_SESSION'))});
