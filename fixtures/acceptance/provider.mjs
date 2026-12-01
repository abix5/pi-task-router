import {createAssistantMessageEventStream} from '@earendil-works/pi-ai';

export default function fakeProvider(pi) {
  globalThis.fetch = globalThis.fixtureFetch;
  if (process.env.NATIVE_CLASSIFIER) pi.registerProvider('typesafe',{baseUrl:'https://classifier.example/v1',apiKey:'offline-fixture'});
  const cost = {input:0,output:0,cacheRead:0,cacheWrite:0};
  pi.registerProvider('example', {
    baseUrl:'https://chat.invalid', apiKey:'offline-fixture', api:'offline-chat',
    models:['parent','build',...(process.env.CASE_TWIN ? ['latest/Review'] : []),'latest/review'].map(id => ({id,name:id,reasoning:false,input:['text'],cost,contextWindow:32000,maxTokens:1000})),
    streamSimple(model, ctx) {
      record('chat', {model:model.id});
      const last = ctx.messages.at(-1);
      if(last.role === "toolResult") record("reply", {text:last.content[0]?.text});
      const text = typeof last.content === 'string' ? last.content : last.content.map(c=>c.text).join('');
      const worker=process.env.PI_HERDR_AGENTS_SESSION && ['ok','fail'].includes(process.env.PAIR);
      const call = worker && last.role==='user' ? {name:'fixture_ping',arguments:{}} : last.role === 'user' && text.startsWith('CALL ') ? JSON.parse(text.slice(5)) : null;
      const fail = worker && process.env.PAIR==='fail' && last.role==='toolResult';
      const msg = {role:'assistant',api:model.api,provider:model.provider,model:model.id,timestamp:Date.now(),
        usage:{...cost,totalTokens:0,cost:{...cost,total:0}}, stopReason:fail?'error':call?'toolUse':'stop',
        ...(fail?{errorMessage:'offline worker rejected'}:{}), content:call?[{type:'toolCall',id:'call-1',...call}]:[{type:'text',text:'ok'}]};
      const stream = createAssistantMessageEventStream();
      stream.push({type:'start',partial:msg});
      stream.push(fail?{type:'error',reason:'error',error:msg}:{type:'done',reason:msg.stopReason,message:msg});
      stream.end();
      return stream;
    },
  });
  pi.registerTool({name:'fixture_ping',label:'Fixture ping',description:'Offline ping',parameters:{type:'object',properties:{}},execute:async()=>({content:[{type:'text',text:'pong'}],details:{}})});
  pi.on('session_start', (e,ctx) => record('start',{reason:e.reason,id:ctx.sessionManager.getSessionId(),file:ctx.sessionManager.getSessionFile()}));
  pi.on('session_tree', e=>record('tree',{old:e.oldLeafId,leaf:e.newLeafId}));
  pi.registerCommand('fixture-rewind',{description:'Jump back without summarizing',handler:async(id,ctx)=>{await ctx.navigateTree(id,{summarize:false})}});
  pi.registerCommand('fixture-noop',{description:'Unrelated command',handler:()=>{record('noop')}});
  pi.on('tool_result', e => record('result',{tool:e.toolName,error:e.isError,text:e.content[0]?.text}));
}
