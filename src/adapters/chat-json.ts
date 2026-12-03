import type { ClassifierConfig } from '../config.ts';
import { ClassifierFailure } from '../decision.ts';
import { defaultTransport, post } from './http.ts';
import { bounded, instructions, label, record } from './shared.ts';

export function chatJson(config: Extract<ClassifierConfig,{protocol:'openai-chat-json'}>, transport = defaultTransport()) {
  return bounded(async (input, signal) => {
    const response_format = config.output === 'json-object' ? {type:'json_object'} : {
      type:'json_schema', json_schema:{name:'task_class', strict:true, schema:{
        type:'object', properties:{classId:{type:'string', enum:Object.keys(input.criteria)}},
        required:['classId'], additionalProperties:false,
      }},
    };
    const result = await post(config, transport, {model:config.model, messages:[
      {role:'system',content:`${instructions} Return a JSON object with classId set to one of the criteria keys.`},
      {role:'user',content:JSON.stringify(input)},
    ], response_format}, signal);
    const first = record(result) && Array.isArray(result.choices) && result.choices[0];
    if (!record(first) || first.finish_reason !== 'stop' || !record(first.message) ||
      first.message.refusal != null || typeof first.message.content !== 'string') throw new ClassifierFailure('invalid-result');
    let content: unknown;
    try { content = JSON.parse(first.message.content); } catch { throw new ClassifierFailure('invalid-result'); }
    if (!record(content) || Object.keys(content).length!==1) throw new ClassifierFailure('invalid-result');
    label(content.classId,input.criteria);
    throw new ClassifierFailure('incomplete-answer');
  });
}
