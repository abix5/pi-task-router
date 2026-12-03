import type { ClassifierConfig } from '../config.ts';
import { defaultTransport, post } from './http.ts';
import { bounded, classification, question } from './shared.ts';

export function systemOne(config: Extract<ClassifierConfig,{protocol:'system-one'}>, transport = defaultTransport()) {
  return bounded(async (input, signal) => {
    const result = await post(config, transport, {model:config.model, ...question(input)}, signal);
    return classification(result, input, config.response === 'strict-pi');
  });
}
