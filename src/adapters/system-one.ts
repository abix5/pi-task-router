import type { ClassifierConfig } from '../config.ts';
import { ClassifierFailure } from '../decision.ts';
import { defaultTransport, post } from './http.ts';
import { bounded, choiceAnswer, label, question, record } from './shared.ts';

export function systemOne(config: Extract<ClassifierConfig,{protocol:'system-one'}>, transport = defaultTransport()) {
  return bounded(async (input, signal) => {
    const result = await post(config, transport, {model:config.model, ...question(input)}, signal);
    const answer = choiceAnswer(result);
    if (config.response === 'strict-pi' && (!record(answer.probabilities) ||
      !Object.values(answer.probabilities).every(Number.isFinite) || !Number.isFinite(answer.confidence))) {
      throw new ClassifierFailure('invalid-result');
    }
    return label(answer.choice, input.criteria);
  });
}
