import type { ClassifierConfig } from '../config.ts';
import { ClassifierFailure } from '../decision.ts';
import { bounded, choiceAnswer, classification, question, record } from './shared.ts';

/** The registry owns credentials and the actual classifier model type. */
export interface ClassifierRegistry<M> {
  findOfType(type: 'classifier', provider: string, id: string): M | undefined;
  classify(model: M, context: ReturnType<typeof question>, options: {signal: AbortSignal; maxRetries:0; fetch:typeof fetch}): Promise<unknown>;
}
export function piRegistry<M>(config: Extract<ClassifierConfig,{protocol:'pi-registry'}>, registry: ClassifierRegistry<M>) {
  return bounded(async (input, signal) => {
    const slash = config.ref.indexOf('/');
    const model = registry.findOfType('classifier', config.ref.slice(0,slash), config.ref.slice(slash+1));
    if (!model) throw new ClassifierFailure('unavailable');
    const result = await registry.classify(model, question(input), {signal, maxRetries:0,
      fetch:(url,opts)=>fetch(url,{...opts,redirect:'error'}),
    });
    if (!record(result)) throw new ClassifierFailure('invalid-result');
    if (result.stopReason === 'aborted') throw new ClassifierFailure('aborted');
    if (result.stopReason !== 'stop') throw new ClassifierFailure('unavailable');
    return classification(choiceAnswer(result), input.criteria);
  });
}
