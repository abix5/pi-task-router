import type { ClassifierConfig } from '../config.ts';
import { ClassifierFailure } from '../decision.ts';
import { defaultTransport, post } from './http.ts';
import { bounded, instructions, label, record } from './shared.ts';

export function chatJson(config: Extract<ClassifierConfig,{protocol:'openai-chat-json'}>, transport = defaultTransport()) {
  return bounded(async (input, signal) => {
    const response_format = config.output === 'json-object' ? {type:'json_object'} : {
      type:'json_schema', json_schema:{name:'task_class', strict:true, schema:{
        type:'object', properties:{classId:{type:'string', enum:Object.keys(input.criteria)},effort:{type:'string',enum:Object.keys(input.effortCriteria)}},
        required:['classId','effort'], additionalProperties:false,
      }},
    };
    const result = await post(config, transport, {model:config.model, messages:[
      {role:'system',content:`${instructions} Return only a JSON object with classId from criteria and effort independently from effortCriteria. No scores or additional fields.`},
      {role:'user',content:JSON.stringify(input)},
    ], response_format}, signal);
    const first = record(result) && Array.isArray(result.choices) && result.choices[0];
    if (!record(first) || first.finish_reason !== 'stop' || !record(first.message) ||
      first.message.refusal != null || typeof first.message.content !== 'string') throw new ClassifierFailure('invalid-result');
    let content: unknown;
    try { content = JSON.parse(first.message.content); } catch { throw new ClassifierFailure('invalid-result'); }
    if (!record(content) || Object.keys(content).length!==2) throw new ClassifierFailure('invalid-result');
    return {classId:label(content.classId,input.criteria),effort:label(content.effort,input.effortCriteria),
      evidence:{kind:'choice-only'},effortEvidence:{kind:'choice-only'}};
  });
}
