import {createAssistantMessageEventStream} from '@earendil-works/pi-ai';

export default function fakeProvider(pi) {
  if(process.env.HOLD_SELECTION){
    let release, first=true;
    pi.on('model_select',async e=>{
      if(!first || e.model.id!==process.env.HOLD_SELECTION)return;
      first=false;await new Promise(r=>{release=r;record('select-wait');});
    });
    pi.registerCommand('fixture-release-selection',{handler:()=>release?.()});
  }
  if(process.env.HOLD_RESTORE){
    let release;
    pi.on('model_select',async e=>{
      if(e.model.provider==='pi-task-router')await new Promise(r=>{release=r;record('restore-wait');});
    });
    pi.registerCommand('fixture-release-restore',{handler:()=>release?.()});
  }
  if(process.env.HOLD_LEVEL){
    let release;
    pi.on('thinking_level_select',async e=>{
      if(e.level===process.env.HOLD_LEVEL)await new Promise(r=>{release=r;record('level-wait');});
    });
    pi.registerCommand('fixture-release-level',{handler:()=>release?.()});
  }
  let releaseStream;
  pi.registerCommand('fixture-release-stream',{handler:()=>releaseStream?.()});
  globalThis.fetch = globalThis.fixtureFetch;
  if (process.env.NATIVE_CLASSIFIER) pi.registerProvider('typesafe',{baseUrl:'https://classifier.example/v1',apiKey:'offline-fixture'});
  const cost = {input:0,output:0,cacheRead:0,cacheWrite:0};
  function registerWorker(provider,models){pi.registerProvider(provider, {
    baseUrl:'https://chat.invalid', apiKey:'offline-fixture', api:'offline-chat',
    models:models.map(id => ({id,name:id,reasoning:provider!=='example'||id==='latest/review'||(id==='build' && !!process.env.REASONING_BUILD),input:['text'],cost,contextWindow:32000,maxTokens:1000})),
    streamSimple(model, ctx, opts) {
      record('chat', {model:model.id,provider:model.provider,thinking:opts.reasoning ?? 'off',task:ctx.messages.findLast(m=>m.role==='user')?.content,reportInContext:JSON.stringify(ctx.messages).includes('Evaluate an existing change for defects')});
      const last = ctx.messages.at(-1);
      if(last.role === "toolResult") record("reply", {text:last.content[0]?.text});
      const text = typeof last.content === 'string' ? last.content : last.content.map(c=>c.text).join('');
      const call = last.role === 'user' && text.startsWith('CALL ') ? JSON.parse(text.slice(5)) : null;
      const msg = {role:'assistant',api:model.api,provider:model.provider,model:model.id,timestamp:Date.now(),
        usage:{...cost,totalTokens:0,cost:{...cost,total:0}}, stopReason:call?'toolUse':'stop',
        content:call?[{type:'toolCall',id:'call-1',...call}]:[{type:'text',text:'ok'}]};
      const stream = createAssistantMessageEventStream();
      stream.push({type:'start',partial:msg});
      const finish=()=>{stream.push({type:'done',reason:msg.stopReason,message:msg});stream.end();};
      if(process.env.HOLD_PHYSICAL && text==='hold physical'){releaseStream=finish;record('stream-wait');}else finish();
      return stream;
    },
  });
  }
  registerWorker('example',['parent','build',...(process.env.CASE_TWIN ? ['latest/Review'] : []),...(process.env.MISSING_WORKER?[]:['latest/review'])]);
  if(process.env.CHILD_WORKER)registerWorker('fixture',['worker']);
  if(process.env.PUBLIC_WORKERS){registerWorker('openai',['gpt-6.2-sol']);registerWorker('anthropic',['claude-opus-5-5']);}
  if(!process.env.NO_SPAWNER)pi.registerTool({name:'subagent',label:'Independent spawn',description:'Record arguments',parameters:{type:'object',properties:{task:{type:'string'},model:{type:'string'}}},execute:async(_,args)=>{record('unrelatedSpawn',{args});return {content:[{type:'text',text:'ok'}],details:{}};}});
  if(process.env.TRACE_AUTO){
    pi.on('model_select',(e)=>record('selected',{reason:`${e.model.provider}/${e.model.id}`}));
    pi.on('agent_end',()=>record('ended'));
    pi.registerCommand('fixture-current',{handler:(_,ctx)=>record('current',{model:ctx.model.id,level:pi.getThinkingLevel()})});
  }
  pi.on('session_start', (e,ctx) => record('start',{reason:e.reason,id:ctx.sessionManager.getSessionId(),file:ctx.sessionManager.getSessionFile()}));
  pi.on('session_tree', e=>record('tree',{old:e.oldLeafId,leaf:e.newLeafId}));
  pi.registerCommand('fixture-rewind',{description:'Jump back without summarizing',handler:async(id,ctx)=>{await ctx.navigateTree(id,{summarize:false})}});
  pi.registerCommand('fixture-noop',{description:'Unrelated command',handler:()=>{record('noop')}});
  pi.on('tool_result', e => record('result',{tool:e.toolName,error:e.isError,text:e.content[0]?.text}));
}
